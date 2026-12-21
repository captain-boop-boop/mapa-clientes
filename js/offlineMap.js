// Mapa guardado para usar sin cobertura.
// Se baja, cuando él lo pide en Ajustes (ver mapSave.js), el mapa de la Comunidad de Madrid. Cada
// pulsación es una descarga dentro de las normas de OpenFreeMap (ver tilePlan.js): como mucho
// 3.000 trozos y 50 MB, 4 a la vez. Si queda algo, se sigue con otra pulsación sin repetir lo ya
// guardado. Al actualizar uno viejo se vuelven a bajar los trozos y se cambian por los nuevos.

import { kvGet, kvSet } from './store.js';
import { planTiles, planVersion, savedAfterPass, LIMIT_TILES, LIMIT_BYTES, FONTS, RANGES } from './tilePlan.js';

export const SAVED_CACHE = 'mapa-guardado-v1';
const OFM = 'https://tiles.openfreemap.org';
const PARALLEL = 4; // peticiones a la vez, como mucho (norma de OpenFreeMap)
// Se deja de pedir trozos un poco antes de los 50 MB, para que los que ya se están bajando no pasen
const SIZE_MARGIN = PARALLEL * 1024 * 1024;

// La versión del mapa cambia cada semana; se guarda sin ella para que no se pierda al cambiar
export function canonicalTileKey(url) {
  return String(url).replace(/(\/planet\/)[^/]+\/(\d+\/\d+\/\d+\.pbf)/, '$1$2');
}

export async function savedInfo() {
  try { return (await kvGet('mapaGuardado')) || null; } catch (e) { return null; }
}

// Una descarga (lo que falte, hasta los límites). onProgress({done, total, bytes}).
// desde: al actualizar, los trozos guardados antes de esa fecha cuentan como que faltan.
export async function saveMap(points, { onProgress = () => {}, signal, desde = null } = {}) {
  if (!('caches' in window)) throw new Error('Este navegador no puede guardar el mapa.');
  const cache = await caches.open(SAVED_CACHE);
  const tj = await (await fetch(`${OFM}/planet`, { cache: 'no-store', signal })).json();
  const template = tj.tiles && tj.tiles[0];
  if (!template) throw new Error('No se ha podido leer el índice del mapa.');

  // Qué falta por guardar (primero las letras, luego de lejos a cerca)
  const wanted = planTiles(points).map((t) => {
    const [z, x, y] = t.split('/');
    return template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  });
  for (const f of FONTS) for (const r of RANGES) wanted.unshift(`${OFM}/fonts/${encodeURIComponent(f)}/${r}.pbf`);
  const missing = [];
  for (const url of wanted) {
    const hit = await cache.match(canonicalTileKey(url));
    if (!hit || (desde && !((hit.headers.get('X-Guardado') || '') >= desde))) missing.push(url);
  }
  const prev = await savedInfo();
  const pass = (pendientes, cancelado, bytes) => savedAfterPass({
    prev, plan: planVersion(), now: new Date().toISOString(), desde, total: wanted.length, pendientes, cancelado, bytes,
  });
  // Si se cierra la app a mitad, Ajustes dirá «Seguir guardando…»
  if (missing.length) await kvSet('mapaGuardado', pass(missing.length, true, 0));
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
        // Al actualizar, de internet (ni la caché del navegador ni la de la app)
        const res = await fetch(url, { mode: 'cors', signal, cache: desde ? 'reload' : 'default' });
        if (res.status === 404 || res.status === 204) {
          // No hay trozo ahí (mar de nada, sin datos): no es un fallo
        } else if (res.ok) {
          const blob = await res.blob();
          bytes += blob.size;
          await cache.put(canonicalTileKey(url), new Response(blob, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/x-protobuf', 'X-Guardado': new Date().toISOString() } }));
          if (bytes >= LIMIT_BYTES - SIZE_MARGIN) stoppedBySize = true;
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

  const info = pass(Math.max(0, missing.length - done) + failed, !!(signal && signal.aborted), bytes);
  await kvSet('mapaGuardado', info);
  return info;
}
