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
