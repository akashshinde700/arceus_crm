/* Arceus CRM Service Worker - installable PWA with a SAFE offline mode (v5)
 * - Static build assets + icons: cache-first (no customer data in them)
 * - API: network-only. CRM data (leads, chats, team) is NEVER written to
 *   Cache Storage - it would outlive logout on shared phones/PCs. Offline,
 *   API calls answer 503 {error:"offline"} so the UI shows a real error
 *   instead of stale or someone else's data.
 * - /uploads (customer media): network-only for the same reason
 * - Pages: network-first; offline falls back to the cached shell or
 *   /offline.html
 * - CLEAR_DATA message (sent on logout) drops the runtime cache
 * - Update lifecycle: new SW waits, notifies open tabs, activates only
 *   when the user accepts the reload (SKIP_WAITING message)
 */
const VERSION = "v5"; // bump on every SW change - activate() deletes older caches
const CACHE = `arceus-crm-${VERSION}`;
const RUNTIME = `arceus-crm-runtime-${VERSION}`;

// "/" is NOT precached: it needs a session, so at install time it would
// cache the login redirect. The shell is cached on first real navigation.
const PRECACHE = [
  "/offline.html",
  "/manifest.json",
  "/icon-96.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/favicon.png",
  "/apple-touch-icon.png",
];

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

  // API + customer media: network only, never cached (see header)
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/uploads/")) {
    event.respondWith(fetch(request).catch(() => offlineJson({ error: "offline" })));
    return;
  }

  // Static assets: cache-first
  if (
    url.pathname.startsWith("/_next/static") ||
    /\.(png|svg|jpg|jpeg|webp|ico|woff2?)$/.test(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.status === 200) {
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
        if (res.status === 200 && request.mode === "navigate") {
          const clone = res.clone();
          caches.open(RUNTIME).then((cache) => cache.put(request, clone));
        }
        return res;
      })
      .catch(() =>
        caches
          .match(request)
          .then((cached) => cached || (request.mode === "navigate" ? caches.match("/offline.html") : undefined))
          .then((res) => res || offlineJson({ error: "offline" }))
      )
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (event.data && event.data.type === "CLEAR_DATA") {
    // logout: forget cached pages of the previous user
    event.waitUntil(caches.delete(RUNTIME));
  }
  if (event.data && event.data.type === "SHOW_NOTIFICATION") {
    const { title, body, url } = event.data;
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: "arceus-crm-reminder",
      data: { url: url || "/?view=followups" },
    });
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          if ("navigate" in client && targetUrl) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
