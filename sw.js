// Fake or True service worker: offline shell + "share to app" target.
const CACHE = 'fot-shell-v1';
const SHARED = 'fot-shared';
const SHELL = ['/', '/check', '/logo-mark.svg', '/favicon.svg', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARED).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // never cache API calls

  // Share target: a photo or text shared from another app
  if (req.method === 'POST' && url.pathname === '/check') {
    e.respondWith((async () => {
      try {
        const form = await req.formData();
        const cache = await caches.open(SHARED);
        const image = form.get('image');
        if (image && image.size) {
          await cache.put('/__shared_image', new Response(image, { headers: { 'content-type': image.type || 'image/jpeg' } }));
        }
        const text = [form.get('title'), form.get('text'), form.get('url')].filter(Boolean).join(' ').trim();
        if (text) await cache.put('/__shared_text', new Response(text));
      } catch (err) { /* fall through to the page */ }
      return Response.redirect('/check?shared=1', 303);
    })());
    return;
  }

  if (req.method !== 'GET') return;

  // HTML: network first, cached copy if offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then((r) => r || caches.match('/check')))
    );
    return;
  }

  // Static files: cache first
  e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});
