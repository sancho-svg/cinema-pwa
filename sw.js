const CACHE_NAME = 'cinema-pwa-v1';
const ASSETS = [
  '/cinema-pwa/',
  '/cinema-pwa/index.html',
  '/cinema-pwa/manifest.webmanifest',
  '/cinema-pwa/favicon.svg',
  '/cinema-pwa/icons/bobine-192.png',
  '/cinema-pwa/icons/bobine-512.png',
  '/cinema-pwa/icons/bobine-maskable-512.png',
  '/cinema-pwa/icons/bobine-180.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      ),
      self.clients.claim()
    ])
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        const networkFetch = fetch(event.request)
          .then((resp) => {
            if (resp && resp.ok) {
              const copy = resp.clone();
              caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
            }
            return resp;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
