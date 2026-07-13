import { i18n, ValidationError, sqlInit, options as optionsService, noteService, becca, attributeService, zipImportService, TaskContext, getLog } from "@triliumnext/core";
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';

import appPath from "../services/app_path.js";
import assetPath, { assetUrlFragment } from "../services/asset_path.js";
import openIDEncryption from '../services/encryption/open_id_encryption.js';
import openID from '../services/open_id.js';
import ssoAuthService from '../services/sso_auth.js';
import { loadLazy, reloadForUser, clearUserCache, getCurrentLoadedUserId } from '@triliumnext/core/src/becca/becca_loader';
import { getRedirectBasePath } from '../services/utils.js';

/**
 * Initialize personal demo data for a specific user on first login
 * This ensures each user has their own independent Calendar, Template, Miscellaneous, etc.
 * 
 * REVERSIBLE INITIALIZATION:
 * Instead of using a permanent flag, we check if the user's Calendar actually exists.
 * If the user deletes their Calendar and re-login, it will be re-imported.
 */
export async function initializeUserDataForUser(userId: string) {
    const log = getLog();
    
    log.info(`[USER-INIT] ===== START: Checking initialization for user '${userId}' =====`);
    
    try {
        const { getSql } = await import('@triliumnext/core');
        const sql = getSql();

        const existingNotes = sql.getRow<{ count: number }>(
            `SELECT COUNT(*) as count FROM notes WHERE userId = ? AND isDeleted = 0 AND title IN ('Journal', 'Calendar', 'Miscellaneous')`,
            [userId]
        );

        const userHasExistingData = existingNotes && existingNotes.count > 0;

        if (userHasExistingData) {
            log.info(`[USER-INIT] ✅ User '${userId}' already has ${existingNotes.count} core notes (Journal/Calendar/Miscellaneous), skipping import`);
            log.info(`[USER-INIT] ===== END: User '${userId}' already initialized, skipping =====`);
            return;
        }

        log.info(`[USER-INIT] ❌ No existing notes found for user='${userId}', starting import...`);
        
        // Try multiple possible paths for demo.zip (Docker + Development environments)
        const possiblePaths = [
            // 🔑 Docker production environment (most likely)
            path.join(process.cwd(), 'assets', 'db', 'demo.zip'),
            // Development environment
            path.join(process.cwd(), 'apps', 'server', 'src', 'assets', 'db', 'demo.zip'),
            // Alternative development paths
            path.join(process.cwd(), 'src', 'assets', 'db', 'demo.zip'),
            // Relative to script location (__dirname in dist/)
            path.join(__dirname, '..', 'assets', 'db', 'demo.zip'),
            path.join(__dirname, '..', '..', 'assets', 'db', 'demo.zip')
        ];
        
        let demoZipPath = null;
        let demoFileBuffer = null;
        
        for (const p of possiblePaths) {
            log.info(`[USER-INIT] Checking path: ${p}`);
            if (fs.existsSync(p)) {
                demoZipPath = p;
                demoFileBuffer = fs.readFileSync(p);
                log.info(`[USER-INIT] ✅ Found demo.zip at: ${p} (${demoFileBuffer.length} bytes)`);
                break;
            }
        }
        
        if (!demoZipPath || !demoFileBuffer) {
            log.error(`[USER-INIT] ❌ Demo file not found in any of these paths:`);
            possiblePaths.forEach(p => log.error(`  - ${p}`));
            log.info(`[USER-INIT] ===== END: No demo file found =====`);
            return;
        }
        
        // Import demo data under root note
        const rootNote = becca.getNoteOrThrow("root");
        
        log.info(`[USER-INIT] Got root note: ${rootNote.noteId}, title: ${rootNote.title}`);
        
        // Create task context for import (using TaskContext.getInstance() - correct API)
        const taskContext = TaskContext.getInstance(
            'user-init-' + userId,  // taskId
            'importNotes',  // taskType
            {
                safeImport: true,
                replaceUnderscoresWithSpaces: true
            }
        );
        
        log.info(`[USER-INIT] Created taskContext successfully, importing demo.zip...`);
        
        // Import the zip file with userId to make all notes belong to this user
        await zipImportService.importZip(taskContext, demoFileBuffer, rootNote, { 
            preserveIds: false,
            userId: userId  // All imported notes will have this userId
        });
        
        log.info(`[USER-INIT] ✅ Successfully initialized demo data for user '${userId}'`);
        log.info(`[USER-INIT] Created independent: Calendar, Miscellaneous, Day Note Template (all with userId=${userId})`);
        
        try {
            const { getSql: getSql2 } = await import('@triliumnext/core');
            const sql2 = getSql2();

            const importedJournalRow = sql2.getRow<{ noteId: string }>(
                `SELECT noteId FROM notes WHERE userId = ? AND title = 'Journal' AND isDeleted = 0 LIMIT 1`,
                [userId]
            );

            if (importedJournalRow && importedJournalRow.noteId) {
                const existingLabels = sql2.getRows<{ value: string }>(
                    `SELECT value FROM attributes WHERE noteId = ? AND type = 'label' AND name = 'calendarRoot' AND isDeleted = 0`,
                    [importedJournalRow.noteId]
                );

                if (!existingLabels || existingLabels.length === 0) {
                    attributeService.createLabel(importedJournalRow.noteId, 'calendarRoot');
                    log.info(`[USER-INIT] 🏷️ Auto-added #calendarRoot label to Journal (${importedJournalRow.noteId}) for user='${userId}'`);
                } else {
                    log.info(`[USER-INIT] Journal (${importedJournalRow.noteId}) already has #calendarRoot label`);
                }
            } else {
                log.info(`[USER-INIT] ⚠️ Could not find imported Journal in DB for user='${userId}' to add #calendarRoot label`);
            }
        } catch (labelErr: any) {
            log.error(`[USER-INIT] ⚠️ Failed to auto-add #calendarRoot label: ${labelErr.message}`);
        }
        
    } catch (error: any) {
        log.error(`[USER-INIT] ❌ Failed to initialize user data for '${userId}': ${error.message}`);
        log.error(`[USER-INIT] Stack trace: ${error.stack}`);
        // Don't throw - allow user to login even if init fails
    }
    
    log.info(`[USER-INIT] ===== END: Initialization check for user '${userId}' =====`);
}

