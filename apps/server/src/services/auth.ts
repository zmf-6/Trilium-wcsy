import { attributes, cls, options, password as passwordService, password_encryption as passwordEncryptionService, setCurrentUserId } from "@triliumnext/core";
import type { NextFunction, Request, Response } from "express";

import config from "./config.js";
import { isInternalElectronRequest } from "./electron_request.js";
import etapiTokenService from "./etapi_tokens.js";
import { getLog } from "@triliumnext/core";
import { namespace } from "../cls_provider.js";
import openID from "./open_id.js";
import sqlInit from "./sql_init.js";
import totp from "./totp.js";
import { isElectron, getRedirectBasePath } from "./utils.js";
import { initializeUserDataForUser } from "../routes/login.js";

let noAuthentication = false;
refreshAuth();

async function checkAuth(req: Request, res: Response, next: NextFunction) {
    if (!sqlInit.isDbInitialized()) {
        // DB not initialized — let the request through so the client app
        // can show its setup UI based on the bootstrap response.
        return next();
    }

    const currentTotpStatus = totp.isTotpEnabled();
    const currentSsoStatus = openID.isOpenIDEnabled();
    const lastAuthState = req.session.lastAuthState || { totpEnabled: false, ssoEnabled: false };

    if (isInternalElectronRequest(req) || noAuthentication) {
        next();
        return;
    } else if (!req.session.loggedIn && !noAuthentication) {
        // check redirectBareDomain option first

        // cannot use options.getOptionBool currently => it will throw an error on new installations
        // TriliumNextTODO: look into potentially creating an getOptionBoolOrNull instead
        const hasRedirectBareDomain = options.getOptionOrNull("redirectBareDomain") === "true";

        if (hasRedirectBareDomain) {
            // Check if any note has the #shareRoot label
            const shareRootNotes = attributes.getNotesWithLabel("shareRoot");
            if (shareRootNotes.length === 0) {
                res.status(404).json({ message: "Share root not found. Please set up a note with #shareRoot label first." });
                return;
            }
        }

        // 🔑 FIX: Preserve token parameter when redirecting to login page for SSO iframe embedding
        // This ensures JWT token is not lost during authentication redirect
        const token = req.query.token as string;
        const userIdParam = req.query.userId as string;

        let redirectUrl = hasRedirectBareDomain ? "share" : "login";

        // 🆕 IFRAME SSO: If this is an iframe request with JWT token, auto-login directly!
        const referer = req.headers.referer || '';
        const isIframe = referer.length > 0 && !referer.includes(req.get('host') || '');
        
        if (isIframe && token) {
            getLog().info(`[AUTH-IFRAME] 🎯 Detected iframe with JWT token, attempting direct SSO login...`);
            
            try {
                const ssoAuthService = (await import('../services/sso_auth')).default;
                const user = ssoAuthService.verifySsoJwt(token);
                
                if (user && user.userId) {
                    getLog().info(`[AUTH-IFRAME] ✅ JWT verified for user: ${user.userId}`);
                    
                    // 🔑 关键修复：直接更新现有 session，不使用 regenerate()
                    // 避免 session ID 变更导致前端 API 请求 401 错误
                    try {
                        // 直接设置 session 属性（保持原有 session ID）
                        (req.session as any).ssoUserId = user.userId;
                        (req.session as any).ssoUsername = user.username || '';
                        req.session.loggedIn = true;
                        (req.session as any).lastSsoToken = token;
                        req.session.lastAuthState = {
                            totpEnabled: false,
                            ssoEnabled: false
                        };
                        
                        // 手动保存 session（确保立即生效）
                        req.session.save((saveErr) => {
                            if (saveErr) {
                                console.error('[AUTH-IFRAME] Error saving session:', saveErr);
                            } else {
                                const basePath = getRedirectBasePath(req);
                                getLog().info(`[AUTH-IFRAME] ✅ Session saved, redirecting to app... [basePath: ${basePath || '(direct)'}]`);
                                res.redirect(`${basePath}/?token=${encodeURIComponent(token)}`);
                            }
                        });
                    } catch (sessionError) {
                        console.error('[AUTH-IFRAME] Critical error updating session:', sessionError);
                        const basePath = getRedirectBasePath(req);
                        // fallback to normal login
                        res.redirect(`${basePath}?token=${encodeURIComponent(token)}`);
                    }
                    
                    return;  // ← 关键：不再继续执行后面的 redirect！
                } else {
                    getLog().info(`[AUTH-IFRAME] ⚠️ Failed to verify JWT, falling back to normal login`);
                }
            } catch (error) {
                console.error('[AUTH-IFRAME] Error during SSO:', error);
            }
        }

        // Append token or userId to redirect URL to preserve SSO credentials
        if (token) {
            redirectUrl += `?token=${encodeURIComponent(token)}`;
            getLog().info(`[AUTH] Redirecting to login with preserved token for SSO`);
        } else if (userIdParam) {
            redirectUrl += `?userId=${encodeURIComponent(userIdParam)}`;
            getLog().info(`[AUTH] Redirecting to login with preserved userId for SSO`);
        }

        res.redirect(redirectUrl);
    } else if (currentTotpStatus !== lastAuthState.totpEnabled || currentSsoStatus !== lastAuthState.ssoEnabled) {
        req.session.destroy((err) => {
            if (err) console.error('Error destroying session:', err);

            // 🔑 Preserve token parameter on session destroy redirect
            const token = req.query.token as string;
            const userIdParam = req.query.userId as string;
            let loginUrl = 'login';

            if (token) {
                loginUrl += `?token=${encodeURIComponent(token)}`;
            } else if (userIdParam) {
                loginUrl += `?userId=${encodeURIComponent(userIdParam)}`;
            }

            res.redirect(loginUrl);
        });
        return;
    } else if (currentSsoStatus) {
        if (req.oidc?.isAuthenticated() && req.session.loggedIn) {
            next();
            return;
        }

        // 🔑 Preserve token parameter on SSO redirect
        const token2 = req.query.token as string;
        const userIdParam2 = req.query.userId as string;
        let loginUrl2 = 'login';

        if (token2) {
            loginUrl2 += `?token=${encodeURIComponent(token2)}`;
        } else if (userIdParam2) {
            loginUrl2 += `?userId=${encodeURIComponent(userIdParam2)}`;
        }

        res.redirect(loginUrl2);
        return;
    } else {
        // 🔑 NEW: Token consistency check for iframe user switching
        // This check runs during page navigation (not AJAX), so HTTP 302 redirects work reliably
        const currentUrlToken = req.query.token as string;
        const sessionToken = (req.session as any)?.lastSsoToken;

        if (currentUrlToken && sessionToken && currentUrlToken !== sessionToken) {
            const referer = req.headers.referer || '';
            const isIframe = referer.length > 0 && !referer.includes(req.get('host') || '');
            
            getLog().info(`[TOKEN-SWITCH] 🔄 Token mismatch detected in checkAuth! Forcing re-login...`);
            getLog().info(`[TOKEN-SWITCH] URL token: ${currentUrlToken.substring(0, 20)}...`);
            getLog().info(`[TOKEN-SWITCH] Session token: ${sessionToken.substring(0, 20)}...`);
            getLog().info(`[TOKEN-SWITCH] Is iframe request: ${isIframe}`);

            if (isIframe) {
                getLog().info(`[TOKEN-SWITCH] 🔧 IFRAME DETECTED - Auto-fixing token for seamless SSO login`);
                
                const ssoAuthService = (await import('../services/sso_auth')).default;
                const user = ssoAuthService.verifySsoJwt(currentUrlToken);
                
                if (user && user.userId) {
                    // 🔑 关键修复：直接更新现有 session，不使用 regenerate()
                    try {
                        (req.session as any).ssoUserId = user.userId;
                        (req.session as any).ssoUsername = user.username || '';
                        req.session.loggedIn = true;
                        (req.session as any).lastSsoToken = currentUrlToken;
                        req.session.lastAuthState = {
                            totpEnabled: false,
                            ssoEnabled: false
                        };
                        
                        getLog().info(`[TOKEN-SWITCH] ✅ Full session rebuilt for iframe user: ${user.userId}`);
                        
                        // 🚨 关键修复：先保存 session，确保后续请求能正确认证
                        await new Promise<void>((resolve, reject) => {
                            req.session.save((err) => {
                                if (err) {
                                    console.error('[TOKEN-SWITCH] Error saving session before init:', err);
                                    reject(err);
                                } else {
                                    getLog().info(`[TOKEN-SWITCH] ✅ Session saved before user initialization`);
                                    resolve();
                                }
                            });
                        });
                        
                        // 🆕 初始化用户数据（首次登录导入 demo.zip）
                        // 使用 cls.init() 包装以确保有正确的 CLS 上下文
                        getLog().info(`[TOKEN-SWITCH] Checking initialization for user: ${user.userId}...`);
                        
                        namespace.bindEmitter(req);
                        namespace.bindEmitter(res);
                        
                        await cls.init(async () => {
                            cls.set("componentId", req.headers["trilium-component-id"]);
                            cls.set("localNowDateTime", req.headers["trilium-local-now-datetime"]);
                            cls.set("hoistedNoteId", req.headers["trilium-hoisted-note-id"] || "root");
                            
                            // 设置用户上下文（多用户数据隔离）
                            setCurrentUserId(user.userId);
                            
                            await initializeUserDataForUser(user.userId);
                        });
                        
                        // 重定向（session 已在上面保存）
                        const basePath = getRedirectBasePath(req);
                        
                        // 🔄 重定向回原 URL（带 token），让浏览器重新发起请求
                        const originalPath = req.originalUrl || '/';
                        
                        const redirectUrl = originalPath.includes('token=') 
                            ? originalPath 
                            : `${originalPath}?token=${encodeURIComponent(currentUrlToken)}`;
                        
                        getLog().info(`[TOKEN-SWITCH] 🔄 Redirecting iframe to: ${basePath}${redirectUrl.substring(0, 50)}... [basePath: ${basePath || '(direct)'}]`);
                        res.redirect(`${basePath}${redirectUrl}`);
                    } catch (sessionError) {
                        console.error('[TOKEN-SWITCH] Critical error updating session:', sessionError);
                        const basePath = getRedirectBasePath(req);
                        res.redirect(`${basePath}?token=${encodeURIComponent(currentUrlToken)}`);
                    }
                    
                    return;
                } else {
                    getLog().error(`[TOKEN-SWITCH] ❌ Failed to parse JWT token in iframe mode, falling back to redirect`);
                    
                    req.session.destroy((err) => {
                        if (err) {
                            console.error('[TOKEN-SWITCH] Error destroying session:', err);
                        }

                        res.clearCookie('trilium.sid', {
                            path: '/',
                            httpOnly: true,
                            secure: false,
                            sameSite: 'lax'
                        });

                        const loginUrl = `/trilium?token=${encodeURIComponent(currentUrlToken)}`;
                        res.redirect(loginUrl);
                    });
                }
                return;
            }

            req.session.destroy((err) => {
                if (err) {
                    console.error('[TOKEN-SWITCH] Error destroying session:', err);
                }

                res.clearCookie('trilium.sid', {
                    path: '/',
                    httpOnly: true,
                    secure: false,
                    sameSite: 'lax'
                });

                const loginUrl = `/trilium?token=${encodeURIComponent(currentUrlToken)}`;
                getLog().info(`[TOKEN-SWITCH] 🔄 Redirecting to login page from checkAuth...`);
                res.redirect(loginUrl);
            });
            return;
        }

        next();
    }
}

