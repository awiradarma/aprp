"use server";
import { adminDb } from "@/lib/firebase/server";
import { toDate, type PrayerDoc } from "@/lib/types";

export interface DiscoverPrayer {
    id: string;
    text: string;
    prayedCount: number;
    locationString: string | null;
    geohash: string | null;
    createdAt: string; // ISO string
}

export interface DiscoverPage {
    prayers: DiscoverPrayer[];
    nextCursor: string | null; // ISO string of last prayer's createdAt, or null if no more
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

export async function fetchDiscoverPrayers(
    cursorIso?: string,
    limit: number = DEFAULT_PAGE_SIZE
): Promise<DiscoverPage> {
    const safeLimit = Math.min(Math.max(Math.floor(limit), 1), MAX_PAGE_SIZE);

    try {
        let query = adminDb
            .collection("prayers")
            .where("visibility", "==", "public")
            .where("moderation.status", "==", "clean")
            .orderBy("createdAt", "desc")
            .limit(safeLimit + 1);

        if (cursorIso) {
            const parsedCursor = new Date(cursorIso);
            if (!Number.isNaN(parsedCursor.getTime())) {
                query = query.startAfter(parsedCursor);
            }
        }

        const snapshot = await query.get();
        const docs = snapshot.docs;

        const hasMore = docs.length > safeLimit;
        const pageDocs = hasMore ? docs.slice(0, safeLimit) : docs;

        const prayers: DiscoverPrayer[] = pageDocs.map((doc) => {
            const data = (doc.data() ?? {}) as Partial<PrayerDoc>;
            return {
                id: doc.id,
                text: data.text ?? "",
                prayedCount: data.prayedCount ?? 0,
                locationString: data.locationString ?? null,
                geohash: data.geohash ?? null,
                createdAt: toDate(data.createdAt).toISOString(),
            };
        });

        const nextCursor = hasMore ? prayers[prayers.length - 1].createdAt : null;

        return { prayers, nextCursor };
    } catch (error) {
        console.error("Error fetching discover prayers:", error);
        return { prayers: [], nextCursor: null };
    }
}
