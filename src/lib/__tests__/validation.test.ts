import { describe, it, expect } from "vitest";
import {
    sanitizeLocationInput,
    validateFollowUpNote,
    validatePrayerText,
    validateRecoveryCode,
    validateTags,
    validateVisibility,
} from "@/lib/validation";

describe("validation utilities", () => {
    describe("validatePrayerText", () => {
        it("accepts a legitimate prayer and trims whitespace", () => {
            expect(validatePrayerText("  Please pray for healing for my mother.  ")).toBe(
                "Please pray for healing for my mother."
            );
        });

        it("rejects empty or whitespace-only text", () => {
            expect(() => validatePrayerText("")).toThrow("required");
            expect(() => validatePrayerText("   ")).toThrow("required");
        });

        it("strips HTML tags BEFORE enforcing minLength", () => {
            expect(() => validatePrayerText("<div><b>hi</b></div>")).toThrow("tooShort");
            expect(() => validatePrayerText("<script></script>")).toThrow("required");
            expect(validatePrayerText("<b>Please pray for peace today</b>")).toBe(
                "Please pray for peace today"
            );
        });

        it("enforces min and max length", () => {
            expect(() => validatePrayerText("Short")).toThrow("tooShort");
            expect(() => validatePrayerText("a".repeat(2001))).toThrow("tooLong");
        });

        it("rejects URL-only, too many URLs, code snippets, and character spam", () => {
            expect(() => validatePrayerText("https://example.com/spam")).toThrow("justUrl");
            expect(() =>
                validatePrayerText(
                    "Check https://a.com and https://b.com and https://c.com please"
                )
            ).toThrow("tooManyLinks");
            expect(() =>
                validatePrayerText("function hack() { const x = 1; return x; }")
            ).toThrow("invalidContent");
            expect(() =>
                validatePrayerText("Pray for me aaaaaaaaaaaaaaaaaaaaa")
            ).toThrow("repetition");
        });
    });

    describe("validateVisibility", () => {
        it("defaults empty to public and validates allowed enum", () => {
            expect(validateVisibility(null)).toBe("public");
            expect(validateVisibility("")).toBe("public");
            expect(validateVisibility("unlisted")).toBe("unlisted");
            expect(validateVisibility("PRIVATE")).toBe("private");
            expect(() => validateVisibility("secret-admin")).toThrow("invalidContent");
        });
    });

    describe("validateTags", () => {
        it("strips hashes/HTML, deduplicates case-insensitively, and enforces max count/length", () => {
            expect(validateTags("#Family, family, <b>Healing</b>, Peace!")).toEqual([
                "Family",
                "Healing",
                "Peace",
            ]);
            const many = Array.from({ length: 15 }, (_, i) => `tag${i}`).join(",");
            expect(validateTags(many)).toHaveLength(10);
            expect(validateTags("a".repeat(50))[0]).toHaveLength(30);
        });
    });

    describe("validateFollowUpNote", () => {
        it("strips HTML and enforces bounds", () => {
            expect(validateFollowUpNote("<i>Praise God, surgery went well!</i>")).toBe(
                "Praise God, surgery went well!"
            );
            expect(() => validateFollowUpNote("   ")).toThrow("required");
            expect(() => validateFollowUpNote("x".repeat(2001))).toThrow("tooLong");
            expect(() => validateFollowUpNote("z".repeat(20))).toThrow("repetition");
        });
    });

    describe("sanitizeLocationInput", () => {
        it("strips HTML and blocks raw lat/lon coordinates for Strict Privacy", () => {
            expect(sanitizeLocationInput("Chicago, IL")).toBe("Chicago, IL");
            expect(sanitizeLocationInput("<img src=x onerror=alert(1)>London")).toBe("London");
            expect(sanitizeLocationInput("41.8781, -87.6298")).toBeNull();
            expect(sanitizeLocationInput("-33.8688 151.2093")).toBeNull();
            expect(sanitizeLocationInput("")).toBeNull();
        });
    });

    describe("validateRecoveryCode", () => {
        it("accepts 12 alphanumeric chars and rejects malformed codes", () => {
            expect(validateRecoveryCode("  AbC123xYz789 ")).toBe("AbC123xYz789");
            expect(() => validateRecoveryCode("short")).toThrow("invalidRecoveryCode");
            expect(() => validateRecoveryCode("AbC123-Yz789")).toThrow("invalidRecoveryCode");
        });
    });
});
