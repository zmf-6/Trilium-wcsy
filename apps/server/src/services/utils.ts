import { binary_utils,getCrypto, utils as coreUtils } from "@triliumnext/core";
import crypto from "crypto";
import { release as osRelease } from "os";
import path from "path";
import type { Request } from "express";

const osVersion = osRelease().split('.').map(Number);

export const isMac = process.platform === "darwin";

export const isWindows = process.platform === "win32";

export const isWindows11 = isWindows && osVersion[0] === 10 && osVersion[2] >= 22000;

export const isElectron = !!process.versions["electron"];

/** @deprecated Use `isDev()` from `@triliumnext/core` instead. */
export const isDev = !!(process.env.TRILIUM_ENV && process.env.TRILIUM_ENV === "dev");

/** @deprecated */
export function newEntityId() {
    return coreUtils.newEntityId();
}

/** @deprecated */
export function randomString(length: number): string {
    return coreUtils.randomString(length);
}

/** @deprecated */
export function hashedBlobId(content: string | Buffer) {
    return coreUtils.hashedBlobId(content);
}

export function toBase64(plainText: string | Buffer) {
    const buffer = (Buffer.isBuffer(plainText) ? plainText : Buffer.from(plainText));
    return buffer.toString("base64");
}

export function fromBase64(encodedText: string) {
    return Buffer.from(encodedText, "base64");
}

export function hmac(secret: string | Uint8Array, value: string | Uint8Array) {
    return getCrypto().hmac(secret, value);
}

/**
 * Constant-time string comparison to prevent timing attacks.
 * Uses crypto.timingSafeEqual to ensure comparison time is independent
 * of how many characters match.
 *
 * @param a First string to compare
 * @param b Second string to compare
 * @returns true if strings are equal, false otherwise
 * @note Returns false for null/undefined/non-string inputs. Empty strings are considered equal.
 */
export function constantTimeCompare(a: string | null | undefined, b: string | null | undefined): boolean {
    // Handle null/undefined/non-string cases safely
    if (typeof a !== "string" || typeof b !== "string") {
        return false;
    }

    const bufA = Buffer.from(a, "utf-8");
    const bufB = Buffer.from(b, "utf-8");

    // If lengths differ, we still do a constant-time comparison
    // to avoid leaking length information through timing
    if (bufA.length !== bufB.length) {
        // Compare bufA against itself to maintain constant time behavior
        crypto.timingSafeEqual(bufA, bufA);
        return false;
    }

    return crypto.timingSafeEqual(bufA, bufB);
}

/** @deprecated */
export function getContentDisposition(filename: string) {
    return coreUtils.getContentDisposition(filename);
}

/** @deprecated */
export function isStringNote(type: string | undefined, mime: string) {
    return coreUtils.isStringNote(type, mime);
}

/** @deprecated */
export function quoteRegex(url: string) {
    return coreUtils.quoteRegex(url);
}

/** @deprecated */
export function replaceAll(string: string, replaceWhat: string, replaceWith: string) {
    return coreUtils.replaceAll(string, replaceWhat, replaceWith);
}

/** @deprecated */
export function formatDownloadTitle(fileName: string, type: string | null, mime: string) {
    return coreUtils.formatDownloadTitle(fileName, type, mime);
}

/** @deprecated */
export function removeDiacritic(str: string) {
    return coreUtils.removeDiacritic(str);
}

/** @deprecated */
export function normalize(str: string) {
    return coreUtils.normalize(str);
}

/** @deprecated */
export function toMap<T extends Record<string, any>>(list: T[], key: keyof T) {
    return coreUtils.toMap(list, key);
}

/**
 * Returns the directory for resources. On Electron builds this corresponds to the `resources` subdirectory inside the distributable package.
 * On development builds, this simply refers to the src directory of the application.
 *
 * @returns the resource dir.
 */
export function getResourceDir() {
    if (process.env.TRILIUM_RESOURCE_DIR) {
        return process.env.TRILIUM_RESOURCE_DIR;
    }

    if (isElectron && !isDev) return __dirname;
    if (!isDev) {
        return path.dirname(process.argv[1]);
    }

    return path.join(__dirname, "..");
}

