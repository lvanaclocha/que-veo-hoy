/* Guarda la app entera en el dispositivo para que abra sin conexión */
const CASCO = 'casco-f26bb1ec9b', LISTA = ["./", "estilo.css", "datos.js", "app.js", "local.js", "catalogo.json", "base.json", "manifest.webmanifest", "f/nunito.woff2", "f/quicksand.woff2", "i/180.png", "i/192.png", "i/512.png"], RAIZ = new URL('./', location.href).pathname;
self.addEventListener('install', e => e.waitUntil(caches.open(CASCO).then(c => c.addAll(LISTA.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('casco-') && n !== CASCO).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.startsWith(RAIZ + 'api/')) return;
  if (u.pathname.startsWith(RAIZ + 'car/')) return e.respondWith(caches.open('caratulas').then(c => c.match(u.pathname)).then(r => r || new Response('', { status: 404 })));
  e.respondWith(caches.open(CASCO).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
