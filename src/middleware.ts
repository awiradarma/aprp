import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const STUB_USER_COOKIE = "stub_user_id";
const STUB_USER_HEADER = "x-stub-user-id";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function middleware(request: NextRequest) {
    // Always strip any client-supplied internal header to prevent session spoofing
    const requestHeaders = new Headers(request.headers);
    requestHeaders.delete(STUB_USER_HEADER);

    const existingCookie = request.cookies.get(STUB_USER_COOKIE)?.value;
    const isValidExisting = Boolean(existingCookie && UUID_PATTERN.test(existingCookie));
    const uuid = isValidExisting ? existingCookie! : crypto.randomUUID();

    // Forward the resolved UUID to downstream Server Components on the very first visit
    requestHeaders.set(STUB_USER_HEADER, uuid);

    const response = NextResponse.next({
        request: {
            headers: requestHeaders,
        },
    });

    if (!isValidExisting) {
        response.cookies.set({
            name: STUB_USER_COOKIE,
            value: uuid,
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60 * 24 * 365, // 1 year
        });
    }

    return response;
}

export const config = {
    matcher: [
        // Exclude API routes, Next internals, and static public/PWA assets
        "/((?!api|_next/static|_next/image|favicon\\.ico|manifest\\.json|sw\\.js|firebase-messaging-sw\\.js|robots\\.txt|sitemap\\.xml|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico)$).*)",
    ],
};
