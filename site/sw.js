const scope = self.registration.scope;
const prefix = `my-life:${scope}:`;
const cacheName = `${prefix}1`;
const assets = ['', 'index.html', 'style.css', 'app.js', 'model.js', 'storage.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const urls = new Set(assets.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll([...urls].map(url => new Request(url, {cache: 'reload'})))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate' && urls.has(url.origin + url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(scope)) || fetch(event.request)));
  } else if (urls.has(url.href)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(event.request)) || fetch(event.request)));
  }
});
