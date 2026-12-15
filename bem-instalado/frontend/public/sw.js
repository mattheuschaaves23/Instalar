const CACHE_PREFIX = 'instalarpro-papelperto-';
const CACHE_NAME = CACHE_PREFIX + 'v7';
const APP_SHELL = ['/', '/cliente', '/cliente/entrar', '/manifest.webmanifest', '/brand/instalarpro-2026/wordmark-light.png', '/brand/instalarpro-2026/icon-192.png'];
const BUILD_ASSET = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/i;
const PUBLIC_FILE = /^\/(?:brand|landing)\/.+/;
const MAX_CACHE_ENTRIES = 220;

async function remember(cache, key, response) {
  if (!response.ok || response.redirected || /(?:no-store|private)/i.test(response.headers.get('Cache-Control') || '')) return;
  try {
    await cache.put(key, response.clone());
    const entries = await cache.keys();
    const removable = entries
      .filter(({ url }) => !APP_SHELL.includes(new URL(url).pathname))
      .slice(0, Math.max(0, entries.length - MAX_CACHE_ENTRIES));
    await Promise.all(removable.map((item) => cache.delete(item)));
  } catch (_error) {
    // A full or unavailable cache must not interrupt navigation.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin
    || url.pathname === '/api' || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    // The shell is public HTML. Keep the canonical root only; never copy
    // a callback, error, or arbitrary navigation into its cache entry.
    const network = fetch(request);
    if (url.pathname === '/' && !url.search) {
      event.waitUntil(network.then((response) => {
        const copy = response.clone();
        return caches.open(CACHE_NAME).then((cache) => remember(cache, '/', copy));
      }).catch(() => null));
    }
    event.respondWith(network.catch(async () => (await caches.match('/', { cacheName: CACHE_NAME }))
      || new Response('Sem conexão.', { status: 503 })));
    return;
  }

  const isBuildAsset = BUILD_ASSET.test(url.pathname);
  const isPublicImage = request.destination === 'image' && PUBLIC_FILE.test(url.pathname);
  if ((!isBuildAsset && !isPublicImage) || url.search || request.headers.has('Range')) return;

  const cache = caches.open(CACHE_NAME).catch(() => null);
  if (isPublicImage) {
    const network = fetch(request);
    event.waitUntil(network.then(async (response) => {
      const copy = response.clone();
      const store = await cache;
      if (store) await remember(store, request, copy);
    }).catch(() => null));
    event.respondWith(cache.then(async (store) => (store && await store.match(request).catch(() => null)) || network));
    return;
  }

  const asset = cache.then(async (store) => {
    const cached = store && await store.match(request).catch(() => null);
    if (cached) return { response: cached };
    const response = await fetch(request);
    return { response, cacheWrite: store && remember(store, request, response) };
  });
  event.respondWith(asset.then(({ response }) => response));
  event.waitUntil(asset.then(({ cacheWrite }) => cacheWrite).catch(() => null));
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_error) {
    payload = { body: event.data?.text?.() || '' };
  }

  const title = payload.title || 'InstalarPro';
  const options = {
    body: payload.body || 'Você tem uma atualização na sua conta.',
    icon: '/brand/instalarpro-2026/icon-192.png',
    badge: '/brand/instalarpro-2026/badge.png',
    data: { url: payload.data?.url || '/notifications' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/notifications', self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const existing = windows.find((client) => client.url.startsWith(self.location.origin));
      if (existing) return existing.focus().then(() => existing.navigate(target));
      return clients.openWindow(target);
    })
  );
});
