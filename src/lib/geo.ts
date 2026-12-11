import geohash from "ngeohash";
import type { JitteredCoords } from "@/lib/types";

function getRandomUnit(): number {
    if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
        const buf = new Uint32Array(1);
        globalThis.crypto.getRandomValues(buf);
        return buf[0] / 0xffffffff;
    }
    return Math.random();
}

/**
 * Adds a random offset between -0.01 and 0.01 degrees to a coordinate
 * and clamps/wraps it into valid geographic bounds.
 * 0.01 degrees is roughly 1.11 kilometers at the equator.
 */
export function jitterCoordinate(coord: number, axis?: "lat" | "lon"): number {
    const jitter = (getRandomUnit() - 0.5) * 0.02; // Range [-0.01, 0.01]
    let value = coord + jitter;

    if (axis === "lat") {
        value = Math.max(-90, Math.min(90, value));
    } else if (axis === "lon") {
        if (value > 180) value -= 360;
        if (value < -180) value += 360;
    }

    return Number(value.toFixed(6));
}

/**
 * Calculates a Geohash from the provided latitude and longitude.
 * Level 6 is ~1.2km x 0.6km.
 */
export function getGeohash(lat: number, lon: number, precision: number = 6): string {
    return geohash.encode(lat, lon, precision);
}

export interface GeocodedLocation {
    jitteredCoords: JitteredCoords;
    geohash: string;
    coarseLocation: string;
}

interface NominatimAddress {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    county?: string;
    state?: string;
    country?: string;
}

interface NominatimResult {
    lat: string;
    lon: string;
    address?: NominatimAddress;
}

/**
 * Builds a privacy-preserving coarse location label (city/state/country only, never street-level).
 */
export function buildCoarseLocationLabel(address?: NominatimAddress, fallback?: string): string {
    if (address) {
        const locality = address.city || address.town || address.village || address.municipality || address.county;
        const parts = [locality, address.state, address.country].filter(
            (p): p is string => Boolean(p && p.trim())
        );
        const deduped = Array.from(new Set(parts));
        if (deduped.length > 0) {
            return deduped.join(", ").slice(0, 100);
        }
    }
    return (fallback || "").trim().slice(0, 100);
}

/**
 * Server-side privacy-preserving geocoding via OpenStreetMap Nominatim.
 * Raw coordinates are immediately jittered and snapped to a Level-6 geohash before returning.
 */
export async function geocodeLocation(locationStr: string): Promise<GeocodedLocation | null> {
    const trimmed = locationStr.trim();
    if (!trimmed) return null;

    try {
        const nominatimUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&format=json&addressdetails=1&limit=1`;
        const res = await fetch(nominatimUrl, {
            method: "GET",
            headers: {
                "User-Agent": "APRP-GII-App/1.0",
            },
            signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(4000) : undefined,
        });

        if (!res.ok) return null;

        const data = (await res.json()) as NominatimResult[];
        if (!Array.isArray(data) || data.length === 0) return null;

        const rawLat = parseFloat(data[0].lat);
        const rawLon = parseFloat(data[0].lon);

        if (!Number.isFinite(rawLat) || !Number.isFinite(rawLon)) return null;

        const jitteredCoords: JitteredCoords = {
            lat: jitterCoordinate(rawLat, "lat"),
            lon: jitterCoordinate(rawLon, "lon"),
        };

        return {
            jitteredCoords,
            geohash: getGeohash(jitteredCoords.lat, jitteredCoords.lon, 6),
            coarseLocation: buildCoarseLocationLabel(data[0].address, trimmed),
        };
    } catch (error) {
        console.error("Geocoding error:", error);
        return null;
    }
}
