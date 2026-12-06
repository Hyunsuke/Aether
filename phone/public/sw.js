// Service worker de la page téléphone : affiche la notification et ouvre la décision au toucher.
// Charge utile envoyée par backend/src/notifications : { titre, texte, url, tag }.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  const d = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(d.titre ?? 'Aether', {
    body: d.texte ?? 'Une action attend votre accord.',
    icon: new URL('logo.svg', self.registration.scope).href,
    badge: new URL('logo.svg', self.registration.scope).href,
    tag: d.tag ?? 'aether',          // une nouvelle alerte de la même décision remplace l'ancienne
    renotify: true,
    data: { url: d.url ?? self.registration.scope },
    vibrate: [80, 60, 80],
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? self.registration.scope, self.location.origin).href;
  event.waitUntil((async () => {
    // Page déjà ouverte : on la ramène au premier plan sur la bonne décision.
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      if (new URL(c.url).origin === self.location.origin) {
        c.postMessage({ type: 'ouvrir', url });
        return c.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
