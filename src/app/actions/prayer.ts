"use server";
import { nanoid } from "nanoid";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { adminDb, FieldValue } from "@/lib/firebase/server";
import { geocodeLocation } from "@/lib/geo";
import { analyzePrayerContent } from "@/lib/moderation";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { getStubUserId } from "@/lib/session";
import {
    sanitizeLocationInput,
    validateFollowUpNote,
    validatePrayerText,
    validateTags,
    validateVisibility,
} from "@/lib/validation";
import type { JitteredCoords, PrayerDoc, PrayerVisibility } from "@/lib/types";

export type PrayerState = {
    error?: string;
    success?: boolean;
};

export async function submitPrayerAction(
    _prevState: PrayerState,
    formData: FormData
): Promise<PrayerState> {
    const uuid = await getStubUserId();

    if (!uuid) {
        return { error: "unauthorized" };
    }

    const rateLimit = await checkRateLimit(RATE_LIMITS.submitPrayer, uuid);
    if (!rateLimit.allowed) {
        return { error: "rateLimited" };
    }

    let prayerId: string;

    try {
        const rawText = formData.get("prayerText");
        const text = validatePrayerText(typeof rawText === "string" ? rawText : "");

        const rawVisibility = formData.get("visibility");
        const requestedVisibility: PrayerVisibility = validateVisibility(
            typeof rawVisibility === "string" ? rawVisibility : null
        );

        const rawTags = formData.get("tags");
        const tags = validateTags(typeof rawTags === "string" ? rawTags : null);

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

        // Two-level moderation check (fail-closed: only explicit "ALLOW" is clean)
        const modResult = await analyzePrayerContent(text);

        if (modResult.decision === "REJECT") {
            return { error: modResult.reason || "invalidContent" };
        }

        const isClean = modResult.decision === "ALLOW";
        const moderationStatus = isClean ? "clean" : "flagged";
        const visibility: PrayerVisibility = isClean ? requestedVisibility : "private";

        prayerId = nanoid(16);

        const docData: PrayerDoc = {
            text,
            requesterId: uuid,
            createdAt: new Date(),
            prayedCount: 0,
            locationString,
            jitteredCoords,
            geohash,
            visibility,
            tags,
            isAnswered: false,
            followUps: [],
            moderation: {
                status: moderationStatus,
                flaggedReason: isClean ? null : (modResult.reason ?? "flagged"),
                requestedVisibility,
                reviewed: false,
            },
        };

        await adminDb.collection("prayers").doc(prayerId).set(docData as unknown as Record<string, unknown>);
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "unknownError";
        console.error("Error saving prayer:", error);
        return { error: message };
    }

    // Call redirect outside try/catch so Next.js NEXT_REDIRECT signal propagates cleanly
    redirect(`/p/${prayerId}`);
}

export async function addFollowUpAction(
    _prevState: PrayerState,
    formData: FormData
): Promise<PrayerState> {
    const uuid = await getStubUserId();
    const rawPrayerId = formData.get("prayerId");
    const rawNote = formData.get("note");
    const prayerId = typeof rawPrayerId === "string" ? rawPrayerId.trim() : "";

    if (!uuid || !prayerId) {
        return { error: "invalidRequest" };
    }

    const rateLimit = await checkRateLimit(RATE_LIMITS.addFollowUp, uuid);
    if (!rateLimit.allowed) {
        return { error: "rateLimited" };
    }

    try {
        const note = validateFollowUpNote(typeof rawNote === "string" ? rawNote : null);

        const prayerRef = adminDb.collection("prayers").doc(prayerId);
        const prayerDoc = await prayerRef.get();

        if (!prayerDoc.exists) return { error: "notFound" };
        const prayerData = prayerDoc.data() as unknown as PrayerDoc | undefined;

        if (prayerData?.requesterId !== uuid) return { error: "unauthorized" };

        const followUp = {
            id: nanoid(8),
            text: note,
            createdAt: new Date(),
            type: "update" as const,
        };

        await prayerRef.update({
            followUps: FieldValue.arrayUnion(followUp),
        });

        revalidatePath(`/p/${prayerId}`);
        revalidatePath("/dashboard");

        return { success: true };
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "unknownError";
        console.error("Error adding follow-up:", error);
        return { error: message };
    }
}
