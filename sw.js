importScripts('version.js');
const CACHE = `wsz-${self.APP_VERSION}`;
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'stock.js', 'shopping.js', 'home.js', 'search.js', 'push.js', 'health.js', 'dates.js', 'order.js', 'goals.js', 'simkl.js', 'budget.js', 'receipts.js', 'coupons.js', 'specials.js', 'big.js', 'dash.js', 'config.js', 'version.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
// stare kopie usuwamy, żeby offline nie wracała poprzednia wersja
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('wsz-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
// najpierw sieć (świeża wersja), bez sieci kopia z pamięci; zapytań do Supabase nie ruszamy
async function receiveShare(request) {
  const form = await request.formData(), file = form.get('file');
  const field = k => typeof form.get(k) === 'string' ? form.get(k) : '';
  const data = { title: field('title'), text: field('text'), url: field('url'), file: null };
  if (file && typeof file !== 'string' && file.name) data.file = { name: file.name, text: await file.text().catch(() => '') };
  await (await caches.open('share-inbox')).put('share', new Response(JSON.stringify(data)));
  return Response.redirect('./?share=1', 303);
}
self.addEventListener('fetch', e => {
  // „Udostępnij” z telefonu: zostaje na urządzeniu, nic nie wysyłamy na serwer
  if (e.request.method === 'POST' && e.request.url === new URL('share', self.registration.scope).href) return e.respondWith(receiveShare(e.request));  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

// codzienne powiadomienie z funkcji „push”
self.addEventListener('push', e => {
  let data = {};
  try { data = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(data.title || 'Wszechogarniacz', { body: data.body || '', icon: 'icon-192.png', tag: 'wsz-dzis' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(open => open[0] ? open[0].focus() : self.clients.openWindow('./')));
});