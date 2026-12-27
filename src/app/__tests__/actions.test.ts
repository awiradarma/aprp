import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { adminDb, resetMockDb } from "@/lib/firebase/server";

// Mutable mock state for Next.js request context
const mockCookieMap = new Map<string, string>();
const mockHeaderMap = new Map<string, string>();

const mockCookieStore = {
    get: (name: string) => {
        const val = mockCookieMap.get(name);
        return val !== undefined ? { name, value: val } : undefined;
    },
    set: (input: string | { name: string; value: string }, value?: string) => {
        if (typeof input === "string") {
            mockCookieMap.set(input, value ?? "");
        } else {
            mockCookieMap.set(input.name, input.value);
        }
    },
    delete: (input: string | { name: string; path?: string }) => {
        const name = typeof input === "string" ? input : input.name;
        mockCookieMap.delete(name);
    },
};

class RedirectSignal extends Error {
    url: string;
    constructor(url: string) {
        super(`NEXT_REDIRECT:${url}`);
        this.url = url;
    }
}

vi.mock("next/headers", () => ({
    cookies: vi.fn(async () => mockCookieStore),
    headers: vi.fn(async () => ({
        get: (name: string) => mockHeaderMap.get(name.toLowerCase()) ?? null,
    })),
}));

vi.mock("next/navigation", () => ({
    redirect: vi.fn((url: string) => {
        throw new RedirectSignal(url);
    }),
    notFound: vi.fn(() => {
        throw new Error("NEXT_NOT_FOUND");
    }),
}));

vi.mock("next/cache", () => ({
    revalidatePath: vi.fn(),
}));

import { submitPrayerAction, addFollowUpAction } from "@/app/actions/prayer";
import { editPrayerAction, markAnsweredAction } from "@/app/actions/owner";
import { intercedeAction } from "@/app/actions/intercede";
import { fetchIntercessionLocations } from "@/app/actions/intercessions";
import { getOrCreateRecoveryCode, recoverSessionAction } from "@/app/actions/recovery";
import {
    approvePrayerAction,
    cleanupAbandonedSessionsAction,
    deletePrayerAction,
    dismissPrayerAction,
    loginAdminAction,
    logoutAdminAction,
} from "@/app/actions/admin";
import {
    ADMIN_SESSION_COOKIE,
    createAdminSession,
    verifyAdminSession,
} from "@/lib/adminSession";
import { fetchDiscoverPrayers } from "@/app/actions/discover";
import { fetchMapPrayers } from "@/app/actions/map";
import { trackVisitAction } from "@/app/actions/auth";
import { GET as exportGet } from "@/app/api/export/route";
import { generateMetadata as generatePrayerMetadata } from "@/app/p/[id]/page";
import { setLanguageAction } from "@/app/actions/language";
import { savePushTokenAction } from "@/app/actions/notifications";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

const OWNER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function setSession(uuid: string | null, ip = "198.51.100.10") {
    mockCookieMap.clear();
    mockHeaderMap.clear();
    if (uuid) mockCookieMap.set("stub_user_id", uuid);
    mockHeaderMap.set("x-forwarded-for", ip);
}

