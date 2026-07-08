import * as cls from "./context.js";

const USER_CONTEXT_KEY = "ssoUserId";

export function getCurrentUserId(): string | null {
    return cls.get(USER_CONTEXT_KEY) || null;
}

export function setCurrentUserId(userId: string | null): void {
    cls.set(USER_CONTEXT_KEY, userId);
}