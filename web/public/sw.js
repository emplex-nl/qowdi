// Keeps the app shell for a quick start and shows notifications. Chats are never stored here.
const CACHE = 'qowdi-4';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /^\/(api|v1)\//.test(url.pathname)) return;
  if (url.pathname.startsWith('/assets/')) { e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }))); return; }
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).then((r) => { if (r.ok && !r.headers.get('X-Qowdi-Site')) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); } return r; }).catch(() => caches.match('/').then((r) => r || Response.error())));
});
self.addEventListener('push', (e) => { const d = e.data?.json() || {}; e.waitUntil(self.registration.showNotification(d.title || 'Qowdi', { body: d.body, icon: '/icon-192.png', data: d.url || '/' })); });
self.addEventListener('notificationclick', (e) => { e.notification.close(); const url = new URL(e.notification.data || '/', location.origin); if (url.origin !== location.origin) return; e.waitUntil(clients.matchAll({ type: 'window' }).then((w) => w[0] ? w[0].focus().then((c) => c.navigate(url.href)) : clients.openWindow(url.href))); });
