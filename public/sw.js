const SHELL_CACHE = 'cardpick-shell-v1';
const DATA_CACHE = 'cardpick-data-v1';
const PRECACHE_URLS = __PRECACHE_URLS__;
const DATA_URL = '/data/cards.json';

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)),
      caches.open(DATA_CACHE).then((cache) => cache.add(DATA_URL)),
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Stale-while-revalidate for cards.json
  if (url.pathname === DATA_URL) {
    event.respondWith(
      caches.open(DATA_CACHE).then(async (cache) => {
        const cached = await cache.match(DATA_URL);
        const cachedText = cached ? await cached.clone().text() : null;

        const networkPromise = fetch(request)
          .then(async (response) => {
            if (response.ok) {
              const freshText = await response.clone().text();
              await cache.put(DATA_URL, response.clone());
              if (cachedText !== null && freshText !== cachedText) {
                const clients = await self.clients.matchAll({ type: 'window' });
                for (const client of clients) {
                  client.postMessage({ type: 'CARDS_DATA_UPDATED' });
                }
              }
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkPromise;
      })
    );
    return;
  }

  // Navigation requests (HTML pages without file extension) fall back to cached index.html
  if (request.mode === 'navigate' && !url.pathname.includes('.')) {
    event.respondWith(
      caches.match('/index.html').then((cached) => cached || fetch(request))
    );
    return;
  }

  // Cache-first for app shell and fonts
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && url.pathname.startsWith('/assets/')) {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
