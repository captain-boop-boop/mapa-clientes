// Service worker: permite abrir la app sin conexión y guarda el mapa ya visto.
// La lista de archivos y la versión se actualizan con: node tools/build-sw.mjs
const VERSION = '2026-12-23-0cba0eb6';
const APP_FILES = [
  "./",
  "css/app.css",
  "css/table.css",
  "geo-frame.html",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "img/papa.webp",
  "index.html",
  "js/app.js",
  "js/avatar.js",
  "js/avisos.js",
  "js/demo.js",
  "js/excel.js",
  "js/exportExcel.js",
  "js/faceTransition.js",
  "js/fallos.js",
  "js/genero.js",
  "js/geo-frame.js",
  "js/geocode.js",
  "js/geoqueue.js",
  "js/greeting.js",
  "js/history.js",
  "js/icons-data.js",
  "js/importNotes.js",
  "js/importer.js",
  "js/letters.js",
  "js/main.js",
  "js/map.js",
  "js/mapSave.js",
  "js/mapstyle.js",
  "js/merge.js",
  "js/model.js",
  "js/notesColumn.js",
  "js/novedades.js",
  "js/offlineMap.js",
  "js/pastRoute.js",
  "js/pastRouteDialog.js",
  "js/printRoute.js",
  "js/review.js",
  "js/routing.js",
  "js/selection.js",
  "js/sheet.js",
  "js/splash.js",
  "js/store.js",
  "js/sync.js",
  "js/syncCore.js",
  "js/tableData.js",
  "js/tema.js",
  "js/tilePlan.js",
  "js/tsp.js",
  "js/ui.js",
  "js/update.js",
  "js/uploadPlan.js",
  "js/version.js",
  "js/views/alphaIndex.js",
  "js/views/clientView.js",
  "js/views/common.js",
  "js/views/editView.js",
  "js/views/extraViews.js",
  "js/views/fitPlaceholder.js",
  "js/views/historyView.js",
  "js/views/importView.js",
  "js/views/listView.js",
  "js/views/locationHelp.js",
  "js/views/mapControls.js",
  "js/views/mapView.js",
  "js/views/moreView.js",
  "js/views/pickStopsView.js",
  "js/views/reviewCards.js",
  "js/views/reviewView.js",
  "js/views/routeView.js",
  "js/views/sheetDrag.js",
  "js/views/syncView.js",
  "js/views/tableBar.js",
  "js/views/tableCells.js",
  "js/views/tableColumns.js",
  "js/views/tableFilter.js",
  "js/views/tableGrid.js",
  "js/views/tablePopover.js",
  "js/views/tableView.js",
  "manifest.webmanifest",
  "vendor/fonts/figtree-latin-400-normal.woff2",
  "vendor/fonts/figtree-latin-600-normal.woff2",
  "vendor/fonts/figtree-latin-700-normal.woff2",
  "vendor/fonts/figtree-latin-800-normal.woff2",
  "vendor/fonts/figtree-latin-ext-400-normal.woff2",
  "vendor/fonts/figtree-latin-ext-600-normal.woff2",
  "vendor/fonts/figtree-latin-ext-700-normal.woff2",
  "vendor/fonts/figtree-latin-ext-800-normal.woff2",
  "vendor/leaflet/images/layers-2x.png",
  "vendor/leaflet/images/layers.png",
  "vendor/leaflet/images/marker-icon-2x.png",
  "vendor/leaflet/images/marker-icon.png",
  "vendor/leaflet/images/marker-shadow.png",
  "vendor/leaflet/leaflet.css",
  "vendor/leaflet/leaflet.js",
  "vendor/maplibre/leaflet-maplibre-gl.js",
  "vendor/maplibre/maplibre-gl.css",
  "vendor/maplibre/maplibre-gl.js",
  "vendor/markercluster/MarkerCluster.css",
  "vendor/markercluster/leaflet.markercluster.js",
  "vendor/qrcode.mjs",
  "vendor/xlsx.full.min.js"
];

const APP_CACHE = 'app-' + VERSION;
const TILE_CACHE = 'tiles-v2';
const TILE_HOSTS = ['tiles.openfreemap.org', 'tile.openstreetmap.org'];
const MAX_TILES = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    // 'reload': de la web de verdad, no de lo que el navegador tuviera guardado de antes
    await cache.addAll(APP_FILES.map((f) => new Request(f, { cache: 'reload' })));
    // Recién publicada, la web puede dar todavía archivos de la versión anterior: entonces no se
    // instala (se queda la que hay, entera) y el navegador lo vuelve a intentar más tarde
    const v = await cache.match('js/version.js');
    if (!v || !(await v.text()).includes(VERSION)) { await caches.delete(APP_CACHE); throw new Error('versión a medio publicar'); }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if ((key.startsWith('app-') && key !== APP_CACHE) || (key.startsWith('tiles-') && key !== TILE_CACHE)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// La app se abre siempre con lo guardado en el aparato, sin esperar a internet: con mala cobertura
// se abre igual de rápido y nunca se mezclan archivos de dos versiones. Las versiones nuevas se
// bajan enteras por detrás (install) y valen desde la siguiente vez que se abre.
async function appFirst(request) {
  const cache = await caches.open(APP_CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  try {
    return await fetch(request);
  } catch (e) {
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
    if (tileCount++ % 200 === 0) trimTiles(cache); // también al empezar: el navegador lo para a menudo y la cuenta vuelve a cero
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
    event.respondWith(appFirst(req));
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
