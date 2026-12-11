"use server";
import { adminDb } from "@/lib/firebase/server";
import { getStubUserId } from "@/lib/session";

export async function savePushTokenAction(token: string): Promise<{ success: boolean; error?: string }> {
    const uuid = await getStubUserId();
    if (!uuid) return { success: false, error: "No session found" };

    const trimmed = typeof token === "string" ? token.trim() : "";
    if (!trimmed || trimmed.length > 512) {
        return { success: false, error: "Invalid token" };
    }

    try {
        await adminDb.collection("users").doc(uuid).set(
            {
                fcmToken: trimmed,
                notificationsEnabled: true,
                updatedAt: new Date(),
            },
            { merge: true }
        );

        return { success: true };
    } catch (error) {
        console.error("Failed to save push token", error);
        return { success: false, error: "Database error" };
    }
}
