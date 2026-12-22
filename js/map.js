// El mapa (Leaflet): clientes, ruta, mi posición y el punto que se puede mover.
import { pinWithFace } from './avatar.js';
import { MADRID_CENTER, hasLocation, daysAgo, lastVisit } from './model.js';
import { ICONS } from './icons-data.js';
import { needsReview } from './store.js';
import { buildStyle, shieldImage } from './mapstyle.js';

const L = window.L;

// Mapa de respaldo (imágenes) por si el móvil no puede dibujar el mapa vectorial
const RASTER = {
  // El de OpenStreetMap (CARTO empezó a pedir una clave y pintaba «API KEY REQUIRED» encima)
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  options: {
    maxZoom: 19, crossOrigin: true,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  },
};

function webglOk() {
  try {
    const c = document.createElement('canvas');
    return !!(window.maplibregl && L.maplibreGL && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) {
    return false;
  }
}

let map = null;
let tiles = null;
let cluster = null;
let routeLayer = null;
let highlight = null;
let meMarker = null;
let meCircle = null;
// Texto seguro para Leaflet: un elemento con textContent, nunca una cadena (que Leaflet trata como HTML)
function textNode(t) {
  const span = document.createElement('span');
  span.textContent = t || '';
  return span;
}

let pickMarker = null;
let pickConfirm = null;
let pickHandler = null;
const markers = new Map();
const handlers = { select: () => {}, longpress: () => {}, click: () => {}, me: new Set() };

export const me = { pos: null, accuracy: null, watching: false, error: null, watchId: null };

const PIN_PATH = 'M17 1.5C8.4 1.5 1.5 8.3 1.5 16.8 1.5 28.4 17 42.5 17 42.5S32.5 28.4 32.5 16.8C32.5 8.3 25.6 1.5 17 1.5z';
function pinHtml(color, inner) {
  return `<svg viewBox="0 0 34 44"><path d="${PIN_PATH}" fill="${color}" stroke="#fff" stroke-width="2.2"/>${inner}</svg>`;
}
const INNER_DOT = '<circle cx="17" cy="16.5" r="5.6" fill="#fff"/>';
const INNER_Q = '<text x="17" y="22.5" text-anchor="middle" font-family="Figtree, sans-serif" font-size="17" font-weight="700" fill="#fff">?</text>';
const INNER_CHECK = '<path d="M11 17l4 4 8-8.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>';

// Naranja de «por revisar»: oklch(0.68 0.19 50), más hondo que las autovías del mapa (#ffcf70)
export const PIN_REVIEW = '#ee6a1c';
export const PIN_VISITED = '#2ba376';
export function isVisitedPin(c) { return daysAgo(lastVisit(c)) === 0; }

function clientIcon(c) {
  const approx = c.geo === 'pueblo' || c.geo === 'fallo' || c.geo === 'pendiente';
  const today = daysAgo(lastVisit(c)) === 0;
  // Pin con la cara del cliente; gris con «?» si la posición es aproximada; verde con ✓ si se visitó hoy
  // Prioridad de color: aproximado (gris) < por revisar (naranja, con «!») < visitado hoy (verde)
  const review = needsReview(c);
  const color = today ? PIN_VISITED : review ? PIN_REVIEW : approx ? '#87929d' : '#e2546a';
  const html = pinWithFace(c, { color, badge: today ? 'check' : review ? '!' : approx ? '?' : null });
  return L.divIcon({ html, className: 'pin pin-face', iconSize: [42, 54], iconAnchor: [21, 53], tooltipAnchor: [16, -32] });
}

export function initMap(el, { onSelect, onLongPress, onClick }) {
  handlers.select = onSelect || handlers.select;
  handlers.longpress = onLongPress || handlers.longpress;
  handlers.click = onClick || handlers.click;
  map = L.map(el, {
    zoomControl: false,
    center: MADRID_CENTER,
    zoom: 10,
    minZoom: 6,
    maxZoom: 19,
    worldCopyJump: false,
    tapTolerance: 20,
    zoomSnap: 0.25,
    wheelPxPerZoomLevel: 90,
  });
  L.control.zoom({ position: 'bottomleft', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);
  map.attributionControl.setPrefix(false);
  // Los créditos del mapa, en pequeño: una «i» que se abre al tocarla (enteros, en Ajustes, Acerca de)
  const attr = map.attributionControl.getContainer();
  attr.classList.add('attr-compact');
  attr.tabIndex = 0;
  attr.setAttribute('role', 'button');
  attr.setAttribute('aria-label', 'Créditos del mapa');
  const toggleAttr = (e) => {
    if (attr.classList.contains('open') && e.target.closest && e.target.closest('a')) return;
    attr.classList.toggle('open');
  };
  L.DomEvent.on(attr, 'click', toggleAttr);
  L.DomEvent.on(attr, 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleAttr(e); } });
  setStyle();
  cluster = L.markerClusterGroup({
    maxClusterRadius: 48,
    disableClusteringAtZoom: 15,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    // Los grupos llevan el texto «3 clientes» para no confundirlos con las paradas de la ruta (1, 2, 3…)
    iconCreateFunction: (cl) => {
      const n = cl.getChildCount();
      const w = 70 + String(n).length * 9;
      return L.divIcon({ html: `<div><b>${n}</b> clientes</div>`, className: 'marker-cluster', iconSize: [w, 36] });
    },
  });
  map.addLayer(cluster);
  routeLayer = L.layerGroup().addTo(map);
  map.on('zoomend', updateNameLabels);
  updateNameLabels();
  map.on('contextmenu', (e) => { if (!pickMarker) handlers.longpress(e.latlng); });
  map.on('click', (e) => {
    if (pickMarker) {
      const ll = e.latlng;
      const move = () => { if (!pickMarker) return; pickMarker.setLatLng(ll); pickHandler && pickHandler(ll); };
      if (pickConfirm) Promise.resolve(pickConfirm(ll)).then((ok) => { if (ok) move(); });
      else move();
    }
    else handlers.click(e.latlng);
  });
  return map;
}

