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

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache version.json so the in-app "Check for update" button always sees live builds
  if (url.pathname === '/version.json') {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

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

  // Navigation requests (HTML pages): NETWORK-FIRST so deployed updates appear immediately,
  // falling back cleanly to cached index.html when offline or server returns 5xx (no blank page).
  if (request.mode === 'navigate' && !url.pathname.includes('.')) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy));
            return response;
          }
          if (response.status >= 500) {
            return caches.match('/index.html').then((cached) => cached || response);
          }
          return response;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Also network-first for privacy.html so legal/policy updates always appear fresh
  if (url.pathname === '/privacy.html') {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/privacy.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('/privacy.html'))
    );
    return;
  }

  // Cache-first for app shell, fonts, and icons
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (
            response.ok &&
            (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))
          ) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => new Response('Offline', { status: 503, statusText: 'Offline' }));
    })
  );
});
