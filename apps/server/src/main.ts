/*
 * Make sure not to import any modules that depend on localized messages via i18next here, as the initializations
 * are loaded later and will result in an empty string.
 */

import { getLog, initializeCore, options, sql_init, becca, noteService, attributeService, zipImportService } from "@triliumnext/core";
import fs from "fs";
import { t } from "i18next";
import path from "path";

import ServerBackupService from "./backup_provider.js";
import ClsHookedExecutionContext from "./cls_provider.js";
import { loadCoreSchema } from "./core_assets.js";
import NodejsCryptoProvider from "./crypto_provider.js";
import NodejsInAppHelpProvider from "./in_app_help_provider.js";
import ServerLogService from "./log_provider.js";
import ServerPlatformProvider from "./platform_provider.js";
import dataDirs from "./services/data_dir.js";
import port from "./services/port.js";
import NodeRequestProvider from "./services/request.js";
import { RESOURCE_DIR } from "./services/resource_dir.js";
import WebSocketMessagingProvider from "./services/ws_messaging_provider.js";
import BetterSqlite3Provider from "./sql_provider.js";
import NodejsZipProvider from "./zip_provider.js";

/**
 * 🔑 Startup initialization for multi-user SSO system
 * Performs database optimizations and system setup immediately after server starts,
 * rather than waiting for first user login.
 */
async function performStartupInitialization() {
    const log = getLog();

    try {
        log.info(`[STARTUP-INIT] ===== Starting post-server initialization... =====`);

        // 1️⃣ Check and create performance indexes if needed
        const db = becca.db;
        if (db) {
            try {
                // Ensure userId index exists for fast filtering
                const indexCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_notes_userId'").get();
                if (!indexCheck) {
                    log.info(`[STARTUP-INIT] Creating userId performance index on notes table...`);
                    db.exec("CREATE INDEX IF NOT EXISTS idx_notes_userId ON notes(userId)");
                    log.info(`[STARTUP-INIT] ✅ userId index created successfully`);
                }

                // Ensure branches table also has parentId index for tree operations
                const branchIndexCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_branches_parentNoteId'").get();
                if (!branchIndexCheck) {
                    log.info(`[STARTUP-INIT] Creating parentNoteId index on branches table...`);
                    db.exec("CREATE INDEX IF NOT EXISTS idx_branches_parentNoteId ON branches(parentNoteId)");
                    log.info(`[STARTUP-INIT] ✅ parentNoteId index created successfully`);
                }

                // Optimize database with ANALYZE for better query planning
                log.info(`[STARTUP-INIT] Running ANALYZE for query optimization...`);
                db.exec("ANALYZE");
                log.info(`[STARTUP-INIT] ✅ Database analysis complete`);

            } catch (dbError: any) {
                log.error(`[STARTUP-INIT] ⚠️ Database optimization failed: ${dbError.message}`);
            }
        }

        // 2️⃣ Verify demo.zip exists (for user initialization)
        const demoZipPath = path.join(RESOURCE_DIR, "db", "demo.zip");
        if (fs.existsSync(demoZipPath)) {
            log.info(`[STARTUP-INIT] ✅ Demo archive found: ${demoZipPath}`);
            log.info(`[STARTUP-INIT] System ready for multi-user initialization on first login`);
        } else {
            log.warn(`[STARTUP-INIT] ⚠️ Demo archive not found at: ${demoZipPath}`);
            log.warn(`[STARTUP-INIT] User initialization may fail without demo.zip`);
        }

        // 3️⃣ Pre-warm becca cache with essential system notes
        try {
            const rootNote = becca.getNote("root");
            if (rootNote) {
                log.info(`[STARTUP-INIT] ✅ Root note loaded into cache: ${rootNote.noteId}`);

                // Count total notes in system (for monitoring)
                const totalNotes = Object.keys(becca.notes).length;
                log.info(`[STARTUP-INIT] 📊 Total notes in cache: ${totalNotes}`);
            }
        } catch (cacheError: any) {
            log.error(`[STARTUP-INIT] ⚠️ Cache pre-warming failed: ${cacheError.message}`);
        }

        // 4️⃣ Log system status summary
        const uptime = process.uptime();
        log.info(`[STARTUP-INIT] ===== Initialization completed in ${(uptime).toFixed(2)}s =====`);
        log.info(`[STARTUP-INIT] 🚀 System is ready for SSO iframe embedding`);
        log.info(`[STARTUP-INIT] 💡 Users will be auto-initialized on first JWT login`);

    } catch (error: any) {
        log.error(`[STARTUP-INIT] ❌ Startup initialization failed: ${error.message}`);
        log.error(error.stack);
    }
}

async function startApplication() {
    const config = (await import("./services/config.js")).default;
    const { DOCUMENT_PATH } = (await import("./services/data_dir.js")).default;

    const dbProvider = new BetterSqlite3Provider();
    if (process.env.TRILIUM_INTEGRATION_TEST === "memory") {
        // Load the database file into memory so mutations don't persist to
        // disk between test runs. The fixture is provided externally (e.g.
        // copied into the data dir by CI or the Playwright config).
        dbProvider.loadFromBuffer(fs.readFileSync(DOCUMENT_PATH));
    } else {
        dbProvider.loadFromFile(DOCUMENT_PATH, config.General.readOnly);
    }

    const logService = new ServerLogService();

    await initializeCore({
        dbConfig: {
            provider: dbProvider,
            isReadOnly: config.General.readOnly,
            onTransactionCommit() {
                // Core types these hooks as synchronous (() => void) and invokes them without
                // awaiting, so the dynamic import must stay fire-and-forget rather than async.
                void import("@triliumnext/core").then(({ ws }) => {
                    ws.sendTransactionEntityChangesToAllClients();
                });
            },
            onTransactionRollback() {
                void import("@triliumnext/core").then(({ cls, becca_loader, entity_changes }) => {
                    const entityChangeIds = cls.getAndClearEntityChangeIds();

                    if (entityChangeIds.length > 0) {
                        logService.info("Transaction rollback dirtied the becca, forcing reload.");

                        becca_loader.load();
                    }

                    // the maxEntityChangeId has been incremented during failed transaction, need to recalculate
                    entity_changes.recalculateMaxEntityChangeId();
                });
            }
        },
        crypto: new NodejsCryptoProvider(),
        zip: new NodejsZipProvider(),
        zipExportProviderFactory: (await import("./services/export/zip/factory.js")).serverZipExportProviderFactory,
        request: new NodeRequestProvider(),
        executionContext: new ClsHookedExecutionContext(),
        messaging: new WebSocketMessagingProvider(),
        schema: loadCoreSchema(),
        platform: new ServerPlatformProvider(),
        log: logService,
        translations: (await import("./services/i18n.js")).initializeTranslationsWithParams,
        // demo.zip is a server-owned asset; src/assets is copied to dist/assets
        // by the build script, so the same RESOURCE_DIR-relative path works in
        // both source and bundled-production modes.
        getDemoArchive: async () => fs.readFileSync(path.join(RESOURCE_DIR, "db", "demo.zip")),
        inAppHelp: new NodejsInAppHelpProvider(),
        backup: new ServerBackupService(options),
        image: (await import("./services/image_provider.js")).serverImageProvider,
        config,
        extraAppInfo: {
            nodeVersion: process.version,
            dataDirectory: path.resolve(dataDirs.TRILIUM_DATA_DIR)
        }
    });
    const startTriliumServer = (await import("./www.js")).default;
    await startTriliumServer();

    if (!sql_init.isDbInitialized()) {
        getLog().banner(t("sql_init.db_not_initialized_server", { port }));
    }

    // 🔑 Perform post-startup initialization for multi-user SSO system
    // This runs immediately after server is ready, before any user connects
    await performStartupInitialization();
}

startApplication().catch((err) => {
    console.error("Fatal error during Trilium server startup:", err);
    process.exit(1);
});