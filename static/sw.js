// HTA LAB offline helper. Installed only when someone presses "Save for offline". Network first; the saved copy is
// used only when there is no connection (e.g. on a flight). Only this site's own files, only GET.
const C = 'hta-offline-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  const list = e.data && e.data.cache; if (!Array.isArray(list)) return;
  e.waitUntil(caches.open(C).then((c) => Promise.all(list.map((u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? c.put(u, r) : null)).catch(() => null))))
    .then((r) => e.source && e.source.postMessage({ saved: r.filter((x) => x !== null).length, of: list.length })));
});
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(fetch(r).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(C).then((c) => c.match(r, { ignoreSearch: true }).then((m) => { if (m) c.put(r, copy); })); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: true }).then((m) => m || new Response('Offline — this page was not saved.', { status: 503, headers: { 'Content-Type': 'text/plain' } }))));
});