export function getMap() { return map; }
export function isPicking() { return !!pickMarker; }

export let mapKind = null; // 'vector' | 'raster'

function useRaster() {
  if (tiles) map.removeLayer(tiles);
  tiles = L.tileLayer(RASTER.url, RASTER.options).addTo(map);
  mapKind = 'raster';
}

function useVector() {
  if (tiles) map.removeLayer(tiles);
  const layer = L.maplibreGL({ style: buildStyle(), interactive: false, fadeDuration: 150, maxTileCacheSize: 400 });
  layer.addTo(map);
  tiles = layer;
  mapKind = 'vector';
  const gl = layer.getMaplibreMap();
  // Cartelitos de carretera: se dibujan aquí, sin descargar imágenes
  gl.on('styleimagemissing', (e) => {
    if (!e.id.startsWith('cartel-') || gl.hasImage(e.id)) return;
    const sh = shieldImage(e.id);
    gl.addImage(e.id, sh.image, sh.options);
  });
  // Si el servidor del mapa no responde al arrancar, se usa el de respaldo
  let loaded = false;
  let errors = 0;
  gl.on('load', () => { loaded = true; });
  gl.on('error', (e) => {
    const msg = String((e && e.error && e.error.message) || '');
    if (loaded || /glyph|font/i.test(msg)) return;
    errors++;
    if (errors >= 3 && navigator.onLine !== false && tiles === layer) useRaster();
  });
  // Con la app en segundo plano el mapa no se dibuja: esos ratos no cuentan
  const watchdog = () => {
    if (loaded || tiles !== layer) return;
    if (document.hidden) { document.addEventListener('visibilitychange', () => setTimeout(watchdog, 15000), { once: true }); return; }
    if (navigator.onLine !== false) useRaster();
  };
  setTimeout(watchdog, 15000);
}

export function setStyle() {
  if (webglOk()) {
    try { useVector(); return; } catch (e) { console.warn('Mapa vectorial no disponible', e); }
  }
  useRaster();
}

// Nombres de los clientes junto a sus puntos cuando se acerca el mapa
function updateNameLabels() {
  if (!map) return;
  map.getContainer().classList.toggle('show-names', map.getZoom() >= 14.5);
}

export function refresh() {
  if (!map) return;
  map.invalidateSize({ pan: false });
}

export function renderClients(clients, hiddenIds = new Set()) {
  if (!cluster) return;
  cluster.clearLayers();
  markers.clear();
  const list = [];
  for (const c of clients) {
    if (!hasLocation(c) || hiddenIds.has(c.id)) continue;
    const m = L.marker([c.lat, c.lng], { icon: clientIcon(c), title: c.nombre, keyboard: true, riseOnHover: true });
    // Siempre como texto (nunca HTML): un nombre raro en el Excel no puede ejecutar nada
    m.bindTooltip(textNode(c.nombre), { permanent: true, direction: 'right', offset: [2, 0], className: 'pin-label', interactive: false });
    m.on('click', () => handlers.select(c.id));
    markers.set(c.id, m);
    list.push(m);
  }
  cluster.addLayers(list);
}

