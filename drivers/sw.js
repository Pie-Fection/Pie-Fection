// Avisos de mensagem com o app fechado
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { /* aviso sem texto */ }
  e.waitUntil((async () => {
    try { if (d.n) await self.navigator.setAppBadge(d.n); } catch { /* sem número no ícone */ }
    await self.registration.showNotification(d.title || 'PF Drivers', { body: d.body || 'Você tem uma mensagem nova.', icon: 'icon.png', badge: 'icon.png', tag: d.tag || 'chat-' + d.driver, renotify: true, data: { driver: d.driver || '' } });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const driver = e.notification.data.driver;
  e.waitUntil((async () => {
    const [w] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (w) { w.postMessage({ chat: driver }); return w.focus(); }
    return self.clients.openWindow('./?chat=' + encodeURIComponent(driver));
  })());
});
