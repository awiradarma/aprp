"use server";
import { cookies } from "next/headers";
import { customAlphabet } from "nanoid";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/firebase/server";
import { checkRateLimit, getClientIp, RATE_LIMITS } from "@/lib/rateLimit";
import { getStubUserId, STUB_USER_COOKIE } from "@/lib/session";
import { validateRecoveryCode } from "@/lib/validation";
import type { UserDoc } from "@/lib/types";

// custom nanoid for 12-char alphanumeric
const generateRecoveryCode = customAlphabet(
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
    12
);

export type RecoveryState = {
    error?: string;
};

export async function getOrCreateRecoveryCode(): Promise<string | null> {
    const uuid = await getStubUserId();
    if (!uuid) return null;

    try {
        const userRef = adminDb.collection("users").doc(uuid);
        const userDoc = await userRef.get();

        if (userDoc.exists) {
            const data = userDoc.data() as UserDoc | undefined;
            if (data?.recoveryCode) {
                await userRef.update({ lastSeenAt: new Date() });
                return data.recoveryCode;
            }
            // Existing user doc (created by TrafficTracker) without a recovery code yet
            const recoveryCode = generateRecoveryCode();
            await userRef.set(
                {
                    recoveryCode,
                    createdAt: data?.createdAt ?? new Date(),
                    lastSeenAt: new Date(),
                },
                { merge: true }
            );
            return recoveryCode;
        }

        const recoveryCode = generateRecoveryCode();
        await userRef.set({
            recoveryCode,
            createdAt: new Date(),
            lastSeenAt: new Date(),
        });
        return recoveryCode;
    } catch (error) {
        console.error("Error creating recovery code", error);
        return null;
    }
}

export async function recoverSessionAction(
    _prevState: RecoveryState,
    formData: FormData
): Promise<RecoveryState> {
    const clientIp = await getClientIp();
    const rateLimit = await checkRateLimit(RATE_LIMITS.recoverSession, clientIp);
    if (!rateLimit.allowed) {
        return { error: "rateLimited" };
    }

    let code: string;
    try {
        const rawCode = formData.get("recoveryCode");
        code = validateRecoveryCode(typeof rawCode === "string" ? rawCode : null);
    } catch (error: unknown) {
        return { error: error instanceof Error ? error.message : "invalidRecoveryCode" };
    }

    try {
        const usersSnapshot = await adminDb
            .collection("users")
            .where("recoveryCode", "==", code)
            .limit(1)
            .get();

        if (usersSnapshot.empty) {
            return { error: "recoveryNotFound" };
        }

        const matchedUserId = usersSnapshot.docs[0].id;

        const cookieStore = await cookies();
        cookieStore.set({
            name: STUB_USER_COOKIE,
            value: matchedUserId,
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60 * 24 * 365,
        });
    } catch (error) {
        console.error("Error recovering session", error);
        return { error: "recoveryNotFound" };
    }

    redirect("/dashboard");
}