export function setHighlight(c) {
  if (highlight) { map.removeLayer(highlight); highlight = null; }
  if (c && hasLocation(c)) {
    highlight = L.circleMarker([c.lat, c.lng], { radius: 26, color: '#f67280', weight: 4, fill: false, interactive: false }).addTo(map);
  }
}

// Centra un punto dejando sitio abajo para la tarjeta
export function focusPoint(lat, lng, zoom = null, bottomPx = 0, tries = 0) {
  if (!map || !Number.isFinite(+lat) || !Number.isFinite(+lng)) return;
  // Sin tamaño (justo al cambiar de pantalla) el vuelo de Leaflet calcula posiciones imposibles:
  // se espera a que el mapa tenga su sitio
  map.invalidateSize({ pan: false });
  const size = map.getSize();
  if (size.x < 40 || size.y < 40) {
    if (tries < 20) setTimeout(() => focusPoint(lat, lng, zoom, bottomPx, tries + 1), 50);
    return;
  }
  const z = zoom === null ? Math.max(map.getZoom(), 15) : zoom;
  const offsetY = bottomPx && size.y > 300 ? Math.min(bottomPx / 2, size.y / 3) : 0;
  const p = map.project([lat, lng], z).add([0, offsetY]);
  const target = map.unproject(p, z);
  const far = map.getCenter().distanceTo(target) > 1500 || Math.abs(map.getZoom() - z) > 1.5;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Lejos: el mapa se aleja un poco y vuela hasta el cliente; cerca: se desliza
  if (far && !reduced) map.flyTo(target, z, { duration: 0.9, easeLinearity: 0.2 });
  else map.setView(target, z, { animate: !reduced });
}

export function fitPoints(points, padding = 40, tries = 0) {
  if (!map) return;
  points = (points || []).filter((p) => p && Number.isFinite(+p[0]) && Number.isFinite(+p[1]));
  if (!points.length) return;
  // Si el mapa aún no tiene su tamaño (justo al cambiar de pantalla), espera un poco:
  // encuadrar en un mapa sin tamaño da posiciones imposibles
  map.invalidateSize();
  const size = map.getSize();
  if (size.x <= padding * 2 + 20 || size.y <= padding * 2 + 20) {
    if (tries < 20) { setTimeout(() => fitPoints(points, padding, tries + 1), 50); return; }
    padding = 0;
  }
  if (points.length === 1) { map.setView(points[0], 15); return; }
  map.fitBounds(L.latLngBounds(points), { padding: [padding, padding], maxZoom: 16 });
}

export function zoomToCluster(id) {
  const m = markers.get(id);
  if (m && cluster) cluster.zoomToShowLayer(m, () => {});
}

// ---------- Ruta ----------

function stopIcon(n, cls) {
  return L.divIcon({ html: `<div class="pin-num ${cls}">${Number(n) || ''}</div>`, className: '', iconSize: [34, 34], iconAnchor: [17, 17] });
}
/**
 * @param route {coords:[[lat,lng]], source}
 * @param stops [{id, lat, lng, nombre, visited, current}]
 * @param ends {start:{lat,lng,kind}|null, end:{lat,lng,kind}|null}
 */
export function drawRoute(route, stops, ends = {}) {
  if (!routeLayer) return;
  routeLayer.clearLayers();
  if (route && route.coords && route.coords.length > 1) {
    const dashed = route.source !== 'osrm';
    L.polyline(route.coords, { color: '#ffffff', weight: 10, opacity: 0.95, interactive: false }).addTo(routeLayer);
    L.polyline(route.coords, { color: '#355c7d', weight: 5.5, opacity: 0.95, dashArray: dashed ? '2 10' : null, interactive: false }).addTo(routeLayer);
  }
  stops.forEach((s, i) => {
    if (!Number.isFinite(s.lat)) return;
    const cls = s.visited ? 'visited' : s.current ? 'current' : '';
    const m = L.marker([s.lat, s.lng], { icon: stopIcon(i + 1, cls), zIndexOffset: 1000 + (s.current ? 500 : 0), title: s.nombre });
    m.bindTooltip(textNode(s.nombre), { permanent: true, direction: 'right', offset: [16, 0], className: 'pin-label', interactive: false });
    m.on('click', () => handlers.select(s.id));
    m.addTo(routeLayer);
  });
}

export function clearRoute() { if (routeLayer) routeLayer.clearLayers(); }

// ---------- Mi posición ----------

export function onMe(fn) { handlers.me.add(fn); return () => handlers.me.delete(fn); }

