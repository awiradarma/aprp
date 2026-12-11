import { describe, it, expect } from "vitest";
import { calculateConsistencyStreak, calculatePrayerInsights } from "@/lib/insights";

describe("prayer insights & streak calculations", () => {
    const now = new Date("2026-06-15T12:00:00Z");

    it("returns 0 streak for empty prayers", () => {
        expect(calculateConsistencyStreak([], now)).toBe(0);
    });

    it("counts consecutive days anchored to today including follow-up notes", () => {
        const prayers = [
            {
                createdAt: new Date("2026-06-13T08:00:00Z"),
                followUps: [
                    { id: "1", text: "update", createdAt: new Date("2026-06-14T10:00:00Z"), type: "update" as const },
                    { id: "2", text: "today", createdAt: new Date("2026-06-15T09:00:00Z"), type: "update" as const },
                ],
            },
        ];
        expect(calculateConsistencyStreak(prayers, now)).toBe(3);
    });

    it("keeps streak alive if most recent activity was yesterday, and resets if older", () => {
        const yesterdayActive = [
            { createdAt: new Date("2026-06-14T22:00:00Z"), followUps: [] },
            { createdAt: new Date("2026-06-13T10:00:00Z"), followUps: [] },
        ];
        expect(calculateConsistencyStreak(yesterdayActive, now)).toBe(2);

        const broken = [{ createdAt: new Date("2026-06-12T10:00:00Z"), followUps: [] }];
        expect(calculateConsistencyStreak(broken, now)).toBe(0);
    });

    it("calculates answered rate consistently using isAnswered or answeredAt", () => {
        const prayers = [
            { createdAt: now, isAnswered: true, prayedCount: 4, followUps: [] },
            { createdAt: now, isAnswered: false, answeredAt: now, prayedCount: 2, followUps: [] },
            { createdAt: now, isAnswered: false, prayedCount: 5, followUps: [] },
        ];
        const insights = calculatePrayerInsights(prayers, now);
        expect(insights).toEqual({
            totalCount: 3,
            answeredCount: 2,
            answeredRate: 67,
            totalPrayedCount: 11,
            consistencyStreak: 1,
        });
    });
});
