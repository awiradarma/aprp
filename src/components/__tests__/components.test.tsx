import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";

// Mock MapLibre GL to capture setDOMContent & setHTML calls and verify XSS safety + unmount cleanup
const mockRemoveMap = vi.fn();
const mockSetDOMContent = vi.fn().mockReturnThis();
const mockSetHTML = vi.fn().mockReturnThis();
const mockMarkerRemove = vi.fn();

vi.mock("maplibre-gl", () => {
    class MockPopup {
        setDOMContent = mockSetDOMContent;
        setHTML = mockSetHTML;
    }
    class MockMarker {
        setLngLat() {
            return this;
        }
        setPopup() {
            return this;
        }
        addTo() {
            return this;
        }
        remove = mockMarkerRemove;
    }
    class MockMap {
        addControl = vi.fn();
        resize = vi.fn();
        remove = mockRemoveMap;
        loaded = () => true;
        on = vi.fn();
        once = vi.fn();
        off = vi.fn();
    }
    return {
        default: {
            Map: MockMap,
            Popup: MockPopup,
            Marker: MockMarker,
            NavigationControl: class {},
        },
    };
});

vi.mock("@/app/actions/map", () => ({
    fetchMapPrayers: vi.fn(async () => [
        {
            id: "xss-1",
            geohash: "dp3wj2",
            lat: 41.87,
            lon: -87.62,
            text: '<img src=x onerror=alert(1)> Pray for safety',
        },
    ]),
}));

vi.mock("@/app/actions/prayer", () => ({
    submitPrayerAction: vi.fn(async () => ({ error: "rateLimited" })),
    addFollowUpAction: vi.fn(async () => ({ success: true })),
}));

vi.mock("@/app/actions/recovery", () => ({
    recoverSessionAction: vi.fn(async () => ({ error: "recoveryNotFound" })),
}));

import GlobalMap from "@/components/GlobalMap";
import IntercessionMap from "@/components/IntercessionMap";
import OfflineIndicator from "@/components/OfflineIndicator";
import PrintButton from "@/components/PrintButton";
import JournalTimeline from "@/components/JournalTimeline";
import PrayerFeed, { timeAgo } from "@/components/PrayerFeed";
import PrayerForm from "@/components/PrayerForm";
import RecoverForm from "@/components/RecoverForm";
import ShareButton from "@/components/ShareButton";
import { getTranslations } from "@/lib/i18n";

