"use server";
import { adminDb } from "@/lib/firebase/server";
import { getStubUserId } from "@/lib/session";
import type { IntercessionDoc, PrayerDoc } from "@/lib/types";

export interface IntercessionLocation {
    lat: number;
    lon: number;
    locationString: string | null;
}

export async function fetchIntercessionLocations(prayerId: string): Promise<IntercessionLocation[]> {
    if (!prayerId) return [];

    try {
        // Privacy guard: block fetching intercession locations for private prayers unless caller is the owner
        const prayerDoc = await adminDb.collection("prayers").doc(prayerId).get();
        if (!prayerDoc.exists) return [];

        const prayerData = prayerDoc.data() as unknown as PrayerDoc;
        if (prayerData.visibility === "private") {
            const uuid = await getStubUserId();
            if (!uuid || prayerData.requesterId !== uuid) {
                return [];
            }
        }

        const snapshot = await adminDb
            .collection("user_intercessions")
            .where("prayerId", "==", prayerId)
            .get();

        const results: IntercessionLocation[] = [];
        for (const doc of snapshot.docs) {
            const data = doc.data() as unknown as IntercessionDoc | undefined;
            if (
                data &&
                typeof data.jitteredCoords?.lat === "number" &&
                typeof data.jitteredCoords?.lon === "number"
            ) {
                results.push({
                    lat: data.jitteredCoords.lat,
                    lon: data.jitteredCoords.lon,
                    locationString: data.locationString ?? null,
                });
            }
        }
        return results;
    } catch (error) {
        console.error("Error fetching intercession locations:", error);
        return [];
    }
}