function loginPage(req: Request, res: Response) {
    const token = req.query.token as string;
    const userIdParam = req.query.userId as string;

    // Priority: JWT token > URL userId parameter
    if (token) {
        // JWT token mode - parse and auto-login
        try {
            const user = ssoAuthService.verifySsoJwt(token);
            if (user && user.userId) {
                getLog().info(`[LOGIN] ===== JWT login detected for user: ${user.userId} =====`);
                
                req.session.regenerate(async () => {
                    (req.session as any).ssoUserId = user.userId;
                    (req.session as any).ssoUsername = user.username;
                    req.session.loggedIn = true;
                    (req.session as any).lastSsoToken = token;  // 🔑 Record token for future validation
                    req.session.lastAuthState = {
                        totpEnabled: false,
                        ssoEnabled: false
                    };

                    try {
                        const jwtPreviousUserId = getCurrentLoadedUserId();

                        if (jwtPreviousUserId && jwtPreviousUserId !== user.userId) {
                            getLog().info(`[LOGIN] 🔄 JWT User switching from '${jwtPreviousUserId}' to '${user.userId}'`);
                            clearUserCache();
                            loadLazy(user.userId);
                            getLog().info(`[LOGIN] ✅ JWT User cache pre-loaded for user: ${user.userId}`);
                        } else if (!jwtPreviousUserId) {
                            loadLazy(user.userId);
                            getLog().info(`[LOGIN] ✅ JWT User cache loaded for new login: ${user.userId}`);
                        } else {
                            getLog().info(`[LOGIN] Same JWT user '${user.userId}', cache already loaded`);
                        }

                        getLog().info(`[LOGIN] Checking initialization for JWT user: ${user.userId}...`);
                        await initializeUserDataForUser(user.userId);

                        const jwtCurrentLoadedId = getCurrentLoadedUserId();
                        if (jwtCurrentLoadedId === user.userId) {
                            const { becca: beccaCore } = await import('@triliumnext/core');
                            const noteCount = Object.keys(beccaCore.notes).length;
                            getLog().info(`[LOGIN] Cache already contains ${noteCount} notes for JWT user ${user.userId}, skipping reload`);
                        } else {
                            getLog().info(`[LOGIN] Reloading cache after potential data import for JWT user: ${user.userId}`);
                            loadLazy(user.userId);
                        }

                        const basePath = getRedirectBasePath(req);
                        const redirectUrl = `${basePath}/?` + (token ? `token=${encodeURIComponent(token)}` : '');
                        
                        // DEBUG: 查看 basePath 值
                        // console.log(basePath, '我是basePath', redirectUrl);
                        
                        getLog().info(`[LOGIN] 🔄 Redirecting to: ${redirectUrl} [basePath: ${basePath || '(direct)'}]`);
                        res.redirect(redirectUrl);
                    } catch (err: any) {
                        getLog().error(`[LOGIN] ⚠️ User data init failed but allowing login: ${err.message}`);
                        const basePath = getRedirectBasePath(req);
                        const fallbackUrl = `${basePath}/?` + (token ? `token=${encodeURIComponent(token)}` : '');
                        res.redirect(fallbackUrl);
                    }
                });
                return;
            }
        } catch (e: any) {
            getLog().info(`JWT token verification failed: ${e.message}`);
        }
    }

    if (userIdParam) {
        getLog().info(`[LOGIN] ===== Direct userId login detected for user: ${userIdParam} =====`);
        
        req.session.regenerate(async () => {
            (req.session as any).ssoUserId = userIdParam;
            req.session.loggedIn = true;
            req.session.lastAuthState = {
                totpEnabled: false,
                ssoEnabled: false
            };

            try {
                const previousUserId = getCurrentLoadedUserId();

                if (previousUserId && previousUserId !== userIdParam) {
                    getLog().info(`[LOGIN] 🔄 User switching from '${previousUserId}' to '${userIdParam}'`);
                    clearUserCache();
                    loadLazy(userIdParam);
                    getLog().info(`[LOGIN] ✅ User cache pre-loaded for user: ${userIdParam}`);
                } else if (!previousUserId) {
                    loadLazy(userIdParam);
                    getLog().info(`[LOGIN] ✅ User cache loaded for new login: ${userIdParam}`);
                } else {
                    getLog().info(`[LOGIN] Same user '${userIdParam}', cache already loaded`);
                }

                getLog().info(`[LOGIN] Checking initialization for user: ${userIdParam}...`);
                await initializeUserDataForUser(userIdParam);

                const currentLoadedId = getCurrentLoadedUserId();
                if (currentLoadedId === userIdParam) {
                    const { becca: beccaCore } = await import('@triliumnext/core');
                    const noteCount = Object.keys(beccaCore.notes).length;
                    getLog().info(`[LOGIN] Cache already contains ${noteCount} notes for user ${userIdParam}, skipping reload`);
                } else {
                    getLog().info(`[LOGIN] Reloading cache after potential data import for user: ${userIdParam}`);
                    loadLazy(userIdParam);
                }

                const basePath = getRedirectBasePath(req);
                res.redirect(basePath || '.');
            } catch (err: any) {
                getLog().error(`[LOGIN] ⚠️ User data init failed but allowing login: ${err.message}`);
                const basePath = getRedirectBasePath(req);
                res.redirect(basePath || '.');
            }
        });
        return;
    }

    // No token or userId - show login form (token already declared at line 177)
    res.render('login', {
        wrongPassword: false,
        totpEnabled: false,
        ssoEnabled: openID.isOpenIDEnabled(),
        ssoIssuerName: openID.getSSOIssuerName(),
        ssoIssuerIcon: openID.getSSOIssuerIcon(),
        assetPath,
        assetPathFragment: assetUrlFragment,
        appPath,
        currentLocale: i18n.getCurrentLocale(),
        token: token || null  // 🔑 Pass token to template (null if not present) - reuse existing variable
    });
}