/**
 * Rechecks whether authentication is needed or not by re-reading the config.
 * The value is cached to avoid reading at every request.
 *
 * Generally this method should only be called during tests.
 */
export function refreshAuth() {
    noAuthentication = (config.General && config.General.noAuthentication === true);
}

// for electron things which need network stuff
//  currently, we're doing that for file upload because handling form data seems to be difficult
function checkApiAuthOrElectron(req: Request, res: Response, next: NextFunction) {
    if (!sqlInit.isDbInitialized()) {
        return next();
    }

    if (!req.session.loggedIn && !isInternalElectronRequest(req) && !noAuthentication) {
        console.warn(`Missing session with ID '${req.sessionID}'.`);
        reject(req, res, "Logged in session not found");
    } else {
        next();
    }
}

function checkApiAuth(req: Request, res: Response, next: NextFunction) {
    if (!sqlInit.isDbInitialized()) {
        return next();
    }

    // The desktop renderer is trusted (it's our own UI). API requests come in
    // via the `trilium-app://` custom protocol where Express sessions don't
    // round-trip — those carry the internal-electron marker and bypass auth.
    // Requests that arrive over the desktop's TCP HTTP listener (LAN, DNS-
    // rebound browser, co-resident process) do NOT carry the marker and go
    // through the normal session check.
    if (isInternalElectronRequest(req) || noAuthentication) {
        return next();
    }

    if (!req.session.loggedIn) {
        console.warn(`Missing session with ID '${req.sessionID}'.`);
        reject(req, res, "Logged in session not found");
    } else {
        next();
    }
}

