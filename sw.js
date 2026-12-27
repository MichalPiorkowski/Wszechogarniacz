importScripts('version.js');
const CACHE = `wsz-${self.APP_VERSION}`;
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'stock.js', 'home.js', 'goals.js', 'simkl.js', 'budget.js', 'receipts.js', 'config.js', 'version.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
// stare kopie usuwamy, żeby offline nie wracała poprzednia wersja
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('wsz-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
// najpierw sieć (świeża wersja), bez sieci kopia z pamięci; zapytań do Supabase nie ruszamy
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
