/* Offline shell for the app. Network first (so updates arrive right away), cache as a fallback.
   Recorded audio (audio/*.mp3) never changes once made, so it is served from its own cache first and kept across updates.
   Never touches /api/ (Claude correction) or Cloudflare Access paths, and never caches non-GET or failed responses. */
const CACHE = "oxford-cards-v5", AUDIO = "oxford-audio-v1";
const SHELL = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== AUDIO).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin || u.pathname.includes("/api/") || u.pathname.startsWith("/cdn-cgi/")) return;
  if (//audio/[0-9a-z]{7}-[fm].mp3$/.test(u.pathname)) {
    e.respondWith(caches.open(AUDIO).then(c => c.match(r).then(m => m || fetch(r).then(res => { if (res.ok && res.type === "basic") c.put(r, res.clone()).catch(() => {}); return res; }))).catch(() => fetch(r)));
    return;
  }
  e.respondWith(fetch(r).then(res => {
    if (res.ok && res.type === "basic") { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)).catch(() => {}); }
    return res;
  }).catch(() => caches.match(r).then(m => m || (r.mode === "navigate" ? caches.match("index.html") : undefined)).then(m => m || Response.error())));
});
