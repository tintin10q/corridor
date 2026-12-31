// Makes the game work offline in local mode: every request goes to the network first,
// and the last good answer is kept in a cache for when the network is gone.
// Online play needs the server anyway, so the socket (/ws) and the QR code are left alone.

const CACHE = "corridor-v1";
const APP_FILES = [
  "/",
  "/page.js",
  "/local-room.js",
  "/games/corridor/board.js",
  "/games/corridor/board.css",
  "/manifest.webmanifest",
  "/icons/logo.svg",
  "/icons/favicon.ico",
  "/icons/apple-touch-icon-180x180.png",
  "/icons/pwa-192x192.png",
  "/icons/pwa-512x512.png",
  "/icons/maskable-icon-512x512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const deleteOldCaches = caches.keys().then((names) =>
    Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))));
  event.waitUntil(deleteOldCaches.then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const isOwnFile = url.origin === location.origin && event.request.method === "GET";
  const isServerOnly = url.pathname === "/ws" || url.pathname === "/qr.svg";
  if (!isOwnFile || isServerOnly) return;
  event.respondWith(networkFirst(event.request));
});

async function networkFirst(request) {
  // "/?room=ABCD" is the same page as "/", so files are kept under their path alone.
  const key = new URL(request.url).pathname;
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(key, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(key);
    if (cached) return cached;
    throw error;
  }
}
