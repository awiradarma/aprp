import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe("session middleware", () => {
    it("mints a new HttpOnly stub_user_id cookie and forwards x-stub-user-id header on first visit", () => {
        const req = new NextRequest("https://praynow.live/dashboard");
        const res = middleware(req);

        const setCookie = res.cookies.get("stub_user_id");
        expect(setCookie).toBeDefined();
        expect(setCookie!.value).toMatch(UUID_REGEX);
        expect(setCookie!.httpOnly).toBe(true);
        expect(setCookie!.sameSite).toBe("lax");

        // Next.js forwards overridden request headers as x-middleware-request-*
        const forwardedHeader = res.headers.get("x-middleware-request-x-stub-user-id");
        expect(forwardedHeader).toBe(setCookie!.value);
    });

    it("preserves a valid existing stub_user_id cookie without re-setting it", () => {
        const existingUuid = "11111111-2222-4333-8444-555555555555";
        const req = new NextRequest("https://praynow.live/dashboard", {
            headers: { cookie: `stub_user_id=${existingUuid}` },
        });
        const res = middleware(req);

        expect(res.cookies.get("stub_user_id")).toBeUndefined();
        expect(res.headers.get("x-middleware-request-x-stub-user-id")).toBe(existingUuid);
    });

    it("strips spoofed client x-stub-user-id headers and replaces malformed cookies", () => {
        const req = new NextRequest("https://praynow.live/dashboard", {
            headers: {
                "x-stub-user-id": "victim-user-id",
                cookie: "stub_user_id=not-a-valid-uuid",
            },
        });
        const res = middleware(req);

        const forwarded = res.headers.get("x-middleware-request-x-stub-user-id");
        expect(forwarded).not.toBe("victim-user-id");
        expect(forwarded).not.toBe("not-a-valid-uuid");
        expect(forwarded).toMatch(UUID_REGEX);
    });
});
