// Estado compartido entre pantallas: navegación y ruta calculada.
import { state, getClient, emit } from './store.js';
import { hasLocation } from './model.js';
import { getRoute, optimizeOrder } from './routing.js';
import { me, getMyPosition } from './map.js';
import { afterModalClosed } from './ui.js';

// Navegación con el historial del navegador, para que el botón "atrás"
// de Android vuelva a la pantalla anterior.
export async function navigate(hash, { replace = false } = {}) {
  await afterModalClosed();
  const target = hash.startsWith('#') ? hash : '#/' + hash.replace(/^\//, '');
  const depth = (history.state && history.state.depth) || 0;
  if (replace) history.replaceState({ depth }, '', target);
  else history.pushState({ depth: depth + 1 }, '', target);
  window.dispatchEvent(new Event('app:route'));
}

export async function goBack(fallback = '#/mapa') {
  await afterModalClosed();
  const depth = (history.state && history.state.depth) || 0;
  if (depth > 0) history.back();
  else navigate(fallback, { replace: true });
}

export const isWide = () => window.matchMedia('(min-width: 900px)').matches;
// En el ordenador se carga el Excel y se cambian datos; en el móvil solo se
// consultan, se añaden clientes con «Añadir» y se apuntan notas y visitas.
export const isDesktop = () => isWide();

// ---------- Ruta ----------

export const routeInfo = { loading: false, route: null, key: null, start: null, end: null, error: null };

export function routeEnds() {
  const s = state.settings;
  const casa = s.casa && Number.isFinite(s.casa.lat) ? { lat: s.casa.lat, lng: s.casa.lng, kind: 'casa' } : null;
  let start = null;
  if (s.routeStart === 'casa' && casa) start = casa;
  else if (me.pos) start = { lat: me.pos[0], lng: me.pos[1], kind: 'me' };
  let end = null;
  if (s.routeEnd === 'casa' && casa) end = casa;
  else if (s.routeEnd === 'salida' && start) end = { ...start };
  return { start, end };
}

export function routeStops() {
  return state.route.stops.map((id) => getClient(id)).filter((c) => c && !c.borrado);
}

const round = (x) => Math.round(x * 500) / 500; // unos 200 m

function keyFor(points) {
  return points.map((p) => round(p[0]) + ',' + round(p[1])).join(';');
}

let computeSeq = 0;
export async function recomputeRoute(force = false) {
  const stops = routeStops().filter(hasLocation);
  const { start, end } = routeEnds();
  routeInfo.start = start;
  routeInfo.end = end;
  const points = [];
  if (start) points.push([start.lat, start.lng]);
  for (const c of stops) points.push([c.lat, c.lng]);
  if (end) points.push([end.lat, end.lng]);
  const key = keyFor(points);
  if (!force && key === routeInfo.key && (routeInfo.route || points.length < 2)) return routeInfo.route;
  if (points.length < 2) {
    routeInfo.route = null;
    routeInfo.key = key;
    emit('route-geo');
    return null;
  }
  const seq = ++computeSeq;
  routeInfo.loading = true;
  emit('route-geo');
  const r = await getRoute(points);
  if (seq !== computeSeq) return routeInfo.route;
  routeInfo.loading = false;
  routeInfo.route = r;
  routeInfo.key = key;
  routeInfo.hasStart = !!start;
  emit('route-geo');
  return r;
}

// Tramo de llegada a la parada número index (o a la llegada si index es el
// total de paradas): {distance, duration} o null. Las paradas sin posición
// no forman parte de la ruta calculada.
export function legTo(index) {
  const r = routeInfo.route;
  if (!r || !r.legs) return null;
  const stops = routeStops();
  if (index < stops.length && !hasLocation(stops[index])) return null;
  const located = stops.slice(0, index).filter(hasLocation).length;
  const i = routeInfo.hasStart ? located : located - 1;
  return i >= 0 ? r.legs[i] || null : null;
}

export async function bestOrder() {
  const stops = routeStops().filter(hasLocation);
  if (stops.length < 2) return null;
  let { start, end } = routeEnds();
  if (!start && state.settings.routeStart === 'ubicacion') {
    const p = await getMyPosition(8000);
    if (p) start = { lat: p[0], lng: p[1], kind: 'me' };
  }
  const startPt = start ? [start.lat, start.lng] : [stops[0].lat, stops[0].lng];
  let endArg = null;
  if (end) endArg = end.kind === 'casa' ? [end.lat, end.lng] : 'start';
  if (state.settings.routeEnd === 'salida') endArg = 'start';
  const ids = await optimizeOrder(startPt, stops.map((c) => ({ id: c.id, lat: c.lat, lng: c.lng })), endArg);
  const unlocated = state.route.stops.filter((id) => !ids.includes(id));
  return [...ids, ...unlocated];
}
