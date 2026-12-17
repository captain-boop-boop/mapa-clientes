// Qué trozos del mapa se guardan para usarlo sin cobertura. Solo cálculo, sin el navegador ni
// los datos de la app: se puede probar en Node. La descarga está en offlineMap.js.

export const REGION = { w: -4.58, s: 39.88, e: -3.05, n: 41.17 }; // Comunidad de Madrid y algo de margen
export const LIMIT_TILES = 9000; // trozos por descarga
export const LIMIT_BYTES = 250 * 1024 * 1024;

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
