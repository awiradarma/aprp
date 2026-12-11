import { describe, it, expect, vi, afterEach } from "vitest";
import {
    buildCoarseLocationLabel,
    geocodeLocation,
    getGeohash,
    jitterCoordinate,
} from "@/lib/geo";

describe("geo utilities", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("jitterCoordinate offsets within [-0.01, 0.01] degrees", () => {
        for (let i = 0; i < 100; i++) {
            const base = 41.8781;
            const jittered = jitterCoordinate(base, "lat");
            expect(Math.abs(jittered - base)).toBeLessThanOrEqual(0.010001);
        }
    });

    it("jitterCoordinate clamps latitude to [-90, 90] and wraps longitude to [-180, 180]", () => {
        for (let i = 0; i < 50; i++) {
            expect(jitterCoordinate(90, "lat")).toBeLessThanOrEqual(90);
            expect(jitterCoordinate(-90, "lat")).toBeGreaterThanOrEqual(-90);
            const wrappedPos = jitterCoordinate(180, "lon");
            expect(wrappedPos).toBeGreaterThanOrEqual(-180);
            expect(wrappedPos).toBeLessThanOrEqual(180);
            const wrappedNeg = jitterCoordinate(-180, "lon");
            expect(wrappedNeg).toBeGreaterThanOrEqual(-180);
            expect(wrappedNeg).toBeLessThanOrEqual(180);
        }
    });

    it("getGeohash produces Level-6 geohash by default", () => {
        const hash = getGeohash(41.8781, -87.6298);
        expect(hash).toHaveLength(6);
        expect(hash).toBe("dp3wjz");
    });

    it("buildCoarseLocationLabel uses only coarse city/state/country fields and deduplicates", () => {
        expect(
            buildCoarseLocationLabel(
                { city: "Singapore", state: "Singapore", country: "Singapore" },
                "123 Secret St"
            )
        ).toBe("Singapore");

        expect(
            buildCoarseLocationLabel(
                { city: "Chicago", state: "Illinois", country: "United States" },
                "123 N Main St, Chicago"
            )
        ).toBe("Chicago, Illinois, United States");
    });

    it("geocodeLocation jitters coordinates, encodes level-6 geohash, and coarsens label", async () => {
        const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
            ok: true,
            json: async () => [
                {
                    lat: "35.6762",
                    lon: "139.6503",
                    address: { city: "Tokyo", country: "Japan" },
                },
            ],
        } as Response);

        const result = await geocodeLocation("1-1 Chiyoda, Tokyo");
        expect(fetchMock).toHaveBeenCalledOnce();
        expect(result).not.toBeNull();
        expect(result!.geohash).toHaveLength(6);
        expect(result!.coarseLocation).toBe("Tokyo, Japan");
        expect(Math.abs(result!.jitteredCoords.lat - 35.6762)).toBeLessThanOrEqual(0.010001);
        expect(Math.abs(result!.jitteredCoords.lon - 139.6503)).toBeLessThanOrEqual(0.010001);
    });

    it("geocodeLocation returns null on non-ok response or empty results", async () => {
        vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false } as Response);
        expect(await geocodeLocation("Nowhere")).toBeNull();
        expect(await geocodeLocation("   ")).toBeNull();
    });
});
