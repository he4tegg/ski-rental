// PWA: strona działa po instalacji i przy słabym zasięgu na stoku. API zawsze z sieci (dane muszą być aktualne).
const CACHE = 'npi-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Pliki z hashem w nazwie się nie zmieniają: najpierw cache. Strony: najpierw sieć, cache gdy offline.
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request).then((res) => (caches.open(CACHE).then((c) => c.put(e.request, res.clone())), res))));
  } else if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((res) => (caches.open(CACHE).then((c) => c.put('/', res.clone())), res)).catch(() => caches.match('/')));
  }
});
