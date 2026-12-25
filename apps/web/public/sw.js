// The build fills in both constants, see vite.config.ts.
const CACHE = 'dumpit-' + '__VERSION__';
const ASSETS = ['__ASSETS__'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('dumpit-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
// The new version waits until the user agrees, so that an open page never loads parts of two versions.
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : url.pathname;
  e.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(key)) ?? fetch(e.request)));
});

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data.json(); } catch { /* shows the name of the app only; browsers require a notification */ }
  const { title = 'Dump.it', body, tag, route } = data;
  e.waitUntil(self.registration.showNotification(title, { body, tag, icon: '/icon-192.png', badge: '/icon-192.png', data: { route } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const route = e.notification.data?.route ?? '/';
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow('/#' + route);
    open.postMessage({ type: 'open', route });
    return open.focus();
  })());
});