/**
 * Get the base path for iframe embedding (e.g., /trilium)
 * Used for SSO redirects to maintain correct URL structure in iframe scenarios.
 * 
 * @returns the base path (default: '/trilium')
 */
export function getBasePath() {
    const basePath = process.env.TRILIUM_BASE_PATH || '/trilium';
    
    // Ensure base path starts with / and doesn't end with /
    let normalizedPath = basePath.startsWith('/') ? basePath : `/${basePath}`;
    normalizedPath = normalizedPath.endsWith('/') ? normalizedPath.slice(0, -1) : normalizedPath;
    
    return normalizedPath;
}

/**
 * Get the appropriate redirect path based on request context
 * - In iframe mode: returns basePath (e.g., /trilium)
 * - In direct access mode: returns empty string (use relative paths)
 * 
 * @param req - Express request object
 * @returns the appropriate base path or empty string
 */
export function getRedirectBasePath(req?: Request) {
    if (!req) {
        // DEBUG: 无请求对象
        // console.log('[BASE-PATH] ⚠️ No request object, returning empty');
        return '';
    }
    
    const referer = req.headers.referer || '';
    const host = req.get('host') || '';
    
    // DEBUG: 输出请求信息（用于调试 iframe 检测问题）
    // console.log('[BASE-PATH] 📊 Request info:', {
    //     referer,
    //     host,
    //     originalUrl: req.originalUrl?.substring(0, 50),
    //     hasToken: !!req.query.token || req.originalUrl.includes('token=')
    // });
    
    const isIframe = referer.length > 0 && !referer.includes(host);
    
    // DEBUG: 显示检测结果
    // console.log(`[BASE-PATH] 🔍 isIframe=${isIframe} (referer.length=${referer.length}, includesHost=${referer.includes(host)})`);
    
    if (!isIframe) {
        // Additional check: if has token in URL, it's likely from iframe even without proper referer
        const hasToken = req.query.token || req.originalUrl.includes('token=');
        
        if (hasToken) {
            // DEBUG: 通过 token 检测到 iframe
            // console.log(`[BASE-PATH] ✅ Token detected in URL, treating as iframe mode`);
            return getBasePath();
        }
        
        // DEBUG: 直接访问模式
        // console.log(`[BASE-PATH] ❌ No token, treating as direct access`);
        return '';  // Direct access - use relative/absolute paths as-is
    }
    
    // DEBUG: 通过 referer 检测到 iframe
    // console.log(`[BASE-PATH] ✅ IFrame detected via referer check`);
    return getBasePath();  // IFrame mode - use configured base path
}

/** @deprecated */
export const escapeHtml = coreUtils.escapeHtml;
/** @deprecated */
export const escapeRegExp = coreUtils.escapeRegExp;
/** @deprecated */
export const unescapeHtml = coreUtils.unescapeHtml;
/** @deprecated */
export const randomSecureToken = coreUtils.randomSecureToken;
/** @deprecated */
export const safeExtractMessageAndStackFromError = coreUtils.safeExtractMessageAndStackFromError;
/** @deprecated */
export const isEmptyOrWhitespace = coreUtils.isEmptyOrWhitespace;
/** @deprecated */
export const normalizeUrl = coreUtils.normalizeUrl;
export const timeLimit = coreUtils.timeLimit;
export const sanitizeSqlIdentifier = coreUtils.sanitizeSqlIdentifier;
export const processStringOrBuffer = binary_utils.processStringOrBuffer;

export function waitForStreamToFinish(stream: any): Promise<void> {
    return new Promise((resolve, reject) => {
        stream.on("finish", () => resolve());
        stream.on("error", (err) => reject(err));
    });
}

export default {
    constantTimeCompare,
    escapeHtml,
    escapeRegExp,
    formatDownloadTitle,
    fromBase64,
    getContentDisposition,
    getResourceDir,
    hashedBlobId,
    hmac,
    isDev,
    isElectron,
    isEmptyOrWhitespace,
    isMac,
    isStringNote,
    isWindows,
    newEntityId,
    normalize,
    quoteRegex,
    randomSecureToken,
    randomString,
    removeDiacritic,
    replaceAll,
    safeExtractMessageAndStackFromError,
    toBase64,
    toMap,
    unescapeHtml,
    waitForStreamToFinish
};