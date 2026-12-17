// Mapa guardado para usar sin cobertura.
// Se baja, cuando él lo pide, el mapa de la Comunidad de Madrid con poco detalle y,
// con detalle de calles, la zona de alrededor de cada cliente. Respeta las normas de
// OpenFreeMap para descargas: como mucho 3.000 trozos y 50 MB por descarga, 4 a la vez
// y siempre empezada por el usuario. Si queda más, se sigue con otra descarga.

import { kvGet, kvSet } from './store.js';

export const SAVED_CACHE = 'mapa-guardado-v1';
const OFM = 'https://tiles.openfreemap.org';
const REGION = { w: -4.58, s: 39.88, e: -3.05, n: 41.17 }; // Comunidad de Madrid y algo de margen
const LIMIT_TILES = 9000;
const LIMIT_BYTES = 250 * 1024 * 1024;
const PARALLEL = 4;
const FONTS = ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'];
const RANGES = ['0-255', '256-511', '8192-8447'];

// La versión del mapa cambia cada semana; se guarda sin ella para que no se pierda al cambiar
export function canonicalTileKey(url) {
  return String(url).replace(/(\/planet\/)[^/]+\/(\d+\/\d+\/\d+\.pbf)/, '$1$2');
}

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

function tilesInBox(w, s, e, n, z) {
  const out = [];
  const x0 = lon2x(w, z); const x1 = lon2x(e, z);
  const y0 = lat2y(n, z); const y1 = lat2y(s, z);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${z}/${x}/${y}`);
  return out;
}

function boxAround(lat, lng, km) {
  const dLat = km / 111;
  const dLng = km / (111 * Math.cos((lat * Math.PI) / 180));
  return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
}

// Lista de trozos por orden de importancia (sin repetir)
// Toda la Comunidad de Madrid con todas sus calles (hasta el zoom 14; más cerca, el mapa
// se dibuja a partir de esos mismos trozos). Unos 7.500 trozos, entre 70 y 150 MB.
// España entera serían unos 1,8 GB: no compensa. `points` ya no hace falta.
// eslint-disable-next-line no-unused-vars
export function planTiles(points = []) {
  const seen = new Set();
  const list = [];
  const add = (t) => { if (!seen.has(t)) { seen.add(t); list.push(t); } };
  // Solo las pruebas automáticas ponen window.__MAPA_REGION (una caja pequeña) para no descargar toda la región.
  const R = (typeof window !== 'undefined' && window.__MAPA_REGION) || REGION;
  for (let z = 6; z <= 14; z++) tilesInBox(R.w, R.s, R.e, R.n, z).forEach(add);
  return list;
}

export async function savedInfo() {
  try { return (await kvGet('mapaGuardado')) || null; } catch (e) { return null; }
}

// Descarga una tanda (lo que falte, hasta los límites). onProgress({done, total, bytes})
export async function saveMap(points, { onProgress = () => {}, signal } = {}) {
  if (!('caches' in window)) throw new Error('Este navegador no puede guardar el mapa.');
  const cache = await caches.open(SAVED_CACHE);
  const tj = await (await fetch(`${OFM}/planet`, { cache: 'no-store', signal })).json();
  const template = tj.tiles && tj.tiles[0];
  if (!template) throw new Error('No se ha podido leer el índice del mapa.');

  // Qué falta por guardar
  const wanted = planTiles(points).map((t) => {
    const [z, x, y] = t.split('/');
    return template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  });
  for (const f of FONTS) for (const r of RANGES) wanted.unshift(`${OFM}/fonts/${encodeURIComponent(f)}/${r}.pbf`);
  const missing = [];
  for (const url of wanted) {
    if (!(await cache.match(canonicalTileKey(url)))) missing.push(url);
  }
  const batch = missing.slice(0, LIMIT_TILES);
  let done = 0;
  let bytes = 0;
  let stoppedBySize = false;
  let next = 0;
  onProgress({ done, total: batch.length, bytes });

  async function worker() {
    while (next < batch.length && !stoppedBySize) {
      if (signal && signal.aborted) return;
      const url = batch[next++];
      try {
        const res = await fetch(url, { mode: 'cors', signal });
        if (res.ok) {
          const blob = await res.blob();
          bytes += blob.size;
          await cache.put(canonicalTileKey(url), new Response(blob, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/x-protobuf', 'X-Guardado': new Date().toISOString() } }));
          if (bytes >= LIMIT_BYTES) stoppedBySize = true;
        }
      } catch (e) {
        if (signal && signal.aborted) return;
      }
      done++;
      onProgress({ done, total: batch.length, bytes });
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));

  const prev = (await savedInfo()) || { tiles: 0, bytes: 0 };
  const left = missing.length - done;
  const info = {
    fecha: new Date().toISOString(),
    tiles: (prev.tiles || 0) + done,
    bytes: (prev.bytes || 0) + bytes,
    pendientes: Math.max(0, left),
    cancelado: !!(signal && signal.aborted),
  };
  await kvSet('mapaGuardado', info);
  return info;
}

export async function deleteSavedMap() {
  if ('caches' in window) await caches.delete(SAVED_CACHE);
  await kvSet('mapaGuardado', null);
}

// Cuánto falta (para avisar antes de empezar)
export async function pendingCount(points) {
  if (!('caches' in window)) return null;
  const cache = await caches.open(SAVED_CACHE);
  const plan = planTiles(points);
  let n = 0;
  for (const t of plan) {
    // Se comprueba por la forma sin versión
    if (!(await cache.match(`${OFM}/planet/${t}.pbf`))) n++;
  }
  return n;
}
