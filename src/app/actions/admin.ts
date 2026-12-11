"use server";
import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { adminDb } from "@/lib/firebase/server";
import { checkRateLimit, getClientIp, RATE_LIMITS } from "@/lib/rateLimit";
import type { AdminConfigDoc, PrayerDoc } from "@/lib/types";

function constantTimeEquals(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) {
        // Perform a dummy comparison of equal length to avoid early-exit timing bias
        crypto.timingSafeEqual(bufA, bufA);
        return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
}

export async function verifyAdminKey(key: string): Promise<boolean> {
    if (!key) throw new Error("Unauthorized");

    const clientIp = await getClientIp();
    const rateLimit = await checkRateLimit(RATE_LIMITS.adminAccess, clientIp);
    if (!rateLimit.allowed) {
        throw new Error("Too many requests");
    }

    const doc = await adminDb.collection("admin_config").doc("secret").get();
    if (!doc.exists) throw new Error("Admin not configured");

    const data = doc.data() as AdminConfigDoc | undefined;
    const expectedKey = data?.key;
    if (!expectedKey || !constantTimeEquals(expectedKey, key)) {
        throw new Error("Unauthorized");
    }

    return true;
}

export async function approvePrayerAction(key: string, prayerId: string): Promise<void> {
    await verifyAdminKey(key);

    const prayerRef = adminDb.collection("prayers").doc(prayerId);
    const prayerDoc = await prayerRef.get();

    if (!prayerDoc.exists) throw new Error("Prayer not found");

    const data = prayerDoc.data() as unknown as PrayerDoc | undefined;
    const finalVisibility = data?.moderation?.requestedVisibility || "public";

    await prayerRef.update({
        "moderation.status": "clean",
        "moderation.reviewed": true,
        "moderation.reviewedAt": new Date(),
        visibility: finalVisibility,
    });

    revalidatePath("/discover");
    revalidatePath("/");
    revalidatePath(`/p/${prayerId}`);
    revalidatePath(`/admin/${key}`);
}

export async function dismissPrayerAction(key: string, prayerId: string): Promise<void> {
    await verifyAdminKey(key);
    await adminDb.collection("prayers").doc(prayerId).update({
        "moderation.status": "dismissed",
        "moderation.reviewed": true,
        "moderation.reviewedAt": new Date(),
        visibility: "private",
    });

    revalidatePath(`/admin/${key}`);
    revalidatePath(`/p/${prayerId}`);
}

export async function deletePrayerAction(key: string, prayerId: string): Promise<void> {
    await verifyAdminKey(key);
    await adminDb.collection("prayers").doc(prayerId).delete();

    revalidatePath("/discover");
    revalidatePath("/");
    revalidatePath(`/admin/${key}`);
}

export async function cleanupAbandonedSessionsAction(key: string): Promise<{ deletedCount: number }> {
    await verifyAdminKey(key);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const usersSnapshot = await adminDb
        .collection("users")
        .where("lastSeenAt", "<", sevenDaysAgo)
        .limit(200)
        .get();

    let deletedCount = 0;
    const batchSize = 500;
    let batch = adminDb.batch();
    let pendingInBatch = 0;

    for (const userDoc of usersSnapshot.docs) {
        const userId = userDoc.id;

        const [prayersQuery, intercessionsQuery] = await Promise.all([
            adminDb.collection("prayers").where("requesterId", "==", userId).limit(1).get(),
            adminDb.collection("user_intercessions").where("userId", "==", userId).limit(1).get(),
        ]);

        if (!prayersQuery.empty || !intercessionsQuery.empty) {
            continue;
        }

        batch.delete(userDoc.ref);
        deletedCount++;
        pendingInBatch++;

        if (pendingInBatch === batchSize) {
            await batch.commit();
            batch = adminDb.batch();
            pendingInBatch = 0;
        }
    }

    if (pendingInBatch > 0) {
        await batch.commit();
    }

    revalidatePath(`/admin/${key}`);
    return { deletedCount };
}
