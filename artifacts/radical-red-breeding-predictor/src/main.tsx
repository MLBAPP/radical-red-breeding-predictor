import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const appBaseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
    const resources = new Set([
      appBaseUrl.href,
      new URL('manifest.webmanifest', appBaseUrl).href,
      new URL('sprite-manifest.json', appBaseUrl).href,
      new URL('icons/app-icon-192.png', appBaseUrl).href,
      new URL('icons/app-icon-512.png', appBaseUrl).href,
      ...performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((resource) => {
          try {
            return new URL(resource).origin === window.location.origin;
          } catch {
            return false;
          }
        }),
    ]);

    void caches
      .open('rr-tool-v4-app')
      .then((cache) =>
        Promise.all(
          [...resources].map(async (resource) => {
            if (await cache.match(resource)) return;
            const response = await fetch(resource);
            if (!response.ok) {
              throw new Error(
                `Could not cache ${new URL(resource).pathname} (${response.status}).`,
              );
            }
            await cache.put(resource, response);
          }),
        ),
      )
      .then(() =>
        navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`),
      )
      .catch((error: unknown) => {
        console.error('Could not register the offline application worker.', error);
      });
  });
}

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
