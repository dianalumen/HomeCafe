// homecafe service worker: network first for the app's own files, cache only as an offline
// fallback, so a new deploy shows up on the next load. Supabase, the CDN and fonts (other
// origins) are never cached. Bump CACHE whenever SHELL changes.
//
// HomeCafe shares an origin (dianalumen.github.io) with other apps, and cache storage is per
// origin: this worker only ever touches caches that start with PREFIX. The reverse is not true
// (Kitchen's worker deletes foreign caches, DISCREPANCIES D-11), so the cache can vanish; the
// fetch handler rebuilds it and, with an empty cache, shows OFFLINE_HTML instead of a browser error.
const PREFIX = "homecafe-";
const CACHE = PREFIX + "v1";
// Core files only. Role screens (js/barista/*, js/guest/*) enter the cache the first time they
// are loaded, so adding a screen never requires touching this list.
const SHELL = [
  "./", "./index.html", "./styles.css", "./app.js", "./manifest.webmanifest",
  "./i18n/pl.js",
  "./js/i18n.js", "./js/ui.js", "./js/state.js", "./js/backend.js", "./js/demo.js", "./js/gates.js",
  "./js/shared/router.js", "./js/shared/nav.js", "./js/shared/screen.js",
  "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png",
  "./icons/maskable-512.png", "./icons/apple-touch-icon.png"
];

const OFFLINE_HTML =
  '<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>HomeCafe</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#2B3FB0;color:#F4EFE6;font-family:system-ui,sans-serif;text-align:center;padding:24px">' +
  '<div><h1 style="font-size:28px;margin:0 0 8px">Brak połączenia</h1><p style="margin:0 0 20px;opacity:.85">Odśwież, gdy wróci internet.</p>' +
  '<a href="./?demo" style="color:#F4EFE6">Zobacz podgląd</a></div></body></html>';

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      // Only our own old versions. Never touch another app's caches.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // config.js holds the project URL and key; always fresh, cached only as a fallback like the rest.
  e.respondWith(
    fetch(e.request, { cache: "no-cache" }) // revalidate: GitHub Pages' 10 min max-age must not hide a new deploy
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })
        .then((r) => r || (e.request.mode === "navigate" ? caches.match("./index.html") : undefined))
        .then((r) => r || (e.request.mode === "navigate"
          ? new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } })
          : Response.error())))
  );
});
