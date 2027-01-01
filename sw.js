// Keeps the app itself on the phone so it opens instantly. Places and map tiles always come from the network.
const CACHE = 'gotta-go-v1';
const FILES = [
  './', 'css/app.css', 'vendor/maplibre-gl.css', 'vendor/maplibre-gl.js', 'fonts/gabarito-latin-wght-normal.woff2',
  'js/app.js', 'js/confetti.js', 'js/geo.js', 'js/guide.js', 'js/hours.js', 'js/map.js', 'js/places.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png',
];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('gotta-go-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Answer from the phone, then refresh the copy for next time.
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const saved = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then((res) => {
      if (res.ok) cache.put(e.request.url.split('?')[0], res.clone());
      return res;
    });
    if (!saved) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return saved;
  }));
});
