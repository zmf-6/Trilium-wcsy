import jwt from "jsonwebtoken";
import { getLog } from "@triliumnext/core";

const JWT_SECRET = process.env.SSO_JWT_SECRET || "";

// 🔑 DEV MODE: Set to true to skip JWT signature verification during development
// ⚠️ WARNING: This should ONLY be used in development! Disable in production!
const SKIP_JWT_VERIFICATION = !JWT_SECRET || process.env.SKIP_JWT_VERIFICATION === "true";

if (SKIP_JWT_VERIFICATION) {
    getLog().info(`[SSO-AUTH] ⚠️ DEV MODE: JWT signature verification is DISABLED!`);
    getLog().info(`[SSO-AUTH] ⚠️ This is insecure and should only be used for development/testing!`);
}

interface SsoUser {
    userId: string;
    username?: string;
}

class SsoAuthService {
    verifySsoJwt(token: string): SsoUser | null {
        try {
            let decoded: any;

            // 🔑 DEV MODE: Skip verification and just decode the payload
            if (SKIP_JWT_VERIFICATION) {
                try {
                    decoded = jwt.decode(token);  // decode without verification
                    getLog().info(`[SSO-AUTH] 🛠️ DEV MODE: Decoded JWT without signature verification`);
                } catch (decodeError: any) {
                    getLog().error(`[SSO-AUTH] ❌ Failed to decode JWT: ${decodeError.message}`);
                    return null;
                }
            } else {
                // PRODUCTION MODE: Verify JWT signature
                decoded = jwt.verify(token, JWT_SECRET);
                getLog().info(`[SSO-AUTH] 🔒 PRODUCTION MODE: JWT signature verified successfully`);
            }

            if (!decoded) {
                getLog().info(`[SSO-AUTH] JWT decoded but payload is empty`);
                return null;
            }

            // 🔑 Support multiple JWT formats for flexibility:

            // Format 1: Standard format with userId field directly
            if (decoded.userId) {
                getLog().info(`[SSO-AUTH] ✅ Found standard userId field: ${decoded.userId}`);
                return {
                    userId: String(decoded.userId),
                    username: decoded.username ? String(decoded.username) : undefined
                };
            }

            // Format 2: Vite system format - user field contains JSON string with user info
            if (decoded.user && typeof decoded.user === 'string') {
                try {
                    getLog().info(`[SSO-AUTH] Found 'user' field (JSON string), parsing...`);
                    const userInfo = JSON.parse(decoded.user);

                    // Extract userId from multiple possible fields
                    const userId = userInfo.id || userInfo.custId || userInfo.userId || userInfo.operatorId;
                    const username = userInfo.custName || userInfo.username || userInfo.name || userInfo.operatorName;

                    if (userId) {
                        getLog().info(`[SSO-AUTH] ✅ Parsed user info - userId: ${userId}, username: ${username}`);
                        return {
                            userId: String(userId),
                            username: username ? String(username) : undefined
                        };
                    } else {
                        getLog().info(`[SSO-AUTH] ⚠️ Parsed user object but no ID found. Keys: ${Object.keys(userInfo).join(', ')}`);
                    }
                } catch (parseError: any) {
                    getLog().error(`[SSO-AUTH] ❌ Failed to parse user JSON: ${parseError.message}`);
                }
            }

            // Format 3: user field is already an object (not a string)
            if (decoded.user && typeof decoded.user === 'object') {
                getLog().info(`[SSO-AUTH] Found 'user' field as object`);
                const userInfo = decoded.user;
                const userId = userInfo.id || userInfo.custId || userInfo.userId;
                const username = userInfo.custName || userInfo.username;

                if (userId) {
                    getLog().info(`[SSO-AUTH] ✅ Extracted from user object - userId: ${userId}, username: ${username}`);
                    return {
                        userId: String(userId),
                        username: username ? String(username) : undefined
                    };
                }
            }

            // No recognized format found
            getLog().info(`[SSO-AUTH] ⚠️ JWT token valid but no userId found in any supported format`);
            getLog().info(`[SSO-AUTH] Available fields in token: ${Object.keys(decoded).join(', ')}`);

            return null;
        } catch (e: any) {
            getLog().info(`[SSO-AUTH] JWT verification failed: ${e.message}`);
            return null;
        }
    }
}

export default new SsoAuthService();