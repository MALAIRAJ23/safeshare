/* SafeShare Service Worker — 100% client-side, zero external libraries.
 * Caches only the static application shell and local Tesseract runtime assets.
 * Never caches user images, blob/data URLs, or OCR text/results.
 */

const SHELL_CACHE = 'safeshare-shell-v1';
const TESSERACT_CACHE = 'safeshare-tesseract-v1';
const EXPECTED_CACHES = new Set([SHELL_CACHE, TESSERACT_CACHE]);

// Build-time asset list emitted by Vite into ./precache-manifest.js so hashed
// /assets/*.js and /assets/*.css chunks (excluding /tesseract/*) work offline on first load.
self.__SAFESHARE_PRECACHE_ASSETS__ = self.__SAFESHARE_PRECACHE_ASSETS__ || [];
try {
  importScripts('./precache-manifest.js');
} catch {
  // Optional build-time asset list; static shell still precaches and /assets/* caches on fetch.
}

const PRECACHE_BUNDLE_ASSETS = Array.isArray(self.__SAFESHARE_PRECACHE_ASSETS__)
  ? self.__SAFESHARE_PRECACHE_ASSETS__.filter(
      (asset) => typeof asset === 'string' && !asset.includes('tesseract'),
    )
  : [];

const SHELL_PRECACHE_URLS = [
  ...new Set([
    './',
    './index.html',
    './manifest.webmanifest',
    './favicon.svg',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon.svg',
    ...PRECACHE_BUNDLE_ASSETS,
  ]),
];

function isCacheableResponse(response) {
  return Boolean(response && response.status === 200 && response.type === 'basic');
}

function toCleanCacheResponse(response) {
  if (!response.redirected) {
    return response;
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

function isStaticShellPath(relPath) {
  return (
    relPath === '' ||
    relPath === 'index.html' ||
    relPath === 'manifest.webmanifest' ||
    relPath === 'favicon.svg' ||
    relPath.startsWith('assets/') ||
    relPath.startsWith('icons/')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        SHELL_PRECACHE_URLS.map(async (assetUrl) => {
          const request = new Request(assetUrl, { cache: 'reload' });
          const response = await fetch(request);
          if (!response.ok) {
            throw new Error(`Precache failed for ${assetUrl}: ${response.status}`);
          }
          await cache.put(assetUrl, toCleanCacheResponse(response));
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames.map((name) => {
          if (!EXPECTED_CACHES.has(name)) {
            return caches.delete(name);
          }
          return Promise.resolve(false);
        }),
      );

      if (PRECACHE_BUNDLE_ASSETS.length > 0) {
        const shellCache = await caches.open(SHELL_CACHE);
        const scopeAssetsPrefix = new URL('./assets/', self.location.href).href;
        const expectedAssetUrls = new Set(
          PRECACHE_BUNDLE_ASSETS.map((asset) => new URL(asset, self.location.href).href),
        );
        const cachedRequests = await shellCache.keys();
        await Promise.all(
          cachedRequests.map((req) => {
            if (req.url.startsWith(scopeAssetsPrefix) && !expectedAssetUrls.has(req.url)) {
              return shellCache.delete(req);
            }
            return Promise.resolve(false);
          }),
        );
      }

      await self.clients.claim();
    })(),
  );
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  const response = await fetch(request);
  if (isCacheableResponse(response) && !request.headers.has('range')) {
    await cache.put(request, toCleanCacheResponse(response.clone()));
  }
  return response;
}

async function updateShellHtmlCache(cache, response) {
  const cleanA = toCleanCacheResponse(response.clone());
  const cleanB = cleanA.clone();
  await Promise.all([
    cache.put('./index.html', cleanA),
    cache.put('./', cleanB),
  ]);
}

async function handleNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached =
    (await cache.match(request, { ignoreSearch: true })) ||
    (await cache.match('./index.html')) ||
    (await cache.match('./'));

  if (cached) {
    // Revalidate cached shell HTML in background when online.
    fetch(request)
      .then((response) => {
        if (isCacheableResponse(response)) {
          return updateShellHtmlCache(cache, response);
        }
        return undefined;
      })
      .catch(() => {});
    return cached;
  }

  try {
    const response = await fetch(request);
    if (isCacheableResponse(response)) {
      await updateShellHtmlCache(cache, response);
    }
    return toCleanCacheResponse(response);
  } catch {
    return (
      (await cache.match('./index.html')) ||
      (await cache.match('./')) ||
      Response.error()
    );
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Ignore blob:, data:, extension schemes, and cross-origin requests.
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }
  if (url.origin !== self.location.origin) {
    return;
  }

  const scopeUrl = new URL('./', self.location.href);
  const scopePathNoTrailing = scopeUrl.pathname.endsWith('/')
    ? scopeUrl.pathname.slice(0, -1)
    : scopeUrl.pathname;

  const isBareScopeNav =
    request.mode === 'navigate' &&
    scopePathNoTrailing.length > 0 &&
    url.pathname === scopePathNoTrailing;

  if (!url.pathname.startsWith(scopeUrl.pathname) && !isBareScopeNav) {
    return;
  }

  const relPath = isBareScopeNav ? '' : url.pathname.slice(scopeUrl.pathname.length);

  // Let browser update checks fetch sw.js and precache-manifest.js directly.
  if (relPath === 'sw.js' || relPath === 'precache-manifest.js') {
    return;
  }

  // Lazy cache-first for self-hosted Tesseract assets on first OCR use.
  if (relPath.startsWith('tesseract/')) {
    event.respondWith(cacheFirst(request, TESSERACT_CACHE));
    return;
  }

  // Navigation fallback to cached ./index.html when offline.
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  // Cache-first for static app shell, Vite assets, icons, and web manifest.
  if (isStaticShellPath(relPath)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
  }
});
