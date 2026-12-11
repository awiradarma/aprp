import { adminDb, isFirebaseInitialized } from "@/lib/firebase/server";
import { getMessaging } from "firebase-admin/messaging";
import type { UserDoc } from "@/lib/types";

export async function sendPushNotification(userId: string, title: string, body: string) {
    if (!isFirebaseInitialized) {
        return;
    }

    try {
        const userDoc = await adminDb.collection("users").doc(userId).get();
        const userData = userDoc.data() as UserDoc | undefined;
        const fcmToken = userData?.fcmToken;

        if (!fcmToken) {
            return;
        }

        const message = {
            notification: {
                title,
                body,
            },
            data: {
                title,
                body,
            },
            android: {
                notification: {
                    tag: "praynow-alert",
                },
            },
            apns: {
                headers: {
                    "apns-priority": "10",
                    "apns-push-type": "alert",
                    "apns-collapse-id": "praynow-alert",
                },
                payload: {
                    aps: {
                        badge: 1,
                        sound: "default",
                    },
                },
            },
            token: fcmToken,
        };

        return await getMessaging().send(message);
    } catch (error) {
        console.error("[Push] Error sending push notification:", error);
    }
}
