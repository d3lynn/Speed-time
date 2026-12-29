// Shows alerts. Nothing is cached here.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(m.title || 'Cleaning schedule', {body: m.body || 'Open the app to see what changed.', icon: 'icon.png'}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(all => {
    const open = all.find(c => c.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
