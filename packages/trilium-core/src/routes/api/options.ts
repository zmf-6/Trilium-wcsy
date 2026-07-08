

import type { OptionNames } from "@triliumnext/commons";
import type { Request } from "express";

import attributeService from "../../services/attributes.js";
import becca from "../../becca/becca.js";
import BOption from "../../becca/entities/boption.js";
import config from "../../services/config.js";
import { changeLanguage } from "../../services/i18n.js";
import { getLog } from "../../services/log.js";
import optionService from "../../services/options.js";
import searchService from "../../services/search/services/search.js";
import { getSql } from "../../services/sql/index.js";
import { ValidationError } from "../../errors.js";
import { getCurrentUserId } from "../../services/user_context.js";

interface UserTheme {
    val: string; // value of the theme, used in the URL
    title: string; // title of the theme, displayed in the UI
    noteId: string; // ID of the note containing the theme
    icon: string; // icon class of the note
    appThemeBase?: "next" | "next-light" | "next-dark"; // optional base theme to load underneath the custom theme
}

// options allowed to be updated directly in the Options dialog
const ALLOWED_OPTIONS = new Set<OptionNames>([
    "eraseEntitiesAfterTimeInSeconds",
    "eraseEntitiesAfterTimeScale",
    "protectedSessionTimeout",
    "protectedSessionTimeoutTimeScale",
    "revisionSnapshotTimeInterval",
    "revisionSnapshotTimeIntervalTimeScale",
    "revisionSnapshotNumberLimit",
    "zoomFactor",
    "theme",
    "codeBlockTheme",
    "codeBlockThemeMatchesApp",
    "codeBlockThemeLight",
    "codeBlockThemeDark",
    "codeBlockWordWrap",
    "codeBlockTabWidth",
    "codeNoteTheme",
    "codeNoteThemeMatchesApp",
    "codeNoteThemeLight",
    "codeNoteThemeDark",
    "codeNoteTabWidth",
    "codeNoteIndentWithTabs",
    "syncServerHost",
    "syncServerTimeout",
    "syncServerTimeoutTimeScale",
    "syncProxy",
    "hoistedNoteId",
    "mainFontSize",
    "mainFontFamily",
    "treeFontSize",
    "treeFontFamily",
    "detailFontSize",
    "detailFontFamily",
    "monospaceFontSize",
    "monospaceFontFamily",
    "openNoteContexts",
    "vimKeymapEnabled",
    "codeLineWrapEnabled",
    "codeNotesMimeTypes",
    "spellCheckEnabled",
    "spellCheckLanguageCode",
    "imageMaxWidthHeight",
    "imageJpegQuality",
    "leftPaneWidth",
    "leftPaneVisible",
    "rightPaneWidth",
    "rightPaneCollapsedItems",
    "rightPaneVisible",
    "nativeTitleBarVisible",
    "headingStyle",
    "autoCollapseNoteTree",
    "autoReadonlySizeText",
    "customDateTimeFormat",
    "autoReadonlySizeCode",
    "overrideThemeFonts",
    "dailyBackupEnabled",
    "weeklyBackupEnabled",
    "monthlyBackupEnabled",
    "motionEnabled",
    "shadowsEnabled",
    "smoothScrollEnabled",
    "backdropEffectsEnabled",
    "maxContentWidth",
    "centerContent",
    "compressImages",
    "downloadImagesAutomatically",
    "minTocHeadings",
    "highlightsList",
    "checkForUpdates",
    "disableTray",
    "closeToTray",
    "launchOnStartup",
    "hideOnAutoStart",
    "eraseUnusedAttachmentsAfterSeconds",
    "eraseUnusedAttachmentsAfterTimeScale",
    "customSearchEngineName",
    "customSearchEngineUrl",
    "editedNotesOpenInRibbon",
    "locale",
    "formattingLocale",
    "firstDayOfWeek",
    "firstWeekOfYear",
    "minDaysInFirstWeek",
    "languages",
    "textNoteEditorType",
    "textNoteEditorMultilineToolbar",
    "textNoteEmojiCompletionEnabled",
    "textNoteCompletionEnabled",
    "textNoteSlashCommandsEnabled",
    "includeNoteDefaultBoxSize",
    "layoutOrientation",
    "backgroundEffects",
    "allowedHtmlTags",
    "searchEnableFuzzyMatching",
    "searchAutocompleteFuzzy",
    "redirectBareDomain",
    "showLoginInShareTheme",
    "splitEditorOrientation",
    "seenCallToActions",
    "experimentalFeatures",
    "newLayout",
    "mfaEnabled",
    "mfaMethod",
    // LLM options
    "aiEnabled",
    "llmProviders",
    "mcpEnabled",
    // OCR options
    "ocrAutoProcessImages",
    "ocrMinConfidence"
]);

// Options that contain secrets (API keys, tokens, etc.).
// These can be written by the client but are never sent back in GET responses.
const WRITE_ONLY_OPTIONS = new Set<string>([
    "openaiApiKey",
    "anthropicApiKey"
]);

