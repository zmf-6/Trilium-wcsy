import jwt from "jsonwebtoken";
import { getLog } from "@triliumnext/core";

const JWT_SECRET = process.env.SSO_JWT_SECRET || "your-secret-key-change-in-production";

interface SsoUser {
    userId: string;
    username?: string;
}

class SsoAuthService {
    verifySsoJwt(token: string): SsoUser | null {
        try {
            const decoded = jwt.verify(token, JWT_SECRET) as any;
            if (decoded && decoded.userId) {
                return {
                    userId: String(decoded.userId),
                    username: decoded.username ? String(decoded.username) : undefined
                };
            }
            return null;
        } catch (e: any) {
            getLog().info(`JWT verification failed: ${e.message}`);
            return null;
        }
    }
}

export default new SsoAuthService();