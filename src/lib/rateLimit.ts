import "server-only";
import crypto from "crypto";
import { headers } from "next/headers";
import { adminDb } from "@/lib/firebase/server";

export interface RateLimitConfig {
    action: string;
    limit: number;
    windowMs: number;
}

export interface RateLimitResult {
    allowed: boolean;
    remaining: number;
    resetAt: Date;
}

export const RATE_LIMITS = {
    submitPrayer: { action: "submit_prayer", limit: 10, windowMs: 15 * 60 * 1000 },
    editPrayer: { action: "edit_prayer", limit: 20, windowMs: 15 * 60 * 1000 },
    addFollowUp: { action: "add_follow_up", limit: 30, windowMs: 15 * 60 * 1000 },
    intercede: { action: "intercede", limit: 60, windowMs: 15 * 60 * 1000 },
    recoverSession: { action: "recover_session", limit: 5, windowMs: 15 * 60 * 1000 },
    adminAccess: { action: "admin_access", limit: 20, windowMs: 15 * 60 * 1000 },
    exportJournal: { action: "export_journal", limit: 10, windowMs: 15 * 60 * 1000 },
} as const satisfies Record<string, RateLimitConfig>;

/**
 * Hashes the identifier (UUID or IP) so raw client identifiers are never persisted in Firestore.
 */
export function hashIdentifier(identifier: string): string {
    return crypto.createHash("sha256").update(identifier).digest("hex").slice(0, 32);
}

/**
 * Best-effort client IP extraction from Vercel / reverse-proxy headers.
 */
export async function getClientIp(): Promise<string> {
    try {
        const hdrs = await headers();
        const forwarded = hdrs.get("x-forwarded-for");
        if (forwarded) {
            const first = forwarded.split(",")[0]?.trim();
            if (first) return first;
        }
        const realIp = hdrs.get("x-real-ip")?.trim();
        if (realIp) return realIp;
    } catch {
        // headers() may be unavailable outside a request context
    }
    return "unknown";
}

/**
 * Zero-infrastructure, serverless fixed-window rate limiter backed by Firestore transactions.
 */
export async function checkRateLimit(
    config: RateLimitConfig,
    identifier: string,
    nowMs: number = Date.now()
): Promise<RateLimitResult> {
    const windowStartMs = Math.floor(nowMs / config.windowMs) * config.windowMs;
    const resetAt = new Date(windowStartMs + config.windowMs);
    const idHash = hashIdentifier(identifier);
    const docId = `${config.action}_${idHash}_${windowStartMs}`;
    const docRef = adminDb.collection("rate_limits").doc(docId);

    try {
        return await adminDb.runTransaction(async (tx) => {
            const snap = await tx.get(docRef);
            const currentCount =
                snap.exists && typeof snap.data()?.count === "number"
                    ? (snap.data()?.count as number)
                    : 0;

            if (currentCount >= config.limit) {
                return {
                    allowed: false,
                    remaining: 0,
                    resetAt,
                };
            }

            const nextCount = currentCount + 1;
            tx.set(docRef, {
                action: config.action,
                count: nextCount,
                windowStart: new Date(windowStartMs),
                expiresAt: resetAt,
            });

            return {
                allowed: true,
                remaining: Math.max(0, config.limit - nextCount),
                resetAt,
            };
        });
    } catch (error) {
        console.error(`[RateLimit] Transaction failed for ${config.action}:`, error);
        return {
            allowed: false,
            remaining: 0,
            resetAt,
        };
    }
}