describe("Server Actions, API Routes & Privacy Guards", () => {
    beforeEach(() => {
        resetMockDb();
        vi.restoreAllMocks();
        setSession(OWNER_ID);
    });

    describe("submitPrayerAction & addFollowUpAction", () => {
        it("creates a clean public prayer and redirects to /p/[id]", async () => {
            const fd = new FormData();
            fd.set("prayerText", "Please pray for peace and wisdom for my family this week.");
            fd.set("visibility", "public");
            fd.set("tags", "#Family, Wisdom, family");

            let redirectedTo = "";
            try {
                await submitPrayerAction({}, fd);
            } catch (e) {
                expect(e).toBeInstanceOf(RedirectSignal);
                redirectedTo = (e as RedirectSignal).url;
            }

            expect(redirectedTo).toMatch(/^\/p\/.{16}$/);
            const prayerId = redirectedTo.replace("/p/", "");
            const doc = await adminDb.collection("prayers").doc(prayerId).get();
            expect(doc.exists).toBe(true);
            expect(doc.data()?.visibility).toBe("public");
            expect(doc.data()?.tags).toEqual(["Family", "Wisdom"]);
            expect((doc.data()?.moderation as { status: string }).status).toBe("clean");
        });

        it("blocks commercial spam with REJECT without saving to DB", async () => {
            const fd = new FormData();
            fd.set("prayerText", "Buy now! Limited offer on casino betting profits!");

            const result = await submitPrayerAction({}, fd);
            expect(result.error).toBe("commercialContent");
            const all = await adminDb.collection("prayers").get();
            expect(all.size).toBe(0);
        });

        it("shadow-bans flagged prayers to private while preserving requestedVisibility", async () => {
            const fd = new FormData();
            fd.set("prayerText", "Please visit https://example.com for more details about my prayer.");
            fd.set("visibility", "unlisted");

            let redirectedTo = "";
            try {
                await submitPrayerAction({}, fd);
            } catch (e) {
                redirectedTo = (e as RedirectSignal).url;
            }

            const prayerId = redirectedTo.replace("/p/", "");
            const data = (await adminDb.collection("prayers").doc(prayerId).get()).data();
            expect(data?.visibility).toBe("private");
            expect((data?.moderation as { status: string; requestedVisibility: string }).status).toBe("flagged");
            expect(
                (data?.moderation as { status: string; requestedVisibility: string }).requestedVisibility
            ).toBe("unlisted");
        });

        it("enforces rate limits on prayer submission", async () => {
            for (let i = 0; i < 10; i++) {
                const fd = new FormData();
                fd.set("prayerText", `Lord please bless our community request number ${i}.`);
                try {
                    await submitPrayerAction({}, fd);
                } catch (e) {
                    expect(e).toBeInstanceOf(RedirectSignal);
                }
            }

            const fd = new FormData();
            fd.set("prayerText", "Eleventh request within the same rate-limit window.");
            const limited = await submitPrayerAction({}, fd);
            expect(limited.error).toBe("rateLimited");
        });

        it("allows owner to add validated follow-up notes and blocks non-owners", async () => {
            await adminDb.collection("prayers").doc("p1").set({
                text: "Prayer for healing.",
                requesterId: OWNER_ID,
                visibility: "public",
                followUps: [],
                createdAt: new Date(),
                prayedCount: 0,
            });

            const fd = new FormData();
            fd.set("prayerId", "p1");
            fd.set("note", "<b>Update:</b> Feeling much better today!");
            const res = await addFollowUpAction({}, fd);
            expect(res.success).toBe(true);

            const doc = (await adminDb.collection("prayers").doc("p1").get()).data();
            expect((doc?.followUps as Array<{ text: string }>)[0].text).toBe(
                "Update: Feeling much better today!"
            );

            // Non-owner blocked
            setSession(OTHER_ID);
            const unauth = await addFollowUpAction({}, fd);
            expect(unauth.error).toBe("unauthorized");
        });
    });

    describe("owner actions (edit & markAnswered)", () => {
        beforeEach(async () => {
            await adminDb.collection("prayers").doc("own1").set({
                text: "Please pray for my upcoming exam.",
                requesterId: OWNER_ID,
                visibility: "public",
                isAnswered: false,
                createdAt: new Date(),
                prayedCount: 0,
                moderation: { status: "clean", requestedVisibility: "public", reviewed: false },
            });
        });

        it("re-runs moderation on edit so spam cannot bypass initial checks", async () => {
            const spamFd = new FormData();
            spamFd.set("prayerId", "own1");
            spamFd.set("text", "Buy now! Huge casino discount and crypto profit!");
            await expect(editPrayerAction(spamFd)).rejects.toThrow("commercialContent");

            // Editing to a flagged link shadow-bans it to private while keeping requestedVisibility
            const flagFd = new FormData();
            flagFd.set("prayerId", "own1");
            flagFd.set("text", "Pray for my site https://suspicious.example.com please.");
            await editPrayerAction(flagFd);

            const updated = (await adminDb.collection("prayers").doc("own1").get()).data();
            expect(updated?.visibility).toBe("private");
            expect((updated?.moderation as { status: string }).status).toBe("flagged");
            expect((updated?.moderation as { requestedVisibility: string }).requestedVisibility).toBe("public");
        });

        it("marks prayer answered for owner and blocks non-owner", async () => {
            const fd = new FormData();
            fd.set("prayerId", "own1");

            setSession(OTHER_ID);
            await expect(markAnsweredAction(fd)).rejects.toThrow("Forbidden");

            setSession(OWNER_ID);
            await markAnsweredAction(fd);
            const data = (await adminDb.collection("prayers").doc("own1").get()).data();
            expect(data?.isAnswered).toBe(true);
            expect(data?.answeredAt).toBeInstanceOf(Date);
        });
    });

    describe("intercedeAction & fetchIntercessionLocations", () => {
        beforeEach(async () => {
            await adminDb.collection("prayers").doc("pub1").set({
                text: "Pray for safe travels.",
                requesterId: OWNER_ID,
                visibility: "public",
                prayedCount: 0,
                createdAt: new Date(),
            });
            await adminDb.collection("prayers").doc("priv1").set({
                text: "Secret personal prayer.",
                requesterId: OWNER_ID,
                visibility: "private",
                prayedCount: 0,
                createdAt: new Date(),
            });
        });

        it("increments counter idempotently and blocks owner self-intercession & private prayers", async () => {
            const fd = new FormData();
            fd.set("prayerId", "pub1");

            // Owner cannot self-intercede
            setSession(OWNER_ID);
            await intercedeAction(fd);
            expect((await adminDb.collection("prayers").doc("pub1").get()).data()?.prayedCount).toBe(0);

            // Other user intercedes twice -> counted once
            setSession(OTHER_ID);
            await intercedeAction(fd);
            await intercedeAction(fd);
            expect((await adminDb.collection("prayers").doc("pub1").get()).data()?.prayedCount).toBe(1);

            // Non-owner cannot intercede on private prayer
            const privFd = new FormData();
            privFd.set("prayerId", "priv1");
            await intercedeAction(privFd);
            expect((await adminDb.collection("prayers").doc("priv1").get()).data()?.prayedCount).toBe(0);
        });

        it("guards fetchIntercessionLocations for private prayers and preserves 0° coordinates", async () => {
            await adminDb.collection("user_intercessions").doc("u1_pub1").set({
                userId: "u1",
                prayerId: "pub1",
                jitteredCoords: { lat: 0, lon: 0 },
                locationString: "Gulf of Guinea",
                createdAt: new Date(),
            });
            await adminDb.collection("user_intercessions").doc("u1_priv1").set({
                userId: "u1",
                prayerId: "priv1",
                jitteredCoords: { lat: 40.7, lon: -74.0 },
                locationString: "New York",
                createdAt: new Date(),
            });

            setSession(OTHER_ID);
            const publicLocs = await fetchIntercessionLocations("pub1");
            expect(publicLocs).toEqual([{ lat: 0, lon: 0, locationString: "Gulf of Guinea" }]);

            // Non-owner gets empty list for private prayer
            expect(await fetchIntercessionLocations("priv1")).toEqual([]);

            // Owner can still see intercession locations for their own private prayer
            setSession(OWNER_ID);
            expect(await fetchIntercessionLocations("priv1")).toHaveLength(1);
        });
    });

    describe("recovery actions", () => {
        it("creates, preserves, and recovers a session with rate limiting", async () => {
            setSession(OWNER_ID);
            const code = await getOrCreateRecoveryCode();
            expect(code).toMatch(/^[0-9A-Za-z]{12}$/);
            expect(await getOrCreateRecoveryCode()).toBe(code);

            // Switch to new device
            setSession(OTHER_ID, "198.51.100.77");
            const badFd = new FormData();
            badFd.set("recoveryCode", "bad");
            expect(await recoverSessionAction({}, badFd)).toEqual({ error: "invalidRecoveryCode" });

            const goodFd = new FormData();
            goodFd.set("recoveryCode", code!);
            await expect(recoverSessionAction({}, goodFd)).rejects.toThrow("NEXT_REDIRECT:/dashboard");
            expect(mockCookieMap.get("stub_user_id")).toBe(OWNER_ID);

            // Exhaust remaining attempts from same IP (limit is 5 total; 2 used so far)
            for (let i = 0; i < 3; i++) {
                const missFd = new FormData();
                missFd.set("recoveryCode", "ZZZZZZZZZZZZ");
                expect(await recoverSessionAction({}, missFd)).toEqual({ error: "recoveryNotFound" });
            }
            const sixthFd = new FormData();
            sixthFd.set("recoveryCode", code!);
            expect(await recoverSessionAction({}, sixthFd)).toEqual({ error: "rateLimited" });
        });
    });

    describe("admin actions", () => {
        const ADMIN_KEY = "super-secret-admin-key-123";
        let originalAdminKey: string | undefined;

        beforeEach(async () => {
            originalAdminKey = process.env.ADMIN_KEY;
            process.env.ADMIN_KEY = ADMIN_KEY;
            await adminDb.collection("prayers").doc("flag1").set({
                text: "Flagged unlisted prayer.",
                requesterId: OWNER_ID,
                visibility: "private",
                createdAt: new Date(),
                moderation: {
                    status: "flagged",
                    flaggedReason: "suspiciousLinks",
                    requestedVisibility: "unlisted",
                    reviewed: false,
                },
            });
        });

        afterEach(() => {
            if (originalAdminKey === undefined) {
                delete process.env.ADMIN_KEY;
            } else {
                process.env.ADMIN_KEY = originalAdminKey;
            }
        });

        it("login with correct key creates a valid session, while wrong key and unset ADMIN_KEY fail", async () => {
            // Wrong key
            const badFd = new FormData();
            badFd.set("key", "wrong-key");
            const badResult = await loginAdminAction({}, badFd);
            expect(badResult.error).toBeTruthy();
            expect(badResult.error).not.toContain("wrong-key");
            expect(mockCookieMap.has(ADMIN_SESSION_COOKIE)).toBe(false);
            expect(await verifyAdminSession()).toBe(false);

            // Unset ADMIN_KEY behaves as generic failure (does not crash)
            delete process.env.ADMIN_KEY;
            const unsetFd = new FormData();
            unsetFd.set("key", ADMIN_KEY);
            const unsetResult = await loginAdminAction({}, unsetFd);
            expect(unsetResult.error).toBeTruthy();
            expect(unsetResult.error).not.toContain(ADMIN_KEY);
            expect(mockCookieMap.has(ADMIN_SESSION_COOKIE)).toBe(false);
            expect(await verifyAdminSession()).toBe(false);

            // Restore ADMIN_KEY and login with valid key
            process.env.ADMIN_KEY = ADMIN_KEY;
            const goodFd = new FormData();
            goodFd.set("key", ADMIN_KEY);
            await expect(loginAdminAction({}, goodFd)).rejects.toThrow("NEXT_REDIRECT:/admin");
            expect(mockCookieMap.has(ADMIN_SESSION_COOKIE)).toBe(true);
            expect(await verifyAdminSession()).toBe(true);

            // Logout clears cookie and redirects to /admin
            await expect(logoutAdminAction()).rejects.toThrow("NEXT_REDIRECT:/admin");
            expect(mockCookieMap.has(ADMIN_SESSION_COOKIE)).toBe(false);
            expect(await verifyAdminSession()).toBe(false);
        });

        it("rejects moderation actions without a valid session or with expired/tampered cookies", async () => {
            // No session cookie
            await expect(approvePrayerAction("flag1")).rejects.toThrow("Unauthorized");
            await expect(dismissPrayerAction("flag1")).rejects.toThrow("Unauthorized");
            await expect(deletePrayerAction("flag1")).rejects.toThrow("Unauthorized");
            await expect(cleanupAbandonedSessionsAction()).rejects.toThrow("Unauthorized");

            // Expired cookie
            await createAdminSession(Date.now() - 13 * 60 * 60 * 1000);
            expect(await verifyAdminSession()).toBe(false);
            await expect(approvePrayerAction("flag1")).rejects.toThrow("Unauthorized");

            // Tampered cookie
            await createAdminSession();
            const raw = mockCookieMap.get(ADMIN_SESSION_COOKIE)!;
            const [expiry, sig] = raw.split(".");
            mockCookieMap.set(ADMIN_SESSION_COOKIE, `${expiry}.${sig.slice(0, -1)}${sig.endsWith("a") ? "b" : "a"}`);
            expect(await verifyAdminSession()).toBe(false);
            await expect(deletePrayerAction("flag1")).rejects.toThrow("Unauthorized");
        });

        it("rate-limits login attempts but not session-authenticated moderation actions", async () => {
            await createAdminSession();
            // Session-authenticated actions should not touch adminAccess rate limit
            await approvePrayerAction("flag1");
            const rateLimitDocsBeforeLogin = await adminDb.collection("rate_limits").get();
            expect(rateLimitDocsBeforeLogin.empty).toBe(true);

            // 20 failed login attempts consume adminAccess rate limit; 21st is blocked
            for (let i = 0; i < 20; i++) {
                const fd = new FormData();
                fd.set("key", "wrong-key");
                expect(await loginAdminAction({}, fd)).toEqual({ error: "Invalid credentials." });
            }
            const blockedFd = new FormData();
            blockedFd.set("key", ADMIN_KEY);
            const blockedRes = await loginAdminAction({}, blockedFd);
            expect(blockedRes.error).toContain("Too many");
        });

        it("approve restores requestedVisibility without leaking unlisted to public", async () => {
            await createAdminSession();
            await approvePrayerAction("flag1");
            const data = (await adminDb.collection("prayers").doc("flag1").get()).data();
            expect(data?.visibility).toBe("unlisted");
            expect((data?.moderation as { status: string; reviewed: boolean }).status).toBe("clean");
            expect((data?.moderation as { status: string; reviewed: boolean }).reviewed).toBe(true);
        });

        it("dismiss moves moderation.status to dismissed so it leaves the flagged queue", async () => {
            await createAdminSession();
            await dismissPrayerAction("flag1");
            const data = (await adminDb.collection("prayers").doc("flag1").get()).data();
            expect((data?.moderation as { status: string }).status).toBe("dismissed");
            expect(data?.visibility).toBe("private");

            const remainingFlagged = await adminDb
                .collection("prayers")
                .where("moderation.status", "==", "flagged")
                .get();
            expect(remainingFlagged.empty).toBe(true);
        });

        it("delete removes prayer and cleanup removes only inactive empty sessions", async () => {
            await createAdminSession();
            await deletePrayerAction("flag1");
            expect((await adminDb.collection("prayers").doc("flag1").get()).exists).toBe(false);

            const oldDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
            await adminDb.collection("users").doc("stale-empty").set({ lastSeenAt: oldDate });
            await adminDb.collection("users").doc("stale-with-prayer").set({ lastSeenAt: oldDate });
            await adminDb.collection("users").doc("recent-empty").set({ lastSeenAt: new Date() });
            await adminDb.collection("prayers").doc("keep1").set({
                requesterId: "stale-with-prayer",
                text: "Keep me",
                visibility: "public",
                createdAt: oldDate,
            });

            const res = await cleanupAbandonedSessionsAction();
            expect(res.deletedCount).toBe(1);
            expect((await adminDb.collection("users").doc("stale-empty").get()).exists).toBe(false);
            expect((await adminDb.collection("users").doc("stale-with-prayer").get()).exists).toBe(true);
            expect((await adminDb.collection("users").doc("recent-empty").get()).exists).toBe(true);
        });
    });

    describe("discover, map, export, traffic tracking & metadata privacy guard", () => {
        it("fetches only public+clean prayers in descending order with cursor pagination", async () => {
            const t1 = new Date("2026-01-01T00:00:00Z");
            const t2 = new Date("2026-01-02T00:00:00Z");
            const t3 = new Date("2026-01-03T00:00:00Z");

            await adminDb.collection("prayers").doc("d1").set({
                text: "First public prayer",
                visibility: "public",
                moderation: { status: "clean" },
                createdAt: t1,
                prayedCount: 1,
                geohash: "dp3wj2",
                jitteredCoords: { lat: 41.8, lon: -87.6 },
            });
            await adminDb.collection("prayers").doc("d2").set({
                text: "Second public prayer",
                visibility: "public",
                moderation: { status: "clean" },
                createdAt: t2,
                prayedCount: 2,
            });
            await adminDb.collection("prayers").doc("d3").set({
                text: "Flagged should be hidden",
                visibility: "public",
                moderation: { status: "flagged" },
                createdAt: t3,
                prayedCount: 0,
            });
            await adminDb.collection("prayers").doc("d4").set({
                text: "Private should be hidden",
                visibility: "private",
                moderation: { status: "clean" },
                createdAt: t3,
                prayedCount: 0,
            });

            const page1 = await fetchDiscoverPrayers(undefined, 1);
            expect(page1.prayers.map((p) => p.id)).toEqual(["d2"]);
            expect(page1.nextCursor).toBe(t2.toISOString());

            const page2 = await fetchDiscoverPrayers(page1.nextCursor!, 1);
            expect(page2.prayers.map((p) => p.id)).toEqual(["d1"]);
            expect(page2.nextCursor).toBeNull();

            const mapMarkers = await fetchMapPrayers();
            expect(mapMarkers).toHaveLength(1);
            expect(mapMarkers[0].id).toBe("d1");
        });

        it("generateMetadata exposes snippet ONLY for public+clean prayers", async () => {
            await adminDb.collection("prayers").doc("m-pub").set({
                text: "Public prayer for peace",
                visibility: "public",
                moderation: { status: "clean" },
            });
            await adminDb.collection("prayers").doc("m-flagged").set({
                text: "Sensitive flagged text",
                visibility: "public",
                moderation: { status: "flagged" },
            });
            await adminDb.collection("prayers").doc("m-unlisted").set({
                text: "Sensitive unlisted text",
                visibility: "unlisted",
                moderation: { status: "clean" },
            });
            await adminDb.collection("prayers").doc("m-priv").set({
                text: "Secret private text",
                visibility: "private",
                moderation: { status: "clean" },
            });

            const pubMeta = await generatePrayerMetadata({ params: Promise.resolve({ id: "m-pub" }) });
            expect(pubMeta.title).toContain("Public prayer for peace");

            for (const id of ["m-flagged", "m-unlisted", "m-priv", "does-not-exist"]) {
                const meta = await generatePrayerMetadata({ params: Promise.resolve({ id }) });
                expect(meta.title).toBe("PrayNow | Protected Prayer");
            }
        });

        it("GET /api/export returns JSON with no-store header and blocks unauthenticated requests", async () => {
            setSession(null);
            const unauthRes = await exportGet();
            expect(unauthRes.status).toBe(401);

            setSession(OWNER_ID);
            await adminDb.collection("prayers").doc("exp1").set({
                requesterId: OWNER_ID,
                text: "My personal prayer",
                createdAt: new Date("2026-03-01T00:00:00Z"),
                followUps: [],
            });

            const res = await exportGet();
            expect(res.status).toBe(200);
            expect(res.headers.get("Cache-Control")).toBe("no-store, private");
            const body = await res.json();
            expect(body.userId).toBe(OWNER_ID);
            expect(body.prayers).toHaveLength(1);
        });

        it("trackVisitAction throttles repeat Firestore writes via last_seen_ping cookie", async () => {
            setSession(OWNER_ID);
            await trackVisitAction();
            const firstDoc = (await adminDb.collection("users").doc(OWNER_ID).get()).data();
            expect(firstDoc?.lastSeenAt).toBeInstanceOf(Date);
            expect(mockCookieMap.get("last_seen_ping")).toBe("1");

            // Second call while ping cookie is present should be a no-op
            await adminDb.collection("users").doc(OWNER_ID).set({ sentinel: true }, { merge: true });
            const before = (await adminDb.collection("users").doc(OWNER_ID).get()).data()?.lastSeenAt;
            await trackVisitAction();
            const after = (await adminDb.collection("users").doc(OWNER_ID).get()).data()?.lastSeenAt;
            expect(after).toEqual(before);
        });

        it("setLanguageAction persists valid languages and ignores invalid ones", async () => {
            const validFd = new FormData();
            validFd.set("lang", "es");
            await setLanguageAction(validFd);
            expect(mockCookieMap.get("lang")).toBe("es");

            const invalidFd = new FormData();
            invalidFd.set("lang", "de");
            await setLanguageAction(invalidFd);
            expect(mockCookieMap.get("lang")).toBe("es");
        });

        it("savePushTokenAction validates token and stores it for the current session", async () => {
            setSession(OWNER_ID);
            expect(await savePushTokenAction("")).toEqual({ success: false, error: "Invalid token" });
            expect(await savePushTokenAction("fcm-token-abc")).toEqual({ success: true });
            expect((await adminDb.collection("users").doc(OWNER_ID).get()).data()?.fcmToken).toBe(
                "fcm-token-abc"
            );

            setSession(null);
            expect(await savePushTokenAction("fcm-token-abc")).toEqual({
                success: false,
                error: "No session found",
            });
        });

        it("robots.ts disallows private/admin routes and sitemap lists public routes", () => {
            const robotsConfig = robots();
            const rules = Array.isArray(robotsConfig.rules) ? robotsConfig.rules[0] : robotsConfig.rules;
            expect(rules.disallow).toEqual(
                expect.arrayContaining(["/admin/", "/dashboard/", "/recover", "/api/"])
            );
            const entries = sitemap();
            expect(entries.length).toBeGreaterThanOrEqual(2);
        });
    });
});
