// Offline-Betrieb: App und Repeaterlisten nach dem ersten Besuch aus dem Browser-Speicher.
// - Programmdateien (assets/ mit Hash im Namen): einmal laden, danach aus dem Speicher.
// - Seite und Daten (index.html, data/*.json, version.json): zuerst aus dem Netz, ohne Netz aus dem Speicher.
//   Online is always asked from the server (no-cache), so a new version is not hidden by the browser's HTTP cache.
const CACHE = 'anyway-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.includes('/assets/')) {
    e.respondWith(
      caches.match(req).then((hit) => hit ?? fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  e.respondWith(
    fetch(req.url, { cache: req.cache === 'no-store' ? 'no-store' : 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit ?? caches.match('./index.html')).then((hit) => hit ?? Response.error())),
  );
});
