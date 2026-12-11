"use server";
import { adminDb } from "@/lib/firebase/server";
import type { PrayerDoc } from "@/lib/types";

export interface MapPrayerMarker {
    id: string;
    geohash: string;
    lat: number;
    lon: number;
    text: string;
}

export async function fetchMapPrayers(): Promise<MapPrayerMarker[]> {
    try {
        const prayersSnapshot = await adminDb
            .collection("prayers")
            .where("visibility", "==", "public")
            .where("moderation.status", "==", "clean")
            .orderBy("createdAt", "desc")
            .limit(500)
            .get();

        const markers: MapPrayerMarker[] = [];

        prayersSnapshot.docs.forEach((doc) => {
            const data = doc.data() as Partial<PrayerDoc> | undefined;
            if (
                data &&
                data.geohash &&
                typeof data.jitteredCoords?.lat === "number" &&
                typeof data.jitteredCoords?.lon === "number"
            ) {
                const text = data.text ?? "";
                markers.push({
                    id: doc.id,
                    geohash: data.geohash,
                    lat: data.jitteredCoords.lat,
                    lon: data.jitteredCoords.lon,
                    text: text.length > 50 ? text.substring(0, 50) + "..." : text,
                });
            }
        });

        return markers;
    } catch (error) {
        console.error("Error fetching map prayers:", error);
        return [];
    }
}
