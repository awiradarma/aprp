import { describe, it, expect, beforeEach } from "vitest";
import { adminDb, resetMockDb } from "@/lib/firebase/server";
import { checkRateLimit, hashIdentifier } from "@/lib/rateLimit";

describe("Firestore-backed rate limiter", () => {
    beforeEach(() => {
        resetMockDb();
    });

    it("hashes raw identifiers so IPs/UUIDs are never stored in plaintext", async () => {
        const rawIp = "203.0.113.42";
        const hash = hashIdentifier(rawIp);
        expect(hash).not.toContain(rawIp);
        expect(hash).toHaveLength(32);

        await checkRateLimit({ action: "test_action", limit: 5, windowMs: 60_000 }, rawIp, 1_000_000);
        const docs = await adminDb.collection("rate_limits").get();
        expect(docs.size).toBe(1);
        expect(docs.docs[0].id).not.toContain(rawIp);
    });

    it("enforces fixed-window limit and resets cleanly in the next window", async () => {
        const cfg = { action: "recover_test", limit: 2, windowMs: 60_000 };
        const t0 = 60_000 * 100;

        const r1 = await checkRateLimit(cfg, "user-1", t0);
        const r2 = await checkRateLimit(cfg, "user-1", t0 + 1000);
        const r3 = await checkRateLimit(cfg, "user-1", t0 + 2000);

        expect(r1.allowed).toBe(true);
        expect(r1.remaining).toBe(1);
        expect(r2.allowed).toBe(true);
        expect(r2.remaining).toBe(0);
        expect(r3.allowed).toBe(false);
        expect(r3.remaining).toBe(0);

        // Next window resets quota
        const rNext = await checkRateLimit(cfg, "user-1", t0 + 60_000);
        expect(rNext.allowed).toBe(true);
        expect(rNext.remaining).toBe(1);
    });
});
