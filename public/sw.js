// CHOPSHOP service worker — caches the ffmpeg.wasm core so the
// 31MB download is only paid once per device and the editor works offline.

const VERSION = "v2";
const CORE_CACHE = `dorkedit-ffmpeg-core-${VERSION}`;
const APP_CACHE = `dorkedit-app-${VERSION}`;


const CORE_HOST = "unpkg.com";
const CORE_PATH = "/@ffmpeg/";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(APP_CACHE));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => (k.startsWith("dorkedit-") || k.startsWith("chopshop-")) && k !== CORE_CACHE && k !== APP_CACHE)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Cache-first for ffmpeg core (huge & immutable per version)
  if (url.hostname === CORE_HOST && url.pathname.includes(CORE_PATH)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CORE_CACHE);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone()).catch(() => {});
        return res;
      })(),
    );
    return;
  }

  // Stale-while-revalidate for same-origin static assets
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(APP_CACHE);
        const hit = await cache.match(req);
        const network = fetch(req)
          .then((res) => {
            if (res.ok) cache.put(req, res.clone()).catch(() => {});
            return res;
          })
          .catch(() => hit);
        return hit || network;
      })(),
    );
  }
});
