// Service worker: la app entera queda en caché para usarla sin internet.
// AL PUBLICAR CAMBIOS: subir VERSION (y APP_VERSION en js/version.js) y sumar archivos nuevos a ASSETS.
const VERSION = '0.5.6';
const CACHE = 'gym-' + VERSION;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/ai.js',
  './js/app.js',
  './js/backup.js',
  './js/calc.js',
  './js/charts.js',
  './js/data.js',
  './js/db.js',
  './js/defaults.js',
  './js/nutrition.js',
  './js/projection.js',
  './js/router.js',
  './js/stats.js',
  './js/timer.js',
  './js/ui.js',
  './js/util.js',
  './js/version.js',
  './js/views/ai.js',
  './js/views/backup-ui.js',
  './js/views/history.js',
  './js/views/home.js',
  './js/views/meals.js',
  './js/views/progress.js',
  './js/views/settings.js',
  './js/views/shared.js',
  './js/views/workout.js',
  './vendor/echarts.min.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gym-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Gemini y otros: directo a la red
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(req)
          .then((res) => {
            if (res.ok && !url.pathname.includes('/tests/')) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          })
          .catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())),
    ),
  );
});
