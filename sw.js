// A atualização espera as janelas antigas fecharem para não interromper chamadas.
const version = 'skylight-shell-0.8.0-1';
const assets = ['/', '/media.css', '/room.js', '/call.js', '/install.js', '/manifest.webmanifest',
  '/icon-180.png', '/icon-192.png', '/icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache =>
    cache.addAll(assets.map(path => new Request(path, {cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('skylight-shell-') && key !== version) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search) return;
  const path = url.pathname === '/index.html' ? '/' : url.pathname;
  if (!assets.includes(path)) return;
  event.respondWith(caches.open(version).then(async cache => await cache.match(path) || fetch(request)));
});
