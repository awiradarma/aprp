import "server-only";
import crypto from "crypto";
import { cookies } from "next/headers";

export const ADMIN_SESSION_COOKIE = "aprp_admin_session";
const ADMIN_SESSION_PATH = "/admin";
const ADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60; // 12 hours
const ADMIN_SESSION_MAX_AGE_MS = ADMIN_SESSION_MAX_AGE_SECONDS * 1000;
const HMAC_MESSAGE_PREFIX = "aprp-admin-session:";
const EXPIRY_PATTERN = /^\d+$/;
const HEX_SHA256_PATTERN = /^[0-9a-f]{64}$/;

export function constantTimeEquals(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) {
        // Perform a dummy comparison of equal length to avoid early-exit timing bias
        crypto.timingSafeEqual(bufA, bufA);
        return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
}

function signSessionExpiry(expiryUnixMs: string, secret: string): string {
    return crypto
        .createHmac("sha256", secret)
        .update(`${HMAC_MESSAGE_PREFIX}${expiryUnixMs}`)
        .digest("hex");
}

export async function createAdminSession(nowMs: number = Date.now()): Promise<void> {
    const secret = process.env.ADMIN_KEY;
    if (!secret) {
        throw new Error("Admin not configured");
    }

    const expiryUnixMs = String(nowMs + ADMIN_SESSION_MAX_AGE_MS);
    const signature = signSessionExpiry(expiryUnixMs, secret);
    const value = `${expiryUnixMs}.${signature}`;

    const cookieStore = await cookies();
    cookieStore.set({
        name: ADMIN_SESSION_COOKIE,
        value,
        path: ADMIN_SESSION_PATH,
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: ADMIN_SESSION_MAX_AGE_SECONDS,
    });
}

export async function verifyAdminSession(nowMs: number = Date.now()): Promise<boolean> {
    try {
        const secret = process.env.ADMIN_KEY;
        if (!secret) return false;

        const cookieStore = await cookies();
        const raw = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
        if (!raw) return false;

        const parts = raw.split(".");
        if (parts.length !== 2) return false;

        const [expiryStr, providedHex] = parts;
        if (!EXPIRY_PATTERN.test(expiryStr) || !HEX_SHA256_PATTERN.test(providedHex)) {
            return false;
        }

        const expiryMs = Number(expiryStr);
        if (!Number.isSafeInteger(expiryMs) || expiryMs <= nowMs) {
            return false;
        }

        const expectedHex = signSessionExpiry(expiryStr, secret);
        const providedBuf = Buffer.from(providedHex, "hex");
        const expectedBuf = Buffer.from(expectedHex, "hex");
        if (providedBuf.length !== expectedBuf.length) {
            return false;
        }

        return crypto.timingSafeEqual(providedBuf, expectedBuf);
    } catch {
        return false;
    }
}

export async function clearAdminSession(): Promise<void> {
    const cookieStore = await cookies();
    cookieStore.delete({
        name: ADMIN_SESSION_COOKIE,
        path: ADMIN_SESSION_PATH,
    });
}
