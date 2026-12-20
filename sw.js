// Marlon : l'appli s'ouvre aussi sans réseau.
// Réseau d'abord (une mise à jour arrive dès l'ouverture suivante), copie gardée sur l'appareil si le réseau ne répond pas en 3 s.
const CACHE = 'marlon-mxw97t5q';
const SHELL = ['./', 'index.html', 'app.js', 'app.css', 'loup.webp', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('marlon-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Seuls les fichiers de l'appli passent par ici : la base et les images signées vont droit au réseau.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(e.request, { ignoreSearch: true });
      const fresh = fetch(e.request.url, { cache: 'no-store' }).then(res => {
        if (res.ok) cache.put(e.request, res.clone());
        return res;
      });
      if (!cached) return fresh;
      fresh.catch(() => {});
      return Promise.race([fresh, new Promise(r => setTimeout(() => r(cached), 3000))]).catch(() => cached);
    })()
  );
});