function checkAppInitialized(_req: Request, _res: Response, next: NextFunction) {
    // Let the client app handle the uninitialized state via its setup UI.
    next();
}

function checkPasswordSet(req: Request, res: Response, next: NextFunction) {
    if (!isElectron && !passwordService.isPasswordSet()) {
        res.redirect("set-password");
    } else {
        next();
    }
}

function checkPasswordNotSet(req: Request, res: Response, next: NextFunction) {
    if (!isElectron && passwordService.isPasswordSet()) {
        res.redirect("login");
    } else {
        next();
    }
}

function checkAppNotInitialized(req: Request, res: Response, next: NextFunction) {
    if (sqlInit.isDbInitialized()) {
        reject(req, res, "App already initialized.");
    } else {
        next();
    }
}

function checkEtapiToken(req: Request, res: Response, next: NextFunction) {
    if (etapiTokenService.isValidAuthHeader(req.headers.authorization)) {
        next();
    } else {
        reject(req, res, "Token not found");
    }
}

function reject(req: Request, res: Response, message: string) {
    getLog().info(`${req.method} ${req.path} rejected with 401 ${message}`);

    res.setHeader("Content-Type", "text/plain").status(401).send(message);
}

async function checkCredentials(req: Request, res: Response, next: NextFunction) {
    if (!sqlInit.isDbInitialized()) {
        res.setHeader("Content-Type", "text/plain").status(400).send("Database is not initialized yet.");
        return;
    }

    if (!passwordService.isPasswordSet()) {
        res.setHeader("Content-Type", "text/plain").status(400).send("Password has not been set yet. Please set a password and repeat the action");
        return;
    }

    const header = req.headers["trilium-cred"] || "";
    if (typeof header !== "string") {
        res.setHeader("Content-Type", "text/plain").status(400).send("Invalid data type for trilium-cred.");
        return;
    }

    const auth = Buffer.from(header, "base64").toString();
    const colonIndex = auth.indexOf(":");
    const password = colonIndex === -1 ? "" : auth.substr(colonIndex + 1);
    // username is ignored

    if (!(await passwordEncryptionService.verifyPassword(password))) {
        res.setHeader("Content-Type", "text/plain").status(401).send("Incorrect password");
        getLog().info(`WARNING: Wrong password from ${req.ip}, rejecting.`);
    } else {
        next();
    }
}

export default {
    checkAuth,
    checkApiAuth,
    checkAppInitialized,
    checkPasswordSet,
    checkPasswordNotSet,
    checkAppNotInitialized,
    checkApiAuthOrElectron,
    checkEtapiToken,
    checkCredentials
};