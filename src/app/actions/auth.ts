"use server";
import { cookies } from "next/headers";
import { adminDb } from "@/lib/firebase/server";
import { getStubUserId } from "@/lib/session";

const LAST_SEEN_PING_COOKIE = "last_seen_ping";
const PING_TTL_SECONDS = 5 * 60; // Throttle writes to at most once every 5 minutes

export async function trackVisitAction(): Promise<void> {
    const uuid = await getStubUserId();
    if (!uuid) return;

    const cookieStore = await cookies();
    if (cookieStore.get(LAST_SEEN_PING_COOKIE)?.value) {
        return;
    }

    try {
        await adminDb.collection("users").doc(uuid).set(
            {
                lastSeenAt: new Date(),
            },
            { merge: true }
        );

        cookieStore.set({
            name: LAST_SEEN_PING_COOKIE,
            value: "1",
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: PING_TTL_SECONDS,
        });
    } catch (error) {
        console.error("Failed to track visit", error);
    }
}
