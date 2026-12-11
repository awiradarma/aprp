import type { PrayerVisibility } from "@/lib/types";

const VALID_VISIBILITIES: ReadonlySet<string> = new Set(["public", "unlisted", "private"]);

/**
 * Strips HTML tags and normalizes surrounding whitespace.
 */
export function stripHtmlTags(input: string): string {
    return input.replace(/<[^>]*>?/gm, "").trim();
}

/**
 * Validation for prayer content to prevent XSS, spam, and code-like content.
 */
export function validatePrayerText(text: string): string {
    if (!text || text.trim() === "") {
        throw new Error("required");
    }

    // Strip HTML tags BEFORE length checks so tag-padded strings cannot bypass minLength
    const sanitized = stripHtmlTags(text);

    if (sanitized === "") {
        throw new Error("required");
    }

    const minLength = 10;
    const maxLength = 2000;

    if (sanitized.length < minLength) {
        throw new Error("tooShort");
    }
    if (sanitized.length > maxLength) {
        throw new Error("tooLong");
    }

    // Check for excessive URLs (spam)
    const urlCount = (sanitized.match(/https?:\/\/[^\s]+/gi) || []).length;
    if (urlCount > 2) {
        throw new Error("tooManyLinks");
    }

    // Check if it's just a URL
    if (/^https?:\/\/[^\s]+$/i.test(sanitized)) {
        throw new Error("justUrl");
    }

    // Check for "code-like" patterns
    const codeKeywords = ["import ", "function ", "const ", "let ", "var ", "export "];
    const hasCodeKeywords = codeKeywords.some((kw) => sanitized.includes(kw));
    if (sanitized.includes("{") && sanitized.includes("}") && hasCodeKeywords) {
        throw new Error("invalidContent");
    }

    // Check for excessive repetitive characters (gibberish/spam)
    if (/(.)\1{15,}/.test(sanitized)) {
        throw new Error("repetition");
    }

    return sanitized;
}

/**
 * Validates prayer visibility level. Defaults empty input to "public".
 */
export function validateVisibility(input: string | null | undefined): PrayerVisibility {
    if (!input || input.trim() === "") {
        return "public";
    }
    const normalized = input.trim().toLowerCase();
    if (!VALID_VISIBILITIES.has(normalized)) {
        throw new Error("invalidContent");
    }
    return normalized as PrayerVisibility;
}

/**
 * Parses, sanitizes, deduplicates, and bounds prayer tags.
 */
export function validateTags(input: string | null | undefined): string[] {
    if (!input || input.trim() === "") return [];

    const seen = new Set<string>();
    const result: string[] = [];

    for (const raw of input.split(",")) {
        const cleaned = stripHtmlTags(raw)
            .replace(/^#+/, "")
            .replace(/[^\p{L}\p{N}\s_-]/gu, "")
            .trim()
            .slice(0, 30);

        if (!cleaned) continue;
        const lower = cleaned.toLowerCase();
        if (seen.has(lower)) continue;

        seen.add(lower);
        result.push(cleaned);
        if (result.length >= 10) break;
    }

    return result;
}

/**
 * Validates journal follow-up notes.
 */
export function validateFollowUpNote(note: string | null | undefined): string {
    if (!note) {
        throw new Error("required");
    }
    const sanitized = stripHtmlTags(note);
    if (sanitized.length === 0) {
        throw new Error("required");
    }
    if (sanitized.length > 2000) {
        throw new Error("tooLong");
    }
    if (/(.)\1{15,}/.test(sanitized)) {
        throw new Error("repetition");
    }
    return sanitized;
}

/**
 * Sanitizes free-text location input and strips raw lat/lon coordinate pairs
 * to enforce Strict Privacy (never store raw latitude/longitude).
 */
export function sanitizeLocationInput(location: string | null | undefined): string | null {
    if (!location) return null;
    const cleaned = stripHtmlTags(location).slice(0, 100);
    if (!cleaned) return null;

    // Reject raw decimal coordinate pairs like "41.8781, -87.6298" or "-33.8688 151.2093"
    if (/^-?\d{1,2}\.\d{2,}\s*[,;\s]\s*-?\d{1,3}\.\d{2,}$/.test(cleaned)) {
        return null;
    }

    return cleaned;
}

/**
 * Validates the 12-character alphanumeric recovery key format.
 */
export function validateRecoveryCode(code: string | null | undefined): string {
    const trimmed = (code ?? "").trim();
    if (!/^[0-9A-Za-z]{12}$/.test(trimmed)) {
        throw new Error("invalidRecoveryCode");
    }
    return trimmed;
}
