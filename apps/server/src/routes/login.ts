import { i18n, ValidationError, sqlInit, options as optionsService, noteService, becca, attributeService, zipImportService, TaskContext, getLog } from "@triliumnext/core";
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';

import appPath from "../services/app_path.js";
import assetPath, { assetUrlFragment } from "../services/asset_path.js";
import openIDEncryption from '../services/encryption/open_id_encryption.js';
import openID from '../services/open_id.js';
import ssoAuthService from '../services/sso_auth.js';

/**
 * Initialize personal demo data for a specific user on first login
 * This ensures each user has their own independent Calendar, Template, Miscellaneous, etc.
 * 
 * REVERSIBLE INITIALIZATION:
 * Instead of using a permanent flag, we check if the user's Calendar actually exists.
 * If the user deletes their Calendar and re-login, it will be re-imported.
 */
async function initializeUserDataForUser(userId: string) {
    const log = getLog();
    
    log.info(`[USER-INIT] ===== START: Checking initialization for user '${userId}' =====`);
    
    try {
        // Check if user's Calendar/Journal already exists (reversible check)
        // 🔑 FIX: Search specifically for THIS USER's Journal, not just any #calendarRoot
        const { search: searchSvc, SearchContext, becca: beccaCore } = await import('@triliumnext/core');
        
        log.info(`[USER-INIT] Imported search service successfully`);
        
        // Method 1: Find Journal by title + userId (MOST RELIABLE!)
        let userJournal = null;
        
        try {
            const allJournals = searchSvc.searchNotes(
                `#title="Journal"`,
                { includeArchivedNotes: true, ignoreHoistedNote: false }
            );
            
            log.info(`[USER-INIT] Found ${allJournals.length} total Journals in system`);
            
            // Filter to find the one belonging to current user
            for (const journal of allJournals) {
                log.info(`[USER-INIT]   Checking Journal: noteId='${journal.noteId}', userId='${journal.userId}', title='${journal.title}'`);
                if (journal.userId === userId) {
                    userJournal = journal;
                    log.info(`[USER-INIT] ✅ Found user's own Journal: ${journal.noteId}`);
                    break;
                }
            }
            
            if (!userJournal) {
                log.info(`[USER-INIT] ⚠️ No Journal found with userId='${userId}' among ${allJournals.length} Journals`);
                
                // Method 2: Fallback - check root's children directly
                const rootNote = beccaCore.getNoteOrThrow("root");
                if (rootNote && rootNote.children) {
                    for (const childBranch of rootNote.children) {
                        const childNote = childBranch.note || beccaCore.getNote(childBranch.noteId);
                        if (childNote && 
                            (childNote.title === "Journal" || childNote.title === "Calendar") &&
                            childNote.userId === userId) {
                            userJournal = childNote;
                            log.info(`[USER-INIT] ✅ Found user's Journal via root children traversal: ${childNote.noteId}`);
                            break;
                        }
                    }
                }
            }
            
        } catch (searchErr: any) {
            log.error(`[USER-INIT] Error searching for Journals: ${searchErr.message}`);
        }
        
        // Determine if user needs initialization
        const userCalendarExists = !!userJournal;
        
        if (userCalendarExists && userJournal) {
            log.info(`[USER-INIT] ✅ User '${userId}' already has Journal (${userJournal.noteId}), skipping import`);
            log.info(`[USER-INIT] ===== END: User '${userId}' already initialized, skipping =====`);
            return; // Already initialized for this user
        }
        
        log.info(`[USER-INIT] ❌ No Journal found for user='${userId}', starting import...`);
        
        // Try multiple possible paths for demo.zip
        const possiblePaths = [
            path.join(process.cwd(), 'apps', 'server', 'src', 'assets', 'db', 'demo.zip'),
            path.join(process.cwd(), 'src', 'assets', 'db', 'demo.zip'),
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
        
        // 🔑 CRITICAL: Auto-add #calendarRoot label to imported Journal for fast future lookups!
        try {
            const { search: searchSvc, SearchContext } = await import('@triliumnext/core');
            
            const importedJournal = searchSvc.findFirstNoteWithQuery(
                `#title="Journal"`,
                new SearchContext({ ancestorNoteId: "root" })
            );
            
            if (importedJournal && importedJournal.userId === userId) {
                if (!importedJournal.hasLabel('calendarRoot')) {
                    attributeService.createLabel(importedJournal.noteId, 'calendarRoot');
                    log.info(`[USER-INIT] 🏷️ Auto-added #calendarRoot label to Journal (${importedJournal.noteId}) for user='${userId}'`);
                } else {
                    log.info(`[USER-INIT] Journal (${importedJournal.noteId}) already has #calendarRoot label`);
                }
            } else {
                log.warn(`[USER-INIT] ⚠️ Could not find imported Journal for user='${userId}' to add #calendarRoot label`);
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
                        // 🔑 等待用户数据初始化完成后再重定向（确保数据已导入）
                        getLog().info(`[LOGIN] Waiting for user data initialization to complete...`);
                        await initializeUserDataForUser(user.userId);
                        getLog().info(`[LOGIN] ✅ User data ready, redirecting to main page...`);

                        // 🔑 FIX: Preserve token in redirect URL so bootstrap can validate it
                        const redirectUrl = '/?' + (token ? `token=${encodeURIComponent(token)}` : '');
                        getLog().info(`[LOGIN] 🔄 Redirecting to: ${redirectUrl}`);
                        res.redirect(redirectUrl);
                    } catch (err: any) {
                        getLog().error(`[LOGIN] ⚠️ User data init failed but allowing login: ${err.message}`);
                        const fallbackUrl = '/?' + (token ? `token=${encodeURIComponent(token)}` : '');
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
                // 🔑 等待用户数据初始化完成后再重定向（确保数据已导入）
                getLog().info(`[LOGIN] Waiting for user data initialization to complete...`);
                await initializeUserDataForUser(userIdParam);
                getLog().info(`[LOGIN] ✅ User data ready, redirecting to main page...`);
                
                res.redirect('.');
            } catch (err: any) {
                getLog().error(`[LOGIN] ⚠️ User data init failed but allowing login: ${err.message}`);
                res.redirect('.');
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

    res.redirect("login");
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
            // 🔑 等待用户数据初始化完成后再重定向（确保数据已导入）
            getLog().info(`[LOGIN] Waiting for user data initialization to complete...`);
            await initializeUserDataForUser(trimmedUserId);
            getLog().info(`[LOGIN] ✅ User data ready, redirecting to main page...`);
            
            // 初始化完成，重定向到主界面（此时数据已经可见）
            res.redirect('.');
        } catch (err: any) {
            // 即使初始化失败也允许登录，只是没有demo数据
            getLog().error(`[LOGIN] ⚠️ User data init failed but allowing login: ${err.message}`);
            res.redirect('.');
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
    req.session.regenerate(() => {
        req.session.loggedIn = false;

        if (openID.isOpenIDEnabled() && openIDEncryption.isSubjectIdentifierSaved()) {
            void res.oidc.logout({ returnTo: '/' });
        } else {
            res.redirect('login');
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