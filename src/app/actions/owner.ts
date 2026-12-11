"use server";
import { revalidatePath } from "next/cache";
import { adminDb } from "@/lib/firebase/server";
import { analyzePrayerContent } from "@/lib/moderation";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { getStubUserId } from "@/lib/session";
import { validatePrayerText } from "@/lib/validation";
import type { PrayerDoc, PrayerVisibility } from "@/lib/types";

async function getOwnerOrThrow(prayerId: string): Promise<{ uuid: string; data: PrayerDoc }> {
    const uuid = await getStubUserId();
    if (!uuid) throw new Error("Unauthorized");
    if (!prayerId) throw new Error("Prayer ID is required");

    const doc = await adminDb.collection("prayers").doc(prayerId).get();
    if (!doc.exists) throw new Error("Prayer not found");

    const data = doc.data() as unknown as PrayerDoc;
    if (data.requesterId !== uuid) throw new Error("Forbidden: not the owner");

    return { uuid, data };
}

export async function markAnsweredAction(formData: FormData): Promise<void> {
    const rawPrayerId = formData.get("prayerId");
    const prayerId = typeof rawPrayerId === "string" ? rawPrayerId.trim() : "";
    await getOwnerOrThrow(prayerId);

    await adminDb.collection("prayers").doc(prayerId).update({
        answeredAt: new Date(),
        isAnswered: true,
    });

    revalidatePath(`/p/${prayerId}`);
    revalidatePath("/discover");
    revalidatePath("/dashboard");
}

export async function editPrayerAction(formData: FormData): Promise<void> {
    const rawPrayerId = formData.get("prayerId");
    const rawText = formData.get("text");
    const prayerId = typeof rawPrayerId === "string" ? rawPrayerId.trim() : "";

    const { uuid, data } = await getOwnerOrThrow(prayerId);

    const rateLimit = await checkRateLimit(RATE_LIMITS.editPrayer, uuid);
    if (!rateLimit.allowed) {
        throw new Error("rateLimited");
    }

    const newText = validatePrayerText(typeof rawText === "string" ? rawText : "");

    // Re-run content moderation on edits so spam cannot bypass initial submission checks
    const modResult = await analyzePrayerContent(newText);
    if (modResult.decision === "REJECT") {
        throw new Error(modResult.reason || "invalidContent");
    }

    const isClean = modResult.decision === "ALLOW";
    const requestedVisibility: PrayerVisibility =
        data.moderation?.requestedVisibility ?? data.visibility ?? "public";

    const updatePayload: Record<string, unknown> = {
        text: newText,
        editedAt: new Date(),
    };

    if (!isClean) {
        updatePayload.visibility = "private";
        updatePayload["moderation.status"] = "flagged";
        updatePayload["moderation.flaggedReason"] = modResult.reason ?? "flaggedOnEdit";
        updatePayload["moderation.requestedVisibility"] = requestedVisibility;
        updatePayload["moderation.reviewed"] = false;
    }

    await adminDb.collection("prayers").doc(prayerId).update(updatePayload);

    revalidatePath(`/p/${prayerId}`);
    revalidatePath("/discover");
    revalidatePath("/dashboard");
}
