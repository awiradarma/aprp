"use server";
import { revalidatePath } from "next/cache";
import { adminDb, FieldValue } from "@/lib/firebase/server";
import { geocodeLocation } from "@/lib/geo";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { getStubUserId } from "@/lib/session";
import { sanitizeLocationInput } from "@/lib/validation";
import type { IntercessionDoc, JitteredCoords, PrayerDoc } from "@/lib/types";

export async function intercedeAction(formData: FormData): Promise<void> {
    const uuid = await getStubUserId();

    if (!uuid) {
        throw new Error("Unauthorized: No stub user found.");
    }

    const rawPrayerId = formData.get("prayerId");
    const prayerId = typeof rawPrayerId === "string" ? rawPrayerId.trim() : "";
    if (!prayerId) {
        throw new Error("Prayer ID is required.");
    }

    const rateLimit = await checkRateLimit(RATE_LIMITS.intercede, uuid);
    if (!rateLimit.allowed) {
        throw new Error("rateLimited");
    }

    // Optional privacy-preserving geocoding before transaction
    const rawLocation = formData.get("location");
    const sanitizedLocation = sanitizeLocationInput(
        typeof rawLocation === "string" ? rawLocation : null
    );
    let jitteredCoords: JitteredCoords | null = null;
    let geohash: string | null = null;
    let locationString: string | null = sanitizedLocation;

    if (sanitizedLocation) {
        const geocoded = await geocodeLocation(sanitizedLocation);
        if (geocoded) {
            jitteredCoords = geocoded.jitteredCoords;
            geohash = geocoded.geohash;
            locationString = geocoded.coarseLocation || sanitizedLocation;
        }
    }

    const prayerRef = adminDb.collection("prayers").doc(prayerId);
    const intercessionId = `${uuid}_${prayerId}`;
    const intercessionRef = adminDb.collection("user_intercessions").doc(intercessionId);

    let requesterIdToNotify: string | null = null;

    try {
        await adminDb.runTransaction(async (tx) => {
            const [prayerSnap, existingIntercession] = await Promise.all([
                tx.get(prayerRef),
                tx.get(intercessionRef),
            ]);

            if (!prayerSnap.exists) {
                throw new Error("Prayer not found.");
            }

            const prayerData = prayerSnap.data() as unknown as PrayerDoc;

            // Private prayers cannot be interceded on by non-owners, and owners cannot self-intercede
            if (prayerData.visibility === "private" || prayerData.requesterId === uuid) {
                return;
            }

            // Idempotent: already interceded
            if (existingIntercession.exists) {
                return;
            }

            const intercessionRecord: IntercessionDoc = {
                userId: uuid,
                prayerId,
                createdAt: new Date(),
                locationString,
                jitteredCoords,
                geohash,
            };

            tx.set(intercessionRef, intercessionRecord as unknown as Record<string, unknown>);
            tx.update(prayerRef, {
                prayedCount: FieldValue.increment(1),
            });

            requesterIdToNotify = prayerData.requesterId;
        });

        // Notify requester outside the transaction
        if (requesterIdToNotify && requesterIdToNotify !== uuid) {
            try {
                const { sendPushNotification } = await import("@/lib/notifications");
                await sendPushNotification(
                    requesterIdToNotify,
                    "Someone just prayed for you!",
                    "A fellow believer has interceded for your request. You're not alone."
                );
            } catch (pushErr) {
                console.error("Failed to send push notification:", pushErr);
            }
        }

        revalidatePath(`/p/${prayerId}`);
        revalidatePath("/dashboard");
    } catch (error: unknown) {
        if (error instanceof Error && error.message === "Prayer not found.") {
            throw error;
        }
        console.error("Error interceding:", error);
        throw new Error("Failed to process intercession.");
    }
}
