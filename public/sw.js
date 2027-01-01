// Minimal service worker: makes the app installable and caches static assets.
// Pages and API calls always go to the network so you never see stale bookings.
const CACHE = 'mg-assets-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.includes('/assets/')) return;
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone());
      return res;
    })
  );
});

// Phone alerts
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* show the generic text */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Maison Gres', { body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', data: d.ref || '' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // "Payment collected" opens that booking; anything else opens the app
  const ref = String(e.notification.data || '');
  const url = new URL(ref.startsWith('money|') ? './#/?booking=' + encodeURIComponent(ref.slice(6)) : './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (w) => {
    if (!w[0]) return self.clients.openWindow(url);
    if (ref.startsWith('money|')) await w[0].navigate(url).catch(() => {});
    return w[0].focus();
  }));
});
