const CACHE_VERSION = 'rr-tool-v2';
const APP_CACHE = `${CACHE_VERSION}-app`;
const SPRITE_CACHE = `${CACHE_VERSION}-sprites`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_CACHE);
      const shellUrl = new URL('./', self.registration.scope);
      const shellResponse = await fetch(shellUrl);
      if (!shellResponse.ok) {
        throw new Error(`Could not cache the app shell (${shellResponse.status}).`);
      }
      await cache.put(shellUrl, shellResponse.clone());

      const html = await shellResponse.text();
      const assetPaths = [
        ...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),
      ].map((match) => match[1]);
      const assets = [
        'manifest.webmanifest',
        'sprite-manifest.json',
        'icons/app-icon-192.png',
        'icons/app-icon-512.png',
        ...assetPaths,
      ].map((asset) => new URL(asset, shellUrl));

      await Promise.all(
        assets.map(async (url) => {
          if (await cache.match(url)) return;
          const response = await fetch(url);
          if (!response.ok) {
            throw new Error(`Could not cache ${url.pathname} (${response.status}).`);
          }
          await cache.put(url, response);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith('rr-tool-') &&
                key !== APP_CACHE &&
                key !== SPRITE_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(APP_CACHE).then((cache) => cache.put(request, copy)),
            );
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(APP_CACHE);
          return (
            (await cache.match(request)) ??
            (await cache.match(new URL('./', self.registration.scope).href))
          );
        }),
    );
    return;
  }

  event.respondWith(
    caches.open(APP_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok) {
        event.waitUntil(
          cache.put(request, response.clone()).catch((error) => {
            console.error('Could not cache an app resource for offline use.', error);
          }),
        );
      }
      return response;
    }),
  );
});
