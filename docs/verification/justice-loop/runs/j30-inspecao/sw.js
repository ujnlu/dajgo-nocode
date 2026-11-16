// Inspeção Pro — Service Worker. A versão é o que força a atualização: ao subir VERSION,
// o worker novo assume na hora (skipWaiting + clients.claim) e a página recarrega sozinha.
const VERSION = 'inspecao-pro-v4';
self.addEventListener('install', event => { self.skipWaiting(); event.waitUntil(caches.open(VERSION)); });
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
    for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ type: 'sw-activated', version: VERSION });
  })());
});
// A notificação leva o conteúdo da mensagem, não um título genérico.
self.addEventListener('push', event => {
  let payload = { title: 'Inspeção Pro', body: 'Nova mensagem da equipe.', tag: 'inspecao' };
  try { payload = { ...payload, ...event.data.json() }; } catch { payload.body = event.data ? event.data.text() : payload.body; }
  event.waitUntil(self.registration.showNotification(payload.title, { body: payload.body, tag: payload.tag, data: payload }));
});
self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'notify') self.registration.showNotification(data.title || 'Inspeção Pro', { body: data.body || '', tag: data.tag || 'inspecao' });
  if (data.type === 'version') event.source && event.source.postMessage({ type: 'sw-version', version: VERSION });
});
self.addEventListener('notificationclick', event => { event.notification.close(); event.waitUntil(self.clients.openWindow('/chat')); });
