const CACHE = "studyflow-shell-v1.5.0";
const PUBLIC = [
  "/offline.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png",
  "/style.css", "/app.js", "/ui.js", "/scheduler.mjs",
  "/vendor/bootstrap.min.css", "/vendor/chart.umd.js", "/vendor/fullcalendar.min.js"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PUBLIC)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith("studyflow-shell-") && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
    return;
  }
  if (!PUBLIC.includes(url.pathname) || url.search) return;
  event.respondWith(caches.open(CACHE).then(async cache =>
    (await cache.match(request)) || fetch(request).then(response => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
  ));
});
