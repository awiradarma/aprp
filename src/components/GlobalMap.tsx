"use client";
import React, { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { fetchMapPrayers, type MapPrayerMarker } from "@/app/actions/map";

function createMarkerPopupContent(marker: MapPrayerMarker): HTMLElement {
    const container = document.createElement("div");
    container.style.padding = "8px";
    container.style.maxWidth = "200px";

    const quote = document.createElement("p");
    quote.style.fontSize = "13px";
    quote.style.fontStyle = "italic";
    quote.style.color = "#1f2937";
    quote.textContent = `"${marker.text}"`;

    const link = document.createElement("a");
    link.href = `/p/${encodeURIComponent(marker.id)}`;
    link.style.color = "#2563eb";
    link.style.fontSize = "11px";
    link.style.fontWeight = "bold";
    link.style.display = "inline-block";
    link.style.marginTop = "6px";
    link.textContent = "Join in Prayer →";

    container.appendChild(quote);
    container.appendChild(link);
    return container;
}

const GlobalMap = () => {
    const mapContainer = useRef<HTMLDivElement>(null);
    const map = useRef<maplibregl.Map | null>(null);
    const markerInstances = useRef<maplibregl.Marker[]>([]);
    const [markers, setMarkers] = useState<MapPrayerMarker[]>([]);

    const apiKey = process.env.NEXT_PUBLIC_AWS_LOCATION_API_KEY;
    const mapName = process.env.NEXT_PUBLIC_AWS_LOCATION_MAP_NAME;
    const region = process.env.NEXT_PUBLIC_AWS_LOCATION_REGION;
    const isMapConfigured = Boolean(apiKey && mapName && region);

    useEffect(() => {
        let cancelled = false;
        fetchMapPrayers().then((data) => {
            if (!cancelled) setMarkers(data);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (!isMapConfigured || !mapContainer.current) return;

        const instance = new maplibregl.Map({
            container: mapContainer.current,
            style: `https://maps.geo.${region}.amazonaws.com/maps/v0/maps/${mapName}/style-descriptor?key=${apiKey}`,
            center: [0, 20],
            zoom: 1.5,
        });

        instance.addControl(new maplibregl.NavigationControl(), "top-right");
        instance.on("load", () => {
            instance.resize();
        });

        map.current = instance;

        return () => {
            markerInstances.current.forEach((m) => m.remove());
            markerInstances.current = [];
            instance.remove();
            map.current = null;
        };
    }, [apiKey, isMapConfigured, mapName, region]);

    useEffect(() => {
        const instance = map.current;
        if (!instance) return;

        const syncMarkers = () => {
            markerInstances.current.forEach((m) => m.remove());
            markerInstances.current = [];

            markers.forEach((marker) => {
                const el = document.createElement("div");
                el.style.cssText = `
                    width: 14px; height: 14px;
                    border-radius: 50%;
                    background-color: #2563eb;
                    border: 2px solid white;
                    box-shadow: 0 2px 6px rgba(0,0,0,0.4);
                    cursor: pointer;
                    transition: transform 0.2s;
                `;
                el.addEventListener("mouseenter", () => {
                    el.style.transform = "scale(1.5)";
                });
                el.addEventListener("mouseleave", () => {
                    el.style.transform = "scale(1)";
                });

                // Use setDOMContent + textContent to prevent Stored XSS
                const popup = new maplibregl.Popup({ offset: 25 }).setDOMContent(
                    createMarkerPopupContent(marker)
                );

                const created = new maplibregl.Marker({ element: el })
                    .setLngLat([marker.lon, marker.lat])
                    .setPopup(popup)
                    .addTo(instance);

                markerInstances.current.push(created);
            });
        };

        if (instance.loaded()) {
            syncMarkers();
        } else {
            instance.once("load", syncMarkers);
        }

        return () => {
            instance.off("load", syncMarkers);
        };
    }, [markers]);

    return (
        <div
            style={{
                position: "relative",
                width: "100%",
                height: "500px",
                borderRadius: "16px",
                overflow: "hidden",
                boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                border: "1px solid #e5e7eb",
            }}
        >
            {isMapConfigured ? (
                <div ref={mapContainer} style={{ position: "absolute", inset: 0 }} />
            ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-blue-50 text-blue-900 p-6 text-center">
                    <span className="text-4xl mb-2">🌍</span>
                    <p className="font-bold text-sm">Global Prayer Map</p>
                    <p className="text-xs text-blue-700/70 mt-1">
                        {markers.length} active regions praying around the world
                    </p>
                </div>
            )}
            <div
                style={{
                    position: "absolute",
                    top: 16,
                    left: 16,
                    background: "rgba(255,255,255,0.9)",
                    backdropFilter: "blur(8px)",
                    padding: "8px 16px",
                    borderRadius: "8px",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
                    zIndex: 10,
                    pointerEvents: "none",
                }}
            >
                <h3 style={{ fontSize: "13px", fontWeight: 700, color: "#111827", margin: 0 }}>
                    Global Presence
                </h3>
                <p style={{ fontSize: "11px", color: "#2563eb", fontWeight: 600, margin: 0 }}>
                    {markers.length} Active Regions
                </p>
            </div>
        </div>
    );
};

export default GlobalMap;
