// Marlon : l'appli s'ouvre aussi sans réseau.
// Réseau d'abord (une mise à jour arrive dès l'ouverture suivante), copie gardée sur l'appareil si le réseau ne répond pas en 3 s.
const CACHE = 'marlon-mxwpyscg';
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
      // Sans passer par la copie que le navigateur garde 10 minutes : une mise à jour se voit dès l'ouverture suivante.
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

// Notifications : la base envoie un titre et un texte, on les affiche ; un appui ramène dans l'appli.
self.addEventListener('push', e => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(self.registration.showNotification(d.title || 'Toji', { body: d.body || '', tag: d.tag || undefined, data: { url: './' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow('./');
    })
  );
});
