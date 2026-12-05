// Service worker : affiche la notification et ouvre la page de décision au toucher.
self.addEventListener('push', (event) => {
  const donnees = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(donnees.titre ?? 'Aether', {
    body: donnees.texte ?? 'Une action attend votre accord.',
    icon: '/logo.svg',
    tag: donnees.tag ?? 'aether',          // une nouvelle alerte de la même action remplace l'ancienne
    data: { url: donnees.url ?? '/' },
    vibrate: [80, 60, 80],
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.url));
});