// 🔑 Multi-user SSO: Option isolation configuration
// 
// GLOBAL_OPTIONS: Shared across all users (not isolated by userId)
// - Language/Locale settings (unified Chinese interface)
// - Sync/Backup settings (system-level configuration)
// - Security/System settings (global policies)
// - AI/LLM settings (shared API keys and models)
//
// USER_SPECIFIC_OPTIONS: Isolated per user (each user has own value)
// - Appearance/Theme (personal preference)
// - Font/Typography (personal readability)
// - Editor preferences (personal workflow)
// - Layout/UI layout (personal workspace)
// - Search/Feature toggles (personal usage patterns)

const GLOBAL_OPTIONS = new Set<OptionNames>([
    // 🌐 Language & Locale (Global - unified Chinese interface)
    "locale",
    "formattingLocale",
    "firstDayOfWeek",
    "firstWeekOfYear", 
    "minDaysInFirstWeek",
    "languages",
    
    // ☁️ Sync Settings (System-level)
    "syncServerHost",
    "syncServerTimeout",
    "syncServerTimeoutTimeScale",
    "syncProxy",
    
    // 💾 Backup Settings (System-level)
    "dailyBackupEnabled",
    "weeklyBackupEnabled",
    "monthlyBackupEnabled",
    
    // 🔒 Security & System Policies (Global)
    "protectedSessionTimeout",
    "protectedSessionTimeoutTimeScale",
    "mfaEnabled",
    "mfaMethod",
    "eraseEntitiesAfterTimeInSeconds",
    "eraseEntitiesAfterTimeScale",
    "revisionSnapshotTimeInterval",
    "revisionSnapshotTimeIntervalTimeScale",
    "revisionSnapshotNumberLimit",
    "checkForUpdates",
    "experimentalFeatures",
    "seenCallToActions",
    
    // 🖥️ Desktop App Settings (Electron-specific, global)
    "disableTray",
    "closeToTray",
    "launchOnStartup",
    "hideOnAutoStart",
    "nativeTitleBarVisible",
    
    // 🤖 AI/LLM Settings (Shared API keys and models)
    "aiEnabled",
    "llmProviders",
    "mcpEnabled",
    
    // 🔍 OCR Settings (Global configuration)
    "ocrAutoProcessImages",
    "ocrMinConfidence",
    
    // ⚙️ Other System Settings
    "hoistedNoteId",
    "redirectBareDomain",
    "showLoginInShareTheme",
    "newLayout",
    "allowedHtmlTags"
]);

/**
 * Check if an option should be global (shared across all users) or user-specific.
 * Global options are stored with userId=NULL regardless of who changes them.
 * User-specific options are stored with the current user's userId.
 */
function isGlobalOption(optionName: string): boolean {
    return GLOBAL_OPTIONS.has(optionName as OptionNames);
}

function getOptions() {
    const userId = getCurrentUserId();
    const optionMap = optionService.getOptionMap();
    const resultMap: Record<string, string> = {};

    // 🔑 Log user context for debugging multi-user isolation
    if (userId) {
        getLog().info(`[OPTIONS] Getting options for user='${userId}', total options in map: ${Object.keys(optionMap).length}`);
    }

    for (const optionName in optionMap) {
        if (isReadable(optionName)) {
            resultMap[optionName] = optionMap[optionName as OptionNames];
            
            // 🔑 Debug: Log critical options to verify isolation
            if (userId && ["locale", "theme", "formattingLocale"].includes(optionName)) {
                getLog().info(`[OPTIONS] User '${userId}' → ${optionName}='${resultMap[optionName]}'`);
            }
        }
    }

    resultMap["isPasswordSet"] = optionMap["passwordVerificationHash"] ? "true" : "false";

    // Expose boolean flags for write-only (secret) options so the client
    // knows whether a value has been configured without revealing the value.
    for (const secretOption of WRITE_ONLY_OPTIONS) {
        resultMap[`is${secretOption.charAt(0).toUpperCase()}${secretOption.slice(1)}Set`] =
            optionMap[secretOption] ? "true" : "false";
    }
    // Expose scripting config (read-only, from config.ini / env vars)
    resultMap["backendScriptingEnabled"] = config.Security.backendScriptingEnabled ? "true" : "false";
    resultMap["sqlConsoleEnabled"] = config.Security.sqlConsoleEnabled ? "true" : "false";

    // Detect if the user has any backend scripts with #run labels (backendStartup, hourly, daily).
    // Filter by MIME type since #run can also appear on frontend scripts.
    const hasUserBackendScripts = attributeService.getNotesWithLabel("run")
        .some((note) => note.mime === "application/javascript;env=backend");
    resultMap["hasUserBackendScripts"] = hasUserBackendScripts ? "true" : "false";

    // if database is read-only, disable editing in UI by setting 0 here
    if (config.General.readOnly) {
        resultMap["autoReadonlySizeText"] = "0";
        resultMap["autoReadonlySizeCode"] = "0";
        resultMap["databaseReadonly"] = "true";
    }

    return resultMap;
}

