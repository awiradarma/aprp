import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/server";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { getStubUserId } from "@/lib/session";
import { toDate, type PrayerDoc } from "@/lib/types";

export async function GET() {
    const uuid = await getStubUserId();

    if (!uuid) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rateLimit = await checkRateLimit(RATE_LIMITS.exportJournal, uuid);
    if (!rateLimit.allowed) {
        return NextResponse.json({ error: "Too Many Requests" }, { status: 429 });
    }

    try {
        const prayersQuery = await adminDb
            .collection("prayers")
            .where("requesterId", "==", uuid)
            .get();

        const prayers = prayersQuery.docs.map((doc) => {
            const data = (doc.data() ?? {}) as Partial<PrayerDoc>;
            return {
                id: doc.id,
                ...data,
                createdAt: toDate(data.createdAt).toISOString(),
                answeredAt: data.answeredAt ? toDate(data.answeredAt).toISOString() : undefined,
                followUps: (data.followUps || []).map((f) => ({
                    ...f,
                    createdAt: toDate(f.createdAt).toISOString(),
                })),
            };
        });

        const exportData = {
            exportDate: new Date().toISOString(),
            userId: uuid,
            prayers,
        };

        const jsonString = JSON.stringify(exportData, null, 2);

        return new NextResponse(jsonString, {
            status: 200,
            headers: {
                "Content-Type": "application/json",
                "Content-Disposition": `attachment; filename="prayer_journal_${new Date().toISOString().split("T")[0]}.json"`,
                "Cache-Control": "no-store, private",
            },
        });
    } catch (error) {
        console.error("Export error:", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
