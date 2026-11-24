/* PulseCRM Service Worker - offline-first PWA (v2)
 * - Static assets: cache-first
 * - API GETs: network-first, cached for offline peek
 *   EXCEPT /api/settings (contains SMTP creds + API keys - never cached)
 * - Pages: network-first with offline fallback to the cached shell
 * - Update lifecycle: new SW waits, notifies open tabs, activates only
 *   when the user accepts the reload (SKIP_WAITING message)
 */
const VERSION = "v2";
const CACHE = `pulsecrm-${VERSION}`;
const RUNTIME = `pulsecrm-runtime-${VERSION}`;

const PRECACHE = [
  "/",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/favicon.png",
  "/apple-touch-icon.png",
];

/* URLs that must never be read from or written to cache (secrets / volatile) */
const NEVER_CACHE = ["/api/settings"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(async () => {
        // Tell open tabs an update is installed and waiting for their OK
        const clients = await self.clients.matchAll({ type: "window" });
        for (const client of clients) {
          client.postMessage({ type: "SW_UPDATE_READY" });
        }
      })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  const offlineJson = (body) =>
    new Response(JSON.stringify(body), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });

  // API requests: network-first, cache successful GETs for offline peek
  if (url.pathname.startsWith("/api/")) {
    if (NEVER_CACHE.includes(url.pathname)) {
      // Sensitive endpoint: network only, never cached
      event.respondWith(fetch(request).catch(() => offlineJson({ error: "offline" })));
      return;
    }
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok && !url.searchParams.has("meta")) {
            const clone = res.clone();
            caches.open(RUNTIME).then((cache) => cache.put(request, clone));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || offlineJson({ error: "offline" }))
        )
    );
    return;
  }

  // Static assets: cache-first
  if (url.pathname.startsWith("/_next/static") || /\.(png|svg|jpg|jpeg|webp|ico|woff2?)$/.test(url.pathname) || url.pathname.startsWith("/uploads/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const clone = res.clone();
              caches.open(CACHE).then((cache) => cache.put(request, clone));
            }
            return res;
          })
      )
    );
    return;
  }

  // Pages (navigations + everything else): network-first, offline fallback to shell
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok && request.mode === "navigate") {
          const clone = res.clone();
          caches.open(RUNTIME).then((cache) => cache.put(request, clone));
        }
        return res;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match("/")))
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (event.data && event.data.type === "SHOW_NOTIFICATION") {
    const { title, body } = event.data;
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: "pulsecrm-reminder",
    });
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow("/");
    })
  );
});
