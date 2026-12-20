const CACHE_VERSION = 'rr-tool-v4';
const APP_CACHE = `${CACHE_VERSION}-app`;
const SPRITE_CACHE = `${CACHE_VERSION}-sprites`;
const IMAGE_CACHE = `${CACHE_VERSION}-images`;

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
                key !== SPRITE_CACHE &&
                key !== IMAGE_CACHE,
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

  // Item and Pokémon artwork is served by trusted external CDNs. Cache every
  // successfully loaded image so previously viewed artwork remains available
  // when the installed PWA is opened without a connection.
  if (request.destination === 'image' && url.origin !== self.location.origin) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response.ok || response.type === 'opaque') {
            await cache.put(request, response.clone());
          }
          return response;
        } catch (error) {
          const offlineCopy = await cache.match(request);
          if (offlineCopy) return offlineCopy;
          throw error;
        }
      }),
    );
    return;
  }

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
