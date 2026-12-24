const SHELL_CACHE = 'cardpick-shell-v3';
const DATA_CACHE = 'cardpick-data-v3';
const REQUIRED_URLS = __REQUIRED_URLS__;
const ICON_URLS = __ICON_URLS__;
const DATA_URLS = ['/data/cards.json', '/data/search_data.json', '/data/changelog.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(SHELL_CACHE).then(async (cache) => {
        await cache.addAll(REQUIRED_URLS);
        await Promise.allSettled(ICON_URLS.map((url) => cache.add(url)));
      }),
      caches.open(DATA_CACHE).then((cache) => cache.addAll(DATA_URLS)),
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

  // Stale-while-revalidate for cards.json and search_data.json
  if (DATA_URLS.includes(url.pathname)) {
    const dataPath = url.pathname;
    event.respondWith(
      caches.open(DATA_CACHE).then(async (cache) => {
        const cached = await cache.match(dataPath);
        const cachedText = cached ? await cached.clone().text() : null;

        const networkPromise = fetch(request)
          .then(async (response) => {
            if (response.ok) {
              const freshText = await response.clone().text();
              await cache.put(dataPath, response.clone());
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

  // Cache-first for app shell, fonts, and icons
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (
          response.ok &&
          (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))
        ) {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
