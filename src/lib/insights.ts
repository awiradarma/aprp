import { isPrayerAnswered, toDate, type PrayerDoc } from "@/lib/types";

export interface PrayerInsights {
    totalCount: number;
    answeredCount: number;
    answeredRate: number;
    totalPrayedCount: number;
    consistencyStreak: number;
}

function toUtcDayKey(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/**
 * Computes consecutive UTC days with at least one prayer or journal follow-up,
 * anchored to today or yesterday (so a streak stays alive until today ends).
 */
export function calculateConsistencyStreak(
    prayers: Pick<PrayerDoc, "createdAt" | "followUps">[],
    now: Date = new Date()
): number {
    if (prayers.length === 0) return 0;

    const activeDays = new Set<string>();
    for (const prayer of prayers) {
        const created = toDate(prayer.createdAt);
        if (!Number.isNaN(created.getTime()) && created.getTime() > 0) {
            activeDays.add(toUtcDayKey(created));
        }
        for (const note of prayer.followUps ?? []) {
            const noteDate = toDate(note.createdAt);
            if (!Number.isNaN(noteDate.getTime()) && noteDate.getTime() > 0) {
                activeDays.add(toUtcDayKey(noteDate));
            }
        }
    }

    if (activeDays.size === 0) return 0;

    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);

    let cursor: Date;
    if (activeDays.has(toUtcDayKey(today))) {
        cursor = today;
    } else if (activeDays.has(toUtcDayKey(yesterday))) {
        cursor = yesterday;
    } else {
        return 0;
    }

    let streak = 0;
    while (activeDays.has(toUtcDayKey(cursor))) {
        streak++;
        cursor = new Date(cursor.getTime() - 24 * 60 * 60 * 1000);
    }

    return streak;
}

export function calculatePrayerInsights(
    prayers: Pick<PrayerDoc, "createdAt" | "followUps" | "isAnswered" | "answeredAt" | "prayedCount">[],
    now: Date = new Date()
): PrayerInsights {
    const totalCount = prayers.length;
    const answeredCount = prayers.filter((p) => isPrayerAnswered(p)).length;
    const answeredRate = totalCount > 0 ? Math.round((answeredCount / totalCount) * 100) : 0;
    const totalPrayedCount = prayers.reduce((acc, p) => acc + (p.prayedCount || 0), 0);
    const consistencyStreak = calculateConsistencyStreak(prayers, now);

    return {
        totalCount,
        answeredCount,
        answeredRate,
        totalPrayedCount,
        consistencyStreak,
    };
}
