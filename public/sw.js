// Offline use: app and repeater lists come from the browser cache after the first visit.
// - Program files (assets/ with a hash in the name): loaded once, then from the cache.
// - Page and data (index.html, data/*.json, version.json): from the network first, from the cache when offline.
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

/** Stores all program files of the current release and removes those of older ones (list: version.json). */
async function syncAssets() {
  const res = await fetch('./version.json', { cache: 'no-store' });
  if (!res.ok) return;
  const { assets } = await res.json();
  if (!Array.isArray(assets) || !assets.length) return;
  const wanted = new Set(assets.map((a) => new URL(a, self.registration.scope).href));
  const cache = await caches.open(CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url));
  await cache.addAll([...wanted].filter((u) => !have.has(u)));
  await Promise.all([...have].filter((u) => u.includes('/assets/') && !wanted.has(u)).map((u) => cache.delete(u)));
}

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

  if (req.mode === 'navigate') e.waitUntil(syncAssets().catch(() => { /* offline: keep what is there */ }));

  e.respondWith(
    fetch(req.url, { cache: req.cache === 'no-store' ? 'no-store' : 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit ?? caches.match('./index.html')).then((hit) => hit ?? Response.error())),
  );
});
