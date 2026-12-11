const CACHE_NAME = 'praynow-v21';
const DYNAMIC_CACHE_NAME = 'praynow-dynamic-v21';
const MAX_DYNAMIC_ENTRIES = 60;
const ASSETS_TO_CACHE = [
    '/',
    '/manifest.json',
    '/icon-192x192.png',
    '/icon-512x512.png'
];

// Never cache private/sensitive routes or API endpoints in Cache Storage
const SENSITIVE_PATH_PREFIXES = ['/admin', '/dashboard', '/api/', '/recover'];

function isSensitiveUrl(url) {
    return SENSITIVE_PATH_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

async function trimDynamicCache(cache) {
    const keys = await cache.keys();
    if (keys.length > MAX_DYNAMIC_ENTRIES) {
        const excess = keys.length - MAX_DYNAMIC_ENTRIES;
        for (let i = 0; i < excess; i++) {
            await cache.delete(keys[i]);
        }
    }
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(ASSETS_TO_CACHE);
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.filter((key) => key !== CACHE_NAME && key !== DYNAMIC_CACHE_NAME)
                    .map((key) => caches.delete(key))
            );
        })
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    const requestUrl = new URL(event.request.url);
    if (requestUrl.origin !== self.location.origin) return;

    // Bypass cache entirely for sensitive/authenticated routes
    if (isSensitiveUrl(requestUrl)) {
        return;
    }

    event.respondWith(
        Promise.race([
            fetch(event.request),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Network timeout')), 4000))
        ])
            .then((networkResponse) => {
                // Only cache successful 2xx responses and never cache Next.js prefetch payloads
                if (
                    networkResponse &&
                    networkResponse.ok &&
                    networkResponse.type === 'basic' &&
                    event.request.headers.get('Next-Router-Prefetch') !== '1'
                ) {
                    const responseToCache = networkResponse.clone();
                    caches.open(DYNAMIC_CACHE_NAME).then(async (cache) => {
                        await cache.put(event.request, responseToCache);
                        await trimDynamicCache(cache);
                    });
                }
                return networkResponse;
            })
            .catch(async () => {
                const exactMatch = await caches.match(event.request, { ignoreVary: true });
                if (exactMatch) {
                    return exactMatch;
                }

                const dynamicCache = await caches.open(DYNAMIC_CACHE_NAME);
                const cachedResponses = await dynamicCache.matchAll(event.request, { ignoreSearch: true });

                if (cachedResponses && cachedResponses.length > 0) {
                    const isRscRequest = event.request.headers.get('RSC') === '1';

                    for (const response of cachedResponses) {
                        const contentType = response.headers.get('content-type') || '';

                        if (isRscRequest && contentType.includes('text/x-component')) {
                            return response;
                        }
                        if (event.request.mode === 'navigate' && contentType.includes('text/html')) {
                            return response;
                        }
                    }

                    return cachedResponses[0];
                }

                if (event.request.headers.get('RSC') === '1') {
                    return new Response('Offline', { status: 504, statusText: 'Offline' });
                }

                if (event.request.mode === 'navigate') {
                    return new Response(`
                        <!DOCTYPE html>
                        <html lang="en">
                        <head>
                            <meta charset="UTF-8">
                            <meta name="viewport" content="width=device-width, initial-scale=1.0">
                            <title>Offline - PrayNow</title>
                            <style>
                                body { font-family: system-ui, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #f8fafc; color: #334155; }
                                h1 { margin-bottom: 8px; font-weight: 900; }
                                p { margin-bottom: 24px; color: #64748b; text-align: center; padding: 0 20px; line-height: 1.5; }
                                button { background: #2563eb; color: white; border: none; padding: 12px 24px; border-radius: 9999px; font-weight: bold; font-size: 16px; cursor: pointer; box-shadow: 0 4px 6px rgba(37, 99, 235, 0.2); }
                            </style>
                        </head>
                        <body>
                            <span style="font-size: 64px; margin-bottom: 16px;">☁️</span>
                            <h1>You are offline</h1>
                            <p>This page wasn't saved fully to your device. Please reconnect to the internet to view it.</p>
                            <button onclick="window.location.href='/'">Go to Home Screen</button>
                        </body>
                        </html>
                    `, { headers: { 'Content-Type': 'text/html' } });
                }

                return Response.error();
            })
    );
});
