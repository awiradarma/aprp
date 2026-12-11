import { describe, it, expect } from "vitest";
import { getTranslations, LANGUAGES, type Language } from "@/lib/i18n";

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
    const keys: string[] = [];
    for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
            keys.push(...collectLeafKeys(v as Record<string, unknown>, full));
        } else {
            keys.push(full);
        }
    }
    return keys.sort();
}

describe("i18n translations", () => {
    it("has complete key parity across all supported languages", () => {
        const enKeys = collectLeafKeys(getTranslations("en") as unknown as Record<string, unknown>);
        for (const lang of Object.keys(LANGUAGES) as Language[]) {
            const langKeys = collectLeafKeys(getTranslations(lang) as unknown as Record<string, unknown>);
            expect(langKeys, `Key mismatch for language "${lang}"`).toEqual(enKeys);
            expect(getTranslations(lang).faq.questions.length).toBeGreaterThan(0);
        }
    });

    it("falls back to English for unknown language codes", () => {
        const fallback = getTranslations("xx" as Language);
        expect(fallback.appName).toBe(getTranslations("en").appName);
    });
});