function meIcon() { return L.divIcon({ html: '<div class="me"></div>', className: '', iconSize: [22, 22], iconAnchor: [11, 11] }); }

export function startLocating() {
  if (me.watching || !navigator.geolocation) {
    if (!navigator.geolocation) { me.error = 'unsupported'; handlers.me.forEach((f) => f(me)); }
    return;
  }
  me.watching = true;
  me.watchId = navigator.geolocation.watchPosition((p) => {
    me.pos = [p.coords.latitude, p.coords.longitude];
    me.accuracy = p.coords.accuracy;
    me.error = null;
    if (map) {
      if (!meMarker) {
        meCircle = L.circle(me.pos, { radius: me.accuracy, color: '#355c7d', weight: 1, fillOpacity: 0.1, interactive: false }).addTo(map);
        meMarker = L.marker(me.pos, { icon: meIcon(), interactive: false, zIndexOffset: 2000, keyboard: false }).addTo(map);
      } else {
        meMarker.setLatLng(me.pos);
        meCircle.setLatLng(me.pos).setRadius(me.accuracy);
      }
    }
    handlers.me.forEach((f) => f(me));
  }, (err) => {
    // 1: el móvil no da permiso; 2: la ubicación del móvil está apagada; 3: tarda demasiado
    me.error = err.code === 1 ? 'denied' : err.code === 2 ? 'unavailable' : 'timeout';
    if (err.code === 1) { me.watching = false; navigator.geolocation.clearWatch(me.watchId); watchPermission(); }
    handlers.me.forEach((f) => f(me));
  }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
}

// Vuelve a empezar a seguir la posición (tras activar la ubicación)
export function restartLocating() {
  if (me.watching && navigator.geolocation) navigator.geolocation.clearWatch(me.watchId);
  me.watching = false;
  me.error = null;
  startLocating();
}

// ¿El móvil ya ha dicho que no? (sin preguntar nada; si no se sabe, se intenta)
export async function locationDenied() {
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state === 'denied'; } catch (e) { return false; }
}

// Si después se da permiso (en los ajustes, o con el botón del navegador), sale la posición sola
let permWatched = false;
async function watchPermission() {
  if (permWatched || !navigator.permissions) return;
  try {
    const p = await navigator.permissions.query({ name: 'geolocation' });
    permWatched = true;
    p.addEventListener('change', () => { if (p.state === 'granted' && !me.watching) restartLocating(); });
  } catch (e) { /* sin aviso de cambios: se activa al tocar «Probar otra vez» */ }
}

// Devuelve la posición actual (espera a la primera lectura si hace falta)
export function getMyPosition(timeoutMs = 15000) {
  if (me.pos) return Promise.resolve(me.pos);
  startLocating();
  return new Promise((resolve) => {
    const t = setTimeout(() => { off(); resolve(null); }, timeoutMs);
    const off = onMe((m) => {
      if (m.pos) { clearTimeout(t); off(); resolve(m.pos); }
      else if (m.error === 'denied' || m.error === 'unavailable' || m.error === 'unsupported') { clearTimeout(t); off(); resolve(null); }
    });
  });
}

// ---------- Punto para colocar a mano ----------

// Avisa cuando empieza o acaba la colocación a mano (true / false), para que los
// botones de encima del mapa del ordenador se aparten mientras tanto
const pickListeners = new Set();
export function onPickChange(fn) { pickListeners.add(fn); return () => pickListeners.delete(fn); }
function pickChanged() {
  for (const fn of pickListeners) { try { fn(!!pickMarker); } catch (e) { console.error(e); } }
}

// confirmTap: si se da, se pregunta antes de mover el punto con un toque en el mapa
export function startPick(latlng, onChange, { confirmTap = null } = {}) {
  stopPick();
  pickConfirm = confirmTap;
  const start = latlng || map.getCenter();
  pickMarker = L.marker(start, {
    draggable: true, autoPan: true, zIndexOffset: 3000,
    icon: L.divIcon({ html: pinHtml('#f67280', '<circle cx="17" cy="16.5" r="5.6" fill="#1f2933"/>'), className: 'pin', iconSize: [34, 44], iconAnchor: [17, 43] }),
  }).addTo(map);
  pickHandler = onChange;
  pickMarker.on('dragend', () => onChange && onChange(pickMarker.getLatLng()));
  pickChanged();
  return pickMarker;
}

export function movePick(latlng) {
  if (pickMarker) pickMarker.setLatLng(latlng);
}

export function stopPick() {
  if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; pickHandler = null; pickChanged(); }
}
