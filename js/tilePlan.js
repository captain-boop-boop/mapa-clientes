// Qué trozos del mapa se guardan para usarlo sin cobertura y qué dice Ajustes de ello. Solo
// cálculo, sin el navegador ni los datos de la app: se puede probar en Node. La descarga está en
// offlineMap.js y el botón de Ajustes, en mapSave.js.

export const REGION = { w: -4.58, s: 39.88, e: -3.05, n: 41.17 }; // Comunidad de Madrid y algo de margen

// Normas de OpenFreeMap (https://openfreemap.org/tos/): no se puede bajar el mapa de forma
// automática, salvo descargas para usarlo sin internet de «at most 3,000 tiles and at most 50 MB»,
// «made with at most 4 parallel requests», y cada una «started by the user». Por eso el mapa solo
// se guarda cuando él pulsa el botón de Ajustes, cada pulsación es una descarga dentro de estos
// límites (4 a la vez, ver PARALLEL en offlineMap.js) y lo que quede se sigue con otra pulsación.
export const LIMIT_TILES = 3000; // trozos por descarga (las letras del mapa cuentan)
export const LIMIT_BYTES = 50 * 1024 * 1024; // por descarga

// Las letras del mapa (también se guardan, cuentan como trozos)
export const FONTS = ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'];
export const RANGES = ['0-255', '256-511', '8192-8447'];

// Zooms que se guardan (de lejos a cerca)
const ZOOM_MIN = 6;
const ZOOM_MAX = 13;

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

// Lista de trozos por orden de importancia (sin repetir): de lejos a cerca, así que si una
// descarga llega al límite de tamaño, lo que queda para la siguiente es lo de más cerca.
// Toda la Comunidad de Madrid hasta el zoom 13: unos 1.950 trozos y unos 40 MB, una sola
// descarga. Más cerca, el mapa se dibuja a partir de esos mismos trozos (con menos detalle).
// Hasta el zoom 14 serían unos 7.500 trozos: no cabe en una descarga. `points` ya no hace falta.
// eslint-disable-next-line no-unused-vars
export function planTiles(points = []) {
  const seen = new Set();
  const list = [];
  const add = (t) => { if (!seen.has(t)) { seen.add(t); list.push(t); } };
  // Solo las pruebas automáticas ponen window.__MAPA_REGION (una caja pequeña) para no descargar toda la región.
  const R = (typeof window !== 'undefined' && window.__MAPA_REGION) || REGION;
  for (let z = ZOOM_MIN; z <= ZOOM_MAX; z++) tilesInBox(R.w, R.s, R.e, R.n, z).forEach(add);
  return list;
}

// Versión del plan: cambia si cambian la región, los zooms o los límites. Se guarda con el mapa
// para saber si lo que hay guardado es de este plan o de uno anterior.
export const PLAN_ZOOMS = `${ZOOM_MIN}-${ZOOM_MAX}`;
export function planVersion() {
  const R = (typeof window !== 'undefined' && window.__MAPA_REGION) || REGION;
  return `z${PLAN_ZOOMS}|${R.w},${R.s},${R.e},${R.n}|${LIMIT_TILES}|${LIMIT_BYTES}`;
}

// ¿Cuenta como guardado lo que dejó una descarga? Sí si no falta nada o si faltan muy pocos
// trozos (hasta el 1 % del plan, p. ej. fallos de red sueltos). Si se llegó al límite de tamaño,
// o la paró él o la falta de conexión, queda a medias: se sigue cuando vuelva a pulsar.
export function isMapComplete({ pendientes, total, cancelado = false }) {
  if (cancelado) return false;
  if (pendientes <= 0) return true;
  return pendientes <= Math.ceil(total * 0.01);
}

// ¿Datos del móvil? Cuando el navegador dice que la conexión es de datos o pide ahorrar datos.
// connection es navigator.connection (o null si el navegador no lo tiene).
export function isOnMobileData(connection) {
  return !!connection && (connection.type === 'cellular' || connection.saveData === true);
}

// Un mapa guardado hace más de esto conviene actualizarlo (calles nuevas)
export const MAX_AGE_DAYS = 90;
const DAY = 86400000;

// Qué hay guardado. saved es lo que se guarda con el mapa ({ plan, completo, guardado, … }) o null.
// guardado: cuándo quedó entero por última vez (también mientras se actualiza, porque lo de
// antes sigue ahí). Lo guardado con otro plan cuenta como sin guardar.
export function mapSaveState({ saved, plan, now = new Date() }) {
  if (!saved || saved.plan !== plan) return { kind: 'none', guardado: null, viejo: false };
  const guardado = saved.guardado || (saved.completo ? saved.fecha : null) || null;
  const viejo = !!guardado && new Date(now) - new Date(guardado) > MAX_AGE_DAYS * DAY;
  const kind = !saved.completo ? 'partial' : viejo ? 'old' : 'saved';
  return { kind, guardado, viejo };
}

// «21 de diciembre» (con el año si no es el de ahora)
export function savedDateText(iso, now = new Date()) {
  const d = new Date(iso);
  const opts = { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) };
  return new Intl.DateTimeFormat('es-ES', opts).format(d);
}

// La línea de Ajustes que dice cómo está el mapa
export function mapStatusText({ busy = false, pct = 0, saved, plan, now = new Date() }) {
  if (busy) return `Mapa sin internet: guardándose, ${pct} %`;
  const st = mapSaveState({ saved, plan, now });
  if (!st.guardado) return 'Mapa sin internet: sin guardar';
  return `Mapa sin internet: guardado el ${savedDateText(st.guardado, now)}${st.viejo ? ' (conviene actualizarlo)' : ''}`;
}

// El botón de Ajustes: guardar, seguir lo que quedó a medias o actualizar uno viejo
export function mapRowText({ saved, plan, now = new Date() }) {
  const { kind } = mapSaveState({ saved, plan, now });
  if (kind === 'partial') return 'Seguir guardando el mapa sin internet';
  if (kind === 'old') return 'Actualizar el mapa sin internet';
  return 'Guardar el mapa sin internet';
}

// Lo que se guarda con el mapa al acabar una descarga. prev: lo que había (o null). desde: si es
// una actualización, cuándo empezó (los trozos guardados antes de esa fecha se vuelven a bajar).
// total: trozos del plan (con las letras); pendientes: los que faltan; bytes: lo bajado ahora.
export function savedAfterPass({ prev, plan, now, desde = null, total, pendientes, cancelado = false, bytes = 0 }) {
  const same = !!prev && prev.plan === plan;
  const completo = isMapComplete({ pendientes, total, cancelado });
  // Cuándo quedó entero: lo de antes si ya lo estaba y no se volvió a bajar (solo se completaron
  // huecos); ahora si queda entero por primera vez o al acabar una actualización
  let guardado = same ? prev.guardado || (prev.completo ? prev.fecha : null) || null : null;
  if (completo && (desde || !guardado)) guardado = now;
  return {
    fecha: now,
    guardado,
    desde: completo ? null : desde,
    tiles: Math.max(0, total - pendientes),
    bytes: (same && !desde ? prev.bytes || 0 : 0) + bytes,
    pendientes,
    completo,
    plan,
    cancelado,
  };
}
