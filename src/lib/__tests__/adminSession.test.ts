import crypto from "crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

interface StoredCookie {
    name: string;
    value: string;
    path?: string;
    httpOnly?: boolean;
    sameSite?: string;
    secure?: boolean;
    maxAge?: number;
}

const mockCookies = new Map<string, StoredCookie>();
const deletedCookies: Array<string | { name: string; path?: string }> = [];
let shouldThrowOnCookies = false;

const mockCookieStore = {
    get: (name: string) => {
        const entry = mockCookies.get(name);
        return entry ? { name: entry.name, value: entry.value } : undefined;
    },
    set: (input: string | StoredCookie, value?: string) => {
        if (typeof input === "string") {
            mockCookies.set(input, { name: input, value: value ?? "" });
        } else {
            mockCookies.set(input.name, input);
        }
    },
    delete: (input: string | { name: string; path?: string }) => {
        deletedCookies.push(input);
        const name = typeof input === "string" ? input : input.name;
        mockCookies.delete(name);
    },
};

vi.mock("next/headers", () => ({
    cookies: vi.fn(async () => {
        if (shouldThrowOnCookies) {
            throw new Error("Outside request scope");
        }
        return mockCookieStore;
    }),
}));

import {
    ADMIN_SESSION_COOKIE,
    clearAdminSession,
    createAdminSession,
    verifyAdminSession,
} from "@/lib/adminSession";

describe("adminSession", () => {
    const SECRET = "test-admin-secret-value";
    let originalAdminKey: string | undefined;

    beforeEach(() => {
        originalAdminKey = process.env.ADMIN_KEY;
        process.env.ADMIN_KEY = SECRET;
        mockCookies.clear();
        deletedCookies.length = 0;
        shouldThrowOnCookies = false;
    });

    afterEach(() => {
        if (originalAdminKey === undefined) {
            delete process.env.ADMIN_KEY;
        } else {
            process.env.ADMIN_KEY = originalAdminKey;
        }
    });

    it("creates an HMAC-signed cookie with expected attributes and verifies it", async () => {
        const now = 1_700_000_000_000;
        await createAdminSession(now);

        const stored = mockCookies.get(ADMIN_SESSION_COOKIE);
        expect(stored).toBeDefined();
        expect(stored?.path).toBe("/admin");
        expect(stored?.httpOnly).toBe(true);
        expect(stored?.sameSite).toBe("lax");
        expect(stored?.maxAge).toBe(12 * 60 * 60);

        const expectedExpiry = String(now + 12 * 60 * 60 * 1000);
        const expectedHex = crypto
            .createHmac("sha256", SECRET)
            .update(`aprp-admin-session:${expectedExpiry}`)
            .digest("hex");
        expect(stored?.value).toBe(`${expectedExpiry}.${expectedHex}`);

        expect(await verifyAdminSession(now + 1000)).toBe(true);
    });

    it("rejects missing, malformed, expired, and tampered cookies without throwing", async () => {
        const now = 1_700_000_000_000;

        // Missing cookie
        expect(await verifyAdminSession(now)).toBe(false);

        // Malformed values
        for (const bad of ["", "nodot", "abc.def", "123.456.789", `${now + 10_000}.short`, "notanumber." + "a".repeat(64)]) {
            mockCookies.set(ADMIN_SESSION_COOKIE, { name: ADMIN_SESSION_COOKIE, value: bad });
            expect(await verifyAdminSession(now)).toBe(false);
        }

        // Valid session that then expires
        await createAdminSession(now);
        const expiry = now + 12 * 60 * 60 * 1000;
        expect(await verifyAdminSession(expiry)).toBe(false);
        expect(await verifyAdminSession(expiry + 1)).toBe(false);

        // Tampered expiry with original signature
        const validValue = mockCookies.get(ADMIN_SESSION_COOKIE)!.value;
        const [, sig] = validValue.split(".");
        mockCookies.set(ADMIN_SESSION_COOKIE, {
            name: ADMIN_SESSION_COOKIE,
            value: `${expiry + 60_000}.${sig}`,
        });
        expect(await verifyAdminSession(now + 1000)).toBe(false);

        // Tampered signature (flip last hex char)
        const flippedLast = sig.endsWith("0") ? "1" : "0";
        mockCookies.set(ADMIN_SESSION_COOKIE, {
            name: ADMIN_SESSION_COOKIE,
            value: `${expiry}.${sig.slice(0, -1)}${flippedLast}`,
        });
        expect(await verifyAdminSession(now + 1000)).toBe(false);
    });

    it("rejects sessions when ADMIN_KEY is unset or rotated", async () => {
        const now = 1_700_000_000_000;
        await createAdminSession(now);
        expect(await verifyAdminSession(now + 1000)).toBe(true);

        // Unset ADMIN_KEY
        delete process.env.ADMIN_KEY;
        expect(await verifyAdminSession(now + 1000)).toBe(false);

        // Rotated ADMIN_KEY automatically invalidates existing sessions
        process.env.ADMIN_KEY = "rotated-new-secret";
        expect(await verifyAdminSession(now + 1000)).toBe(false);
    });

    it("clears the session cookie on the /admin path", async () => {
        const now = 1_700_000_000_000;
        await createAdminSession(now);
        expect(await verifyAdminSession(now + 1000)).toBe(true);

        await clearAdminSession();
        expect(deletedCookies).toContainEqual({ name: ADMIN_SESSION_COOKIE, path: "/admin" });
        expect(await verifyAdminSession(now + 1000)).toBe(false);
    });

    it("returns false instead of throwing if cookies() fails", async () => {
        shouldThrowOnCookies = true;
        expect(await verifyAdminSession()).toBe(false);
    });
});
