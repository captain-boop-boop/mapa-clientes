// Rutas en coche con OSRM (OpenStreetMap) y enlaces a Google Maps.
// Si no hay conexión, se estima en línea recta.

import { haversine } from './model.js';
import { solveOrder } from './tsp.js';

export const OSRM_SERVERS = [
  'https://router.project-osrm.org',
  'https://routing.openstreetmap.de/routed-car',
];

const ROAD_FACTOR = 1.35; // la carretera nunca va en línea recta
const AVG_SPEED = 11.5; // m/s, unos 41 km/h de media por la Comunidad

async function fetchJson(url, fetchFn, timeoutMs = 9000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    if (t) clearTimeout(t);
  }
}

const coordStr = (points) => points.map((p) => `${p[1].toFixed(6)},${p[0].toFixed(6)}`).join(';');

export function estimateMatrix(points) {
  const n = points.length;
  const distances = [];
  const durations = [];
  for (let i = 0; i < n; i++) {
    distances.push([]);
    durations.push([]);
    for (let j = 0; j < n; j++) {
      const d = i === j ? 0 : haversine(points[i], points[j]) * ROAD_FACTOR;
      distances[i].push(d);
      durations[i].push(d / AVG_SPEED);
    }
  }
  return { distances, durations, source: 'estimada' };
}

export async function getMatrix(points, fetchFn = globalThis.fetch?.bind(globalThis)) {
  if (fetchFn) {
    for (const base of OSRM_SERVERS) {
      try {
        const data = await fetchJson(`${base}/table/v1/driving/${coordStr(points)}?annotations=duration,distance`, fetchFn);
        const n = points.length;
        const okShape = (m) => Array.isArray(m) && m.length === n && m.every((row) => Array.isArray(row) && row.length === n);
        if (data.code === 'Ok' && okShape(data.durations)) {
          // Sustituye huecos (null) por estimaciones
          const est = estimateMatrix(points);
          const fix = (m, e) => m.map((row, i) => row.map((v, j) => (v === null || v === undefined ? e[i][j] : v)));
          return {
            durations: fix(data.durations, est.durations),
            distances: okShape(data.distances) ? fix(data.distances, est.distances) : est.distances,
            source: 'osrm',
          };
        }
      } catch (e) { /* probar el siguiente servidor */ }
    }
  }
  return estimateMatrix(points);
}

export function estimateRoute(points) {
  const legs = [];
  for (let i = 1; i < points.length; i++) {
    const d = haversine(points[i - 1], points[i]) * ROAD_FACTOR;
    legs.push({ distance: d, duration: d / AVG_SPEED });
  }
  return {
    coords: points.map((p) => [p[0], p[1]]),
    legs,
    distance: legs.reduce((a, l) => a + l.distance, 0),
    duration: legs.reduce((a, l) => a + l.duration, 0),
    source: 'estimada',
  };
}

export async function getRoute(points, fetchFn = globalThis.fetch?.bind(globalThis)) {
  if (points.length < 2) return { coords: points, legs: [], distance: 0, duration: 0, source: 'estimada' };
  if (fetchFn) {
    for (const base of OSRM_SERVERS) {
      try {
        const data = await fetchJson(`${base}/route/v1/driving/${coordStr(points)}?overview=full&geometries=geojson&steps=false`, fetchFn);
        if (data.code === 'Ok' && data.routes && data.routes[0] && data.routes[0].legs && data.routes[0].legs.length === points.length - 1) {
          const r = data.routes[0];
          return {
            coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
            legs: r.legs.map((l) => ({ distance: l.distance, duration: l.duration })),
            distance: r.distance,
            duration: r.duration,
            source: 'osrm',
          };
        }
      } catch (e) { /* probar el siguiente servidor */ }
    }
  }
  return estimateRoute(points);
}

/**
 * Calcula el mejor orden.
 * @param start [lat,lng]
 * @param stops [{id, lat, lng}]
 * @param end [lat,lng] | 'start' | null
 * @returns ids en el mejor orden
 */
export async function optimizeOrder(start, stops, end, fetchFn) {
  if (stops.length <= 1) return stops.map((s) => s.id);
  const points = [start, ...stops.map((s) => [s.lat, s.lng])];
  let endIdx = null;
  if (end === 'start') endIdx = 0;
  else if (Array.isArray(end)) { points.push(end); endIdx = points.length - 1; }
  const m = await getMatrix(points, fetchFn);
  const visits = stops.map((_, i) => i + 1);
  const order = solveOrder(m.durations, visits, endIdx);
  return order.map((i) => stops[i - 1].id);
}

// ---------- Google Maps ----------

const ll = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;

// Abre Google Maps navegando directamente hacia un punto desde donde esté.
export function googleNavigateUrl(dest) {
  return `https://www.google.com/maps/dir/?api=1&destination=${ll(dest)}&travelmode=driving&dir_action=navigate`;
}

// Ruta completa con paradas. Google Maps admite como mucho 9 paradas intermedias.
export const GOOGLE_MAX_WAYPOINTS = 9;
// Si hay más, se abren las 10 primeras paradas y el resto en otra tanda.
export function googleRouteUrl(points, origin = null) {
  const pts = points.slice(0, GOOGLE_MAX_WAYPOINTS + 1);
  const dest = pts[pts.length - 1];
  const way = pts.slice(0, -1);
  let url = `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${ll(dest)}`;
  if (origin) url += `&origin=${ll(origin)}`;
  if (way.length) url += `&waypoints=${encodeURIComponent(way.map(ll).join('|'))}`;
  return url;
}

export function googlePlaceUrl(p) {
  return `https://www.google.com/maps/search/?api=1&query=${ll(p)}`;
}