describe("UI Components & XSS Defenses", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.NEXT_PUBLIC_AWS_LOCATION_API_KEY = "test-key";
        process.env.NEXT_PUBLIC_AWS_LOCATION_MAP_NAME = "test-map";
        process.env.NEXT_PUBLIC_AWS_LOCATION_REGION = "us-east-1";
    });

    it("GlobalMap renders marker popups via setDOMContent (never setHTML) preventing Stored XSS and cleans up on unmount", async () => {
        const { unmount } = render(<GlobalMap />);

        await waitFor(() => {
            expect(mockSetDOMContent).toHaveBeenCalled();
        });

        expect(mockSetHTML).not.toHaveBeenCalled();
        const popupEl = mockSetDOMContent.mock.calls[0][0] as HTMLElement;
        expect(popupEl.querySelector("img")).toBeNull();
        expect(popupEl.querySelector("script")).toBeNull();
        expect(popupEl.textContent).toContain("<img src=x onerror=alert(1)>");

        unmount();
        expect(mockRemoveMap).toHaveBeenCalledOnce();
    });

    it("IntercessionMap renders intercessor locations via setDOMContent preventing Stored XSS and cleans up on unmount", () => {
        const { unmount } = render(
            <IntercessionMap
                locations={[
                    {
                        lat: 51.5,
                        lon: -0.1,
                        locationString: '<script>alert("xss")</script>London',
                    },
                ]}
            />
        );

        expect(mockSetHTML).not.toHaveBeenCalled();
        expect(mockSetDOMContent).toHaveBeenCalledOnce();
        const popupEl = mockSetDOMContent.mock.calls[0][0] as HTMLElement;
        expect(popupEl.querySelector("script")).toBeNull();
        expect(popupEl.textContent).toContain('<script>alert("xss")</script>London');

        unmount();
        expect(mockRemoveMap).toHaveBeenCalledOnce();
    });

    it("OfflineIndicator reacts to online/offline events", () => {
        Object.defineProperty(window.navigator, "onLine", {
            configurable: true,
            value: true,
        });
        render(<OfflineIndicator />);
        expect(screen.queryByText("Working Offline")).not.toBeInTheDocument();

        Object.defineProperty(window.navigator, "onLine", {
            configurable: true,
            value: false,
        });
        fireEvent(window, new Event("offline"));
        expect(screen.getByText("Working Offline")).toBeInTheDocument();

        Object.defineProperty(window.navigator, "onLine", {
            configurable: true,
            value: true,
        });
        fireEvent(window, new Event("online"));
        expect(screen.queryByText("Working Offline")).not.toBeInTheDocument();
    });

    it("PrintButton triggers window.print on click", () => {
        const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
        render(<PrintButton />);
        fireEvent.click(screen.getByRole("button", { name: "Print or Save as PDF" }));
        expect(printSpy).toHaveBeenCalledOnce();
    });

    it("JournalTimeline sorts newest-first without mutating props", () => {
        const t = getTranslations("en");
        const followUps = [
            { id: "older", text: "First note", createdAt: "2026-01-01T00:00:00Z", type: "update" as const },
            { id: "newer", text: "Second note", createdAt: "2026-01-05T00:00:00Z", type: "update" as const },
        ];
        const originalOrder = followUps.map((f) => f.id);

        render(<JournalTimeline prayerId="p1" followUps={followUps} t={t} lang="en" />);

        // Original prop array must NOT be mutated
        expect(followUps.map((f) => f.id)).toEqual(originalOrder);

        const items = screen.getAllByText(/note/);
        expect(items[0].textContent).toContain("Second note");
        expect(items[1].textContent).toContain("First note");
    });

    it("PrayerFeed renders empty state, cards, and formats timeAgo buckets", () => {
        const t = getTranslations("en");
        expect(timeAgo(new Date().toISOString(), t.discover)).toBe(t.discover.justNow);
        expect(timeAgo(new Date(Date.now() - 5 * 60_000).toISOString(), t.discover)).toBe("5m ago");
        expect(timeAgo(new Date(Date.now() - 3 * 3600_000).toISOString(), t.discover)).toBe("3h ago");
        expect(timeAgo(new Date(Date.now() - 2 * 86400_000).toISOString(), t.discover)).toBe("2d ago");

        const { unmount } = render(
            <PrayerFeed initialPrayers={[]} initialCursor={null} totalShown={0} t={t} />
        );
        expect(screen.getByText(t.discover.noPrayers)).toBeInTheDocument();
        unmount();

        render(
            <PrayerFeed
                initialPrayers={[
                    {
                        id: "p-1",
                        text: "Pray for global peace",
                        prayedCount: 7,
                        locationString: "Tokyo, Japan",
                        geohash: "xn76ur",
                        createdAt: new Date().toISOString(),
                    },
                ]}
                initialCursor={null}
                totalShown={1}
                t={t}
            />
        );
        expect(screen.getByText(/Pray for global peace/)).toBeInTheDocument();
        expect(screen.getByText("Tokyo, Japan")).toBeInTheDocument();
    });

    it("PrayerForm and RecoverForm render required controls", () => {
        const t = getTranslations("en");
        render(<PrayerForm t={t} />);
        expect(screen.getByLabelText(t.home.prayerLabel)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: t.home.submit })).toBeInTheDocument();

        render(<RecoverForm t={t} />);
        expect(screen.getByLabelText(t.recover.prayerKey)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: t.recover.button })).toBeInTheDocument();
    });

    it("ShareButton copies URL to clipboard when Web Share API is unavailable", async () => {
        const t = getTranslations("en");
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { writeText },
        });

        render(<ShareButton id="abc123" t={t} />);
        fireEvent.click(screen.getByRole("button", { name: t.prayer.shareUrl }));

        await waitFor(() => {
            expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/p/abc123"));
            expect(screen.getByText(t.prayer.shareCopied)).toBeInTheDocument();
        });
    });
});