async function updateOption(req: Request<{ name: string; value: string }>) {
    const { name, value } = req.params;
    const userId = getCurrentUserId();

    // 🔑 Log option updates for multi-user debugging
    getLog().info(`[OPTIONS] User '${userId}' updating option '${name}'='${value}'`);

    if (!update(name, value)) {
        throw new ValidationError("not allowed option to change");
    }

    if (name === "locale") {
        getLog().info(`[OPTIONS] User '${userId}' changed locale to '${value}', calling changeLanguage()`);
        await changeLanguage(value);
    }
}

async function updateOptions(req: Request) {
    const userId = getCurrentUserId();
    
    // 🔑 Log batch option updates
    getLog().info(`[OPTIONS] User '${userId}' batch updating ${Object.keys(req.body).length} options`);

    // The route is registered with asyncApiRoute (no automatic transaction wrapping) because the
    // synchronous sql.transactional() cannot await promises — the transaction would commit at the
    // first await and changeLanguage() would run outside it. Wrap the option-setting loop manually
    // so a failure mid-batch still rolls back earlier options in the same request.
    getSql().transactional(() => {
        for (const optionName in req.body) {
            if (!update(optionName, req.body[optionName])) {
                // this should be improved
                // it should return 400 instead of current 500, but at least it now rollbacks transaction
                throw new Error(`Option '${optionName}' is not allowed to be changed`);
            }
        }
    });

    if ("locale" in req.body) {
        const newLocale = req.body["locale"];
        getLog().info(`[OPTIONS] User '${userId}' batch changed locale to '${newLocale}', calling changeLanguage()`);
        await changeLanguage(newLocale);
    }
}

function update(name: string, value: string) {
    if (!isAllowed(name)) {
        return false;
    }

    const userId = getCurrentUserId();
    
    // 🔑 Determine if this is a global or user-specific option
    const global = isGlobalOption(name);
    const effectiveUserId = global ? null : userId;  // Global options use NULL userId

    if (name !== "openNoteContexts") {
        const logValue = (WRITE_ONLY_OPTIONS as Set<string>).has(name)
            ? "[redacted]"
            : value;
        
        if (global) {
            getLog().info(`[OPTIONS] [GLOBAL] Updating '${name}' to '${logValue}' (shared across all users)`);
        } else {
            getLog().info(`[OPTIONS] [USER-${userId}] Updating '${name}' to '${logValue}' (user-specific)`);
        }
    }

    // 🔑 For global options, temporarily override userId to NULL
    // This ensures language/sync/backup settings are shared
    if (global && userId) {
        // Save with userId=NULL for global options
        const existingOption = becca.allOptionsList.find(opt => opt.name === name && !opt.userId);
        
        if (existingOption) {
            existingOption.value = value;
            existingOption.save();
        } else {
            // Create new global option with userId=NULL
            new BOption({
                name: name,
                value: value,
                isSynced: true,
                userId: undefined  // This will be NULL in DB
            }).save();
        }
    } else {
        // Normal user-specific option save
        optionService.setOption(name as OptionNames, value);
    }

    // 🔑 Verify save result for critical options
    if (["locale", "theme", "formattingLocale", "syncServerHost"].includes(name)) {
        const savedValue = optionService.getOptionOrNull(name as OptionNames);
        const isolationType = global ? "GLOBAL" : `USER-${userId}`;
        getLog().info(`[OPTIONS] [${isolationType}] Verified: ${name}='${savedValue}'`);
    }

    return true;
}

function getUserThemes() {
    const notes = searchService.searchNotes("#appTheme", { ignoreHoistedNote: true });
    const ret: UserTheme[] = [];

    for (const note of notes) {
        const title = note.getTitleOrProtected();
        let value = note.getOwnedLabelValue("appTheme");

        if (!value) {
            value = title.toLowerCase().replace(/[^a-z0-9]/gi, "-");
        }

        ret.push({
            val: value,
            title,
            noteId: note.noteId,
            icon: note.getIcon(),
            appThemeBase: (note.getLabelValue("appThemeBase") ?? undefined) as "next" | "next-light" | "next-dark" | undefined
        });
    }

    return ret;
}

/** Check if an option can be read by the client (GET responses). */
function isReadable(name: string) {
    return (ALLOWED_OPTIONS as Set<string>).has(name)
        || name.startsWith("keyboardShortcuts")
        || name.endsWith("Collapsed")
        || name.startsWith("hideArchivedNotes");
}

/** Check if an option can be written by the client (PUT requests). */
function isAllowed(name: string) {
    return isReadable(name)
        || (WRITE_ONLY_OPTIONS as Set<string>).has(name);
}

export default {
    getOptions,
    updateOption,
    updateOptions,
    getUserThemes
};