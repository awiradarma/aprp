"use client";

import { useEffect } from "react";

export default function PWARegistration() {
    useEffect(() => {
        const registerSw = () => {
            navigator.serviceWorker.register("/sw.js").catch((registrationError: unknown) => {
                console.error("SW registration failed:", registrationError);
            });
        };

        if ("serviceWorker" in navigator && window.location.hostname !== "localhost") {
            if (document.readyState === "complete") {
                registerSw();
            } else {
                window.addEventListener("load", registerSw);
            }
        }

        if ("clearAppBadge" in navigator && typeof navigator.clearAppBadge === "function") {
            navigator.clearAppBadge().catch((err: unknown) => console.error(err));
        }

        return () => {
            window.removeEventListener("load", registerSw);
        };
    }, []);

    return null;
}
