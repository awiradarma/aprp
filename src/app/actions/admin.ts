"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
    clearAdminSession,
    constantTimeEquals,
    createAdminSession,
    verifyAdminSession,
} from "@/lib/adminSession";
import { adminDb } from "@/lib/firebase/server";
import { checkRateLimit, getClientIp, RATE_LIMITS } from "@/lib/rateLimit";
import type { PrayerDoc } from "@/lib/types";

export type AdminLoginState = {
    error?: string;
};

async function requireAdminSession(): Promise<void> {
    const valid = await verifyAdminSession();
    if (!valid) {
        throw new Error("Unauthorized");
    }
}

export async function loginAdminAction(
    _prevState: AdminLoginState,
    formData: FormData
): Promise<AdminLoginState> {
    const clientIp = await getClientIp();
    const rateLimit = await checkRateLimit(RATE_LIMITS.adminAccess, clientIp);
    if (!rateLimit.allowed) {
        return { error: "Too many login attempts. Please try again later." };
    }

    const rawKey = formData.get("key");
    const key = typeof rawKey === "string" ? rawKey : "";
    const expectedKey = process.env.ADMIN_KEY;

    if (!key || !expectedKey || !constantTimeEquals(expectedKey, key)) {
        return { error: "Invalid credentials." };
    }

    await createAdminSession();
    redirect("/admin");
}

export async function logoutAdminAction(): Promise<void> {
    await clearAdminSession();
    redirect("/admin");
}

export async function approvePrayerAction(prayerId: string): Promise<void> {
    await requireAdminSession();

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
    revalidatePath("/admin");
}

export async function dismissPrayerAction(prayerId: string): Promise<void> {
    await requireAdminSession();
    await adminDb.collection("prayers").doc(prayerId).update({
        "moderation.status": "dismissed",
        "moderation.reviewed": true,
        "moderation.reviewedAt": new Date(),
        visibility: "private",
    });

    revalidatePath("/admin");
    revalidatePath(`/p/${prayerId}`);
}

export async function deletePrayerAction(prayerId: string): Promise<void> {
    await requireAdminSession();
    await adminDb.collection("prayers").doc(prayerId).delete();

    revalidatePath("/discover");
    revalidatePath("/");
    revalidatePath("/admin");
}

export async function cleanupAbandonedSessionsAction(): Promise<{ deletedCount: number }> {
    await requireAdminSession();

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

    revalidatePath("/admin");
    return { deletedCount };
}
