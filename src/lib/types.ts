export type PrayerVisibility = "public" | "unlisted" | "private";

export type ModerationStatus = "clean" | "flagged" | "dismissed";

export interface FirestoreTimestampLike {
    toDate(): Date;
}

export type TimestampValue = Date | string | number | FirestoreTimestampLike | null | undefined;

export interface JitteredCoords {
    lat: number;
    lon: number;
}

export interface FollowUpNote {
    id: string;
    text: string;
    createdAt: Date | string;
    type: "update" | "answer";
}

export interface StoredFollowUpNote {
    id: string;
    text: string;
    createdAt: TimestampValue;
    type: "update" | "answer";
}

export interface ModerationInfo {
    status: ModerationStatus;
    flaggedReason: string | null;
    requestedVisibility: PrayerVisibility;
    reviewed: boolean;
    reviewedAt?: TimestampValue;
}

export interface PrayerDoc {
    text: string;
    requesterId: string;
    createdAt: TimestampValue;
    prayedCount: number;
    locationString: string | null;
    jitteredCoords: JitteredCoords | null;
    geohash: string | null;
    visibility: PrayerVisibility;
    tags: string[];
    isAnswered?: boolean;
    answeredAt?: TimestampValue;
    editedAt?: TimestampValue;
    followUps?: StoredFollowUpNote[];
    moderation?: ModerationInfo;
}

export interface PrayerWithId extends PrayerDoc {
    id: string;
}

export interface UserDoc {
    recoveryCode?: string;
    createdAt?: TimestampValue;
    lastSeenAt?: TimestampValue;
    fcmToken?: string;
    notificationsEnabled?: boolean;
    updatedAt?: TimestampValue;
}

export interface IntercessionDoc {
    userId: string;
    prayerId: string;
    createdAt: TimestampValue;
    locationString: string | null;
    jitteredCoords: JitteredCoords | null;
    geohash: string | null;
}

export interface AdminConfigDoc {
    key: string;
}

export function toDate(value: TimestampValue): Date {
    if (!value) return new Date(0);
    if (value instanceof Date) return value;
    if (typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
        return value.toDate();
    }
    if (typeof value === "string" || typeof value === "number") {
        return new Date(value);
    }
    return new Date(0);
}

export function isPrayerAnswered(prayer: Pick<PrayerDoc, "isAnswered" | "answeredAt">): boolean {
    return Boolean(prayer.isAnswered || prayer.answeredAt);
}
