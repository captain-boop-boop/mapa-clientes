// Mapa guardado para usar sin cobertura.
// Se baja el mapa de la Comunidad de Madrid con todas sus calles. Lo lanza autoSave.js solo,
// en segundo plano. Si queda algo, se sigue la próxima vez sin repetir lo ya guardado.

import { kvGet, kvSet } from './store.js';
import { planTiles, planVersion, isMapComplete, LIMIT_TILES, LIMIT_BYTES } from './tilePlan.js';

export const SAVED_CACHE = 'mapa-guardado-v1';
const OFM = 'https://tiles.openfreemap.org';
const PARALLEL = 4;
const FONTS = ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'];
const RANGES = ['0-255', '256-511', '8192-8447'];

// La versión del mapa cambia cada semana; se guarda sin ella para que no se pierda al cambiar
export function canonicalTileKey(url) {
  return String(url).replace(/(\/planet\/)[^/]+\/(\d+\/\d+\/\d+\.pbf)/, '$1$2');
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
  let failed = 0;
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
        if (res.status === 404 || res.status === 204) {
          // No hay trozo ahí (mar de nada, sin datos): no es un fallo
        } else if (res.ok) {
          const blob = await res.blob();
          bytes += blob.size;
          await cache.put(canonicalTileKey(url), new Response(blob, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/x-protobuf', 'X-Guardado': new Date().toISOString() } }));
          if (bytes >= LIMIT_BYTES) stoppedBySize = true;
        } else failed++;
      } catch (e) {
        if (signal && signal.aborted) return;
        failed++;
      }
      done++;
      onProgress({ done, total: batch.length, bytes });
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));

  const prev = (await savedInfo()) || { tiles: 0, bytes: 0 };
  const left = missing.length - done;
  const cancelado = !!(signal && signal.aborted);
  const pendientes = Math.max(0, left) + failed;
  const info = {
    fecha: new Date().toISOString(),
    tiles: (prev.tiles || 0) + done - failed,
    bytes: (prev.bytes || 0) + bytes,
    pendientes,
    completo: isMapComplete({ pendientes, total: wanted.length, stoppedBySize, cancelado }),
    plan: planVersion(),
    cancelado,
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
