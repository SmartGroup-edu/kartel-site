export const dynamic = "force-static";

const VERSION =
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? `dev-${Date.now()}`;

const SW_CONTENT = `// KARTEL Service Worker — Offline-first caching
const CACHE_NAME = "kartel-${VERSION}";
// No raw crest files here (bus 181 M6): the pages show the crest through /_next/image, so pre-caching the 180 KB JPEG and
// the 112 KB WebP was a second crest download on every first visit.
const STATIC_ASSETS = [
  "/",
  "/icon.svg",
  "/manifest.json",
];

// Install — pre-cache static assets
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// Activate — clean old caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  // No clients.claim() (bus 181 M6): the page that installed the worker stays uncontrolled, so in WebKit its later
  // copy of the crest (the explorer) comes from the memory cache instead of a second download through the worker.
});

// Fetch — network-first for pages, cache-first for assets
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle same-origin
  if (url.origin !== self.location.origin) return;

  // bus 183 U3: the family cabinet and the API are never cached — a page with a family member's day must not stay in
  // Cache Storage on a shared phone or tablet (the cabinet is now installable as an app). Straight to the network.
  if (/^\\/(en|ru)\\/family(\\/|$)/.test(url.pathname) || url.pathname.startsWith("/api/")) return;

  // HTML pages: network-first
  if (request.mode === "navigate" || request.headers.get("accept")?.includes("text/html")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match("/")))
    );
    return;
  }

  // Static assets: cache-first
  if (
    url.pathname.match(/\\.(jpeg|webp|png|svg|ico|js|css|woff2?)$/) ||
    url.pathname.startsWith("/_next/static/") ||
    // the optimised public crest only (bus 181 M6) — never a cabinet image: WebKit re-downloads it on every visit through
    // the worker otherwise; the cache is per deploy (CACHE_NAME), so a new crest arrives with the next release
    (url.pathname === "/_next/image" && url.searchParams.get("url") === "/crest.jpeg")
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (!response.ok) return response;
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            return response;
          })
      )
    );
    return;
  }
});

// bus 183 U3 — screen notifications. The message is encrypted end to end (RFC 8291): only this browser can read it.
// It carries a title, a line of text, a cabinet path and (bus 184) its delivery id; nothing else is trusted from it.
// bus 184: a Пульт item path carries the agent's id (letters, digits, . _ -), never a segment of dots.
const SAFE_PATH = /^\\/(en|ru)\\/family(\\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99})*$/;
const DELIVERY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch { m = {}; }
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const title = str(m.title, 120) || "KARTEL";
  const url = typeof m.url === "string" && SAFE_PATH.test(m.url) ? m.url : "/ru/family/os";
  // A browser must show something for every push (userVisibleOnly), even when the text could not be read.
  event.waitUntil(self.registration.showNotification(title, {
    // bus 184: the family crest (R0 rule: never the letter K) — the app icon, and a white-on-clear badge for Android
    body: str(m.body, 240), tag: str(m.tag, 64) || undefined, icon: "/crest-icon-192.png", badge: "/crest-badge-96.png",
    lang: url.startsWith("/en") ? "en" : "ru", data: { url, id: typeof m.id === "string" && DELIVERY_ID.test(m.id) ? m.id : null },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data && SAFE_PATH.test(event.notification.data.url) ? event.notification.data.url : "/ru/family/os";
  const id = event.notification.data && DELIVERY_ID.test(event.notification.data.id || "") ? event.notification.data.id : null;
  // bus 184 § A 5: tell the service it was opened (the 2-hour letter is for messages nobody opened). The signed-in
  // session cookie goes with it; without one it is refused, and opening the Пульт page records it instead.
  if (id) event.waitUntil(fetch("/api/family-os/push/opened", { method: "POST", credentials: "same-origin", keepalive: true,
    headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null));
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) if (new URL(c.url).origin === self.location.origin && "focus" in c) { await c.focus(); return c.navigate ? c.navigate(path) : null; }
    return self.clients.openWindow(path);
  })());
});
// The browser renewed the subscription: hand the new one to the cabinet (signed-in session cookie; the service checks).
self.addEventListener("pushsubscriptionchange", (event) => {
  const old = event.oldSubscription, key = old && old.options && old.options.applicationServerKey;
  if (!key) return;
  event.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).then((sub) => {
    const k = btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
    return fetch("/api/family-os/push/subscribe", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), key: k, ua: navigator.userAgent }) });
  }).catch(() => null));
});
`;

export function GET() {
  return new Response(SW_CONTENT, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Service-Worker-Allowed": "/",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
