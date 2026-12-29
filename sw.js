const V = 'mii-25';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'plan.js', 'bank.js', 'tasks.js', 'did.js', 'change.js', 'update.js', 'inbox.js', 'history.js', 'web.js', 'patterns.js', 'store.js', 'alarm.js', 'voice.js', 'times.js', 'story.js', 'config.js', 'manifest.webmanifest', 'vendor/supabase.js', 'vendor/bricolage.woff2', 'icons/icon-192.png', 'icons/badge.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
/* Newest version first, saved copy when offline. */
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(V).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : { title: 'Mii' };
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, tag: d.id, renotify: true, requireInteraction: d.level !== 'once', icon: 'icons/icon-192.png', badge: 'icons/badge.png',
    vibrate: d.level === 'wake' ? [600, 200, 600, 200, 600, 200, 600] : [250, 120, 250], data: { url: `./?block=${encodeURIComponent(d.id || '')}` },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    const w = ws.find((x) => x.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ open: new URL(url).searchParams.get('block') }); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
