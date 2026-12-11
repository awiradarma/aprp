"use client";
import React, { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { IntercessionLocation } from "@/app/actions/intercessions";

interface Props {
    locations: IntercessionLocation[];
}

function createIntercessionPopupContent(locationString: string | null): HTMLElement {
    const container = document.createElement("div");
    container.style.padding = "6px";
    container.style.fontSize = "12px";
    container.style.color = "#374151";
    container.textContent = `🙏 Prayed from ${locationString ?? "unknown location"}`;
    return container;
}

export default function IntercessionMap({ locations }: Props) {
    const mapContainer = useRef<HTMLDivElement>(null);
    const map = useRef<maplibregl.Map | null>(null);
    const markerInstances = useRef<maplibregl.Marker[]>([]);

    const apiKey = process.env.NEXT_PUBLIC_AWS_LOCATION_API_KEY;
    const mapName = process.env.NEXT_PUBLIC_AWS_LOCATION_MAP_NAME;
    const region = process.env.NEXT_PUBLIC_AWS_LOCATION_REGION;
    const isMapConfigured = Boolean(apiKey && mapName && region);

    useEffect(() => {
        if (!isMapConfigured || !mapContainer.current || locations.length === 0) return;

        const instance = new maplibregl.Map({
            container: mapContainer.current,
            style: `https://maps.geo.${region}.amazonaws.com/maps/v0/maps/${mapName}/style-descriptor?key=${apiKey}`,
            center: [0, 20],
            zoom: 1.2,
        });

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
    }, [apiKey, isMapConfigured, mapName, region, locations.length]);

    useEffect(() => {
        const instance = map.current;
        if (!instance || locations.length === 0) return;

        const syncMarkers = () => {
            markerInstances.current.forEach((m) => m.remove());
            markerInstances.current = [];

            locations.forEach((loc) => {
                const el = document.createElement("div");
                el.style.cssText = `
                    width: 12px; height: 12px;
                    border-radius: 50%;
                    background-color: #f59e0b;
                    border: 2px solid white;
                    box-shadow: 0 1px 4px rgba(0,0,0,0.4);
                    cursor: pointer;
                    transition: transform 0.2s;
                `;
                el.addEventListener("mouseenter", () => {
                    el.style.transform = "scale(1.6)";
                });
                el.addEventListener("mouseleave", () => {
                    el.style.transform = "scale(1)";
                });

                // Use setDOMContent + textContent to prevent Stored XSS
                const popup = new maplibregl.Popup({ offset: 20 }).setDOMContent(
                    createIntercessionPopupContent(loc.locationString)
                );

                const created = new maplibregl.Marker({ element: el })
                    .setLngLat([loc.lon, loc.lat])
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
    }, [locations]);

    if (locations.length === 0) return null;

    return (
        <div style={{ marginTop: "16px" }}>
            <p
                style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "#6b7280",
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                    marginBottom: "8px",
                }}
            >
                🌍 {locations.length} Intercessor{locations.length !== 1 ? "s" : ""} from around the world
            </p>
            <div
                style={{
                    position: "relative",
                    width: "100%",
                    height: "220px",
                    borderRadius: "12px",
                    overflow: "hidden",
                    border: "1px solid #e5e7eb",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
                }}
            >
                <div ref={mapContainer} style={{ position: "absolute", inset: 0 }} />
            </div>
        </div>
    );
}
