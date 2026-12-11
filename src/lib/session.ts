import "server-only";
import { cookies, headers } from "next/headers";

export const STUB_USER_HEADER = "x-stub-user-id";
export const STUB_USER_COOKIE = "stub_user_id";

/**
 * Reads the anonymous stub user ID from cookies, falling back to the
 * middleware-injected request header on the visitor's very first SSR request.
 */
export async function getStubUserId(): Promise<string | undefined> {
    const cookieStore = await cookies();
    const fromCookie = cookieStore.get(STUB_USER_COOKIE)?.value;
    if (fromCookie) return fromCookie;

    try {
        const hdrs = await headers();
        return hdrs.get(STUB_USER_HEADER) ?? undefined;
    } catch {
        return undefined;
    }
}