function setPasswordPage(req: Request, res: Response) {
    res.render("set_password", {
        error: false,
        assetPath,
        appPath,
        currentLocale: i18n.getCurrentLocale()
    });
}

async function setPassword(req: Request, res: Response) {
    let { password1, password2 } = req.body;
    password1 = password1.trim();
    password2 = password2.trim();

    let error;

    if (password1 !== password2) {
        error = "Entered passwords don't match.";
    } else if (password1.length < 4) {
        error = "Password must be at least 4 characters long.";
    }

    if (error) {
        res.render("set_password", {
            error,
            assetPath,
            appPath,
            currentLocale: i18n.getCurrentLocale()
        });
        return;
    }

    const { passwordService } = await import("@triliumnext/core");
    await passwordService.setPassword(password1);

    const basePath = getRedirectBasePath(req);
    res.redirect(`${basePath}/login`);
}

/**
 * POST /login - Accept userId for direct login (no password required in SSO mode)
 */
async function login(req: Request, res: Response) {
    if (openID.isOpenIDEnabled()) {
        void res.oidc.login({
            returnTo: '/',
            authorizationParams: {
                prompt: 'consent',
                access_type: 'offline'
            }
        });
        return;
    }

    const userId = req.body.userId;

    if (!userId || typeof userId !== 'string' || !userId.trim()) {
        sendLoginError(req, res);
        return;
    }

    const trimmedUserId = userId.trim();
    
    getLog().info(`[LOGIN] ===== POST /login detected for user: ${trimmedUserId} =====`);
    
    req.session.regenerate(async () => {
        (req.session as any).ssoUserId = trimmedUserId;
        req.session.loggedIn = true;

        req.session.lastAuthState = {
            totpEnabled: false,
            ssoEnabled: false
        };

        getLog().info(`User logged in with userId: ${trimmedUserId}`);

        try {
            const postPreviousUserId = getCurrentLoadedUserId();

            if (postPreviousUserId && postPreviousUserId !== trimmedUserId) {
                getLog().info(`[LOGIN] 🔄 POST User switching from '${postPreviousUserId}' to '${trimmedUserId}'`);
                clearUserCache();
                loadLazy(trimmedUserId);
                getLog().info(`[LOGIN] ✅ POST User cache pre-loaded for user: ${trimmedUserId}`);
            } else if (!postPreviousUserId) {
                loadLazy(trimmedUserId);
                getLog().info(`[LOGIN] ✅ POST User cache loaded for new login: ${trimmedUserId}`);
            } else {
                getLog().info(`[LOGIN] Same POST user '${trimmedUserId}', cache already loaded`);
            }

            getLog().info(`[LOGIN] Checking initialization for POST user: ${trimmedUserId}...`);
            await initializeUserDataForUser(trimmedUserId);

            const postCurrentLoadedId = getCurrentLoadedUserId();
            if (postCurrentLoadedId === trimmedUserId) {
                const { becca: beccaCore } = await import('@triliumnext/core');
                const noteCount = Object.keys(beccaCore.notes).length;
                getLog().info(`[LOGIN] Cache already contains ${noteCount} notes for POST user ${trimmedUserId}, skipping reload`);
            } else {
                getLog().info(`[LOGIN] Reloading cache after potential data import for POST user: ${trimmedUserId}`);
                loadLazy(trimmedUserId);
            }

            const basePath = getRedirectBasePath(req);
            res.redirect(basePath || '.');
        } catch (err: any) {
            getLog().error(`[LOGIN] ⚠️ User data init or lazy load failed but allowing login: ${err.message}`);
            const basePath = getRedirectBasePath(req);
            res.redirect(basePath || '.');
        }
    });
}

