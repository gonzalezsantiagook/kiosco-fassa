// Service worker: guarda la app en el dispositivo para que abra sin internet.
// Siempre intenta traer la versión nueva primero; si no hay conexión usa la guardada.
const VERSION = '__VERSION__';
const CACHE = 'kiosco-' + VERSION;
const ARCHIVOS = [
  './', 'index.html', 'manifest.webmanifest', 'icon.svg', 'css/styles.css',
  'img/icon-192.png', 'img/icon-512.png', 'img/apple-touch-icon.png',
  'js/app.js', 'js/barcode-info.js', 'js/codigos.js', 'js/components.js', 'js/config.js', 'js/copia-local.js',
  'js/db.js', 'js/fiado.js', 'js/scanner.js', 'js/store.js', 'js/ui.js',
  'js/views/ajustes.js', 'js/views/carga.js', 'js/views/cierre.js', 'js/views/fiado.js', 'js/views/informes.js',
  'js/views/inicio.js', 'js/views/pedidos.js', 'js/views/ranking.js', 'js/views/stock.js', 'js/views/vencimientos.js', 'js/views/ventas.js',
  'js/vendor/barcode-detector.js', 'js/vendor/zxing_reader.wasm',
];
const EXTERNOS = /^https:\/\/(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(ARCHIVOS.map((a) => c.add(new Request(a, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('kiosco-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function deRed(req, ms) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, mal) => setTimeout(() => mal(new Error('lento')), ms))]);
    if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
    return res;
  } catch (err) {
    const guardado = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
    if (guardado) return guardado;
    throw err;
  }
}
async function deCache(req) {
  const cache = await caches.open(CACHE);
  const guardado = await cache.match(req);
  if (guardado) return guardado;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) e.respondWith(deRed(req, 4000));           // la app: primero la versión nueva
  else if (EXTERNOS.test(req.url)) e.respondWith(deCache(req));                   // librerías y letra: no cambian
  // el resto (Supabase, bases de productos) va directo a internet
});
