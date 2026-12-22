// Service worker: permite abrir la app sin conexión y guarda el mapa ya visto.
// La lista de archivos y la versión se actualizan con: node tools/build-sw.mjs
const VERSION = '__VERSION__';
const APP_FILES = __FILES__;

const APP_CACHE = 'app-' + VERSION;
const TILE_CACHE = 'tiles-v2';
const TILE_HOSTS = ['tiles.openfreemap.org', 'tile.openstreetmap.org'];
const MAX_TILES = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if ((key.startsWith('app-') && key !== APP_CACHE) || (key.startsWith('tiles-') && key !== TILE_CACHE)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }

async function networkFirst(request) {
  const cache = await caches.open(APP_CACHE);
  try {
    const res = await Promise.race([fetch(request), timeout(4000)]);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    if (request.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
    return Response.error();
  }
}

// Mapa guardado a propósito para usar sin cobertura (no se recorta nunca)
const SAVED_CACHE = 'mapa-guardado-v1';
// La versión del mapa cambia cada semana: los trozos se guardan sin ella
const canonicalTileKey = (url) => String(url).replace(/(\/planet\/)[^/]+\/(\d+\/\d+\/\d+\.pbf)/, '$1$2');

let tileCount = 0;
async function tileCacheFirst(request) {
  const key = canonicalTileKey(request.url);
  const saved = await (await caches.open(SAVED_CACHE)).match(key);
  if (saved) return saved;
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(request);
  // Solo respuestas normales: las opacas ocupan muchísimo en la caché del navegador
  if (res && res.ok && res.type !== 'opaque') {
    cache.put(key, res.clone());
    if (++tileCount % 200 === 0) trimTiles(cache);
  }
  return res;
}
async function trimTiles(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));
  } else if (url.hostname === 'tiles.openfreemap.org' && url.pathname === '/planet') {
    // El índice de teselas cambia cada semana: primero internet, si no, lo guardado
    event.respondWith(fetch(req).then((res) => {
      if (res.ok) caches.open(TILE_CACHE).then((c) => c.put(req, res.clone()));
      return res;
    }).catch(() => caches.open(TILE_CACHE).then((c) => c.match(req)).then((r) => r || Response.error())));
  } else if (TILE_HOSTS.some((h) => url.hostname.endsWith(h))) {
    // Al actualizar el mapa sin internet se piden de nuevo (cache 'reload'): de internet, no de lo guardado
    if (req.cache === 'reload') event.respondWith(fetch(req));
    else event.respondWith(tileCacheFirst(req).catch(() => Response.error()));
  }
  // El resto (direcciones, rutas) va directo a internet
});