function sendLoginError(req: Request, res: Response) {
    getLog().info(`WARNING: Invalid login attempt from ${req.ip}, rejecting.`);

    const errorToken = req.query.token as string;  // 🔑 Get token for loading overlay on error
    res.status(401).render('login', {
        wrongPassword: true,
        totpEnabled: false,
        ssoEnabled: openID.isOpenIDEnabled(),
        assetPath,
        assetPathFragment: assetUrlFragment,
        appPath,
        currentLocale: i18n.getCurrentLocale(),
        token: errorToken || null  // 🔑 Pass token to template (null if not present)
    });
}

function logout(req: Request, res: Response) {
    const userId = getCurrentLoadedUserId();
    getLog().info(`[LOGOUT] User logging out: ${userId || 'unknown'}`);

    req.session.regenerate(() => {
        req.session.loggedIn = false;

        clearUserCache();
        loadLazy();
        getLog().info(`[LOGOUT] ✅ Cache cleared, reloaded system-only data`);

        if (openID.isOpenIDEnabled() && openIDEncryption.isSubjectIdentifierSaved()) {
            const basePath = getRedirectBasePath(req);
            void res.oidc.logout({ returnTo: basePath || '/' });
        } else {
            const basePath = getRedirectBasePath(req);
            res.redirect(`${basePath}/login`);
        }
    });
}

export default {
    loginPage,
    setPasswordPage,
    setPassword,
    login,
    logout
};