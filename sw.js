// Keeps the app itself on the phone so it opens instantly. Places and map tiles always come from the network.
const CACHE = 'gotta-go-v6';
const FILES = [
  './', 'css/app.css', 'vendor/maplibre-gl.css', 'vendor/maplibre-gl.js', 'fonts/gabarito-latin-wght-normal.woff2',
  'js/app.js', 'js/config.js', 'js/confetti.js', 'js/dialogs.js', 'js/geo.js', 'js/guide.js', 'js/hours.js', 'js/looks.js', 'js/map.js', 'js/places.js', 'js/plus.js', 'js/plus-screen.js', 'js/ratings.js', 'js/store.js', 'js/tiles.js', 'js/trips.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png',
];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('gotta-go-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // One version's files always come together, so an update can't half-arrive.
  e.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(e.request, { ignoreSearch: true })) ?? fetch(e.request)));
});
