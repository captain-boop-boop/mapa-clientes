// La «hoja»: cómo está montada la tabla de clientes (columnas, su orden y sus títulos).
// Viaja cifrada junto a los clientes, así que ordenador y móvil la comparten.
// Sin DOM: se puede probar en Node.
//
// Columna: { id, title, key }. `id` no cambia nunca (aunque se renombre la columna);
// `key` dice a qué dato apunta: un campo del cliente ('nombre', 'observaciones'…)
// o una columna propia ('extra:<id>').
import { uid, after } from './model.js';
import { isAppOnlyHeader, isSentenceHeader } from './excel.js';

// Datos que no son una columna de la tabla: van dentro de la dirección o los pone la app
export const NOT_COLUMNS = ['numero', 'lat', 'lng', 'appId'];
// Columna sin título en su Excel: se lee como «Columna A», «Columna B»…
export const UNNAMED = /^Columna [A-Z]+$/;

// Cómo se llama en la app una columna sin título (en el Excel descargado sigue vacía)
export const UNTITLED = '#';
export const NOTES_TITLE = 'Observaciones';

// El título de una columna al montar la hoja con su Excel: el de su cabecera, salvo la
// columna sin título (vacía) y la de notas con una frase por título, que pasa a «Observaciones».
// El id sigue siendo la cabecera original, para reconocer su Excel de siempre.
export function titleFromHeader(h, key) {
  if (UNNAMED.test(h)) return '';
  return key === 'observaciones' && isSentenceHeader(h) ? NOTES_TITLE : h;
}

// Instalaciones de antes: la hoja se montó cuando la columna de notas aún tomaba de título la frase
// de su Excel. Si sigue así (título igual al id, que es su cabecera, y es una frase), pasa a
// «Observaciones»; el id no cambia, así su Excel de siempre se sigue reconociendo. Una columna que
// él renombró (título distinto del id) no se toca. Devuelve la misma hoja si no hay nada que hacer.
// La fecha va justo detrás de la de la hoja (no la de ahora): es el mismo cambio en todos los
// aparatos, y en uno que aún no tenga lo último del otro no gana a un cambio de columnas posterior.
export function notesTitleMigrated(hoja, now) {
  if (!hoja || !Array.isArray(hoja.cols)) return hoja;
  const i = hoja.cols.findIndex((c) => c.key === 'observaciones' && c.title === c.id && isSentenceHeader(c.title));
  if (i < 0) return hoja;
  const cols = hoja.cols.map((c, k) => (k === i ? { ...c, title: NOTES_TITLE } : c));
  return { ...hoja, cols, mod: hoja.mod ? after(hoja.mod) : now };
}

// Un id que no esté ya cogido: «Zona», y si hay otra «Zona», «Zona (2)»…
export function uniqueId(title, taken) {
  let id = title;
  for (let n = 2; taken.has(id); n++) id = `${title} (${n})`;
  taken.add(id);
  return id;
}

// Ids de columna para unos títulos: dos columnas con el mismo título no comparten id
// (el título se queda igual para que el Excel salga idéntico)
export function uniqueIds(headers, taken = new Set()) {
  return headers.map((h) => uniqueId(h, taken));
}

export function sheetFromImport(headers, mapping, topRows, widths, now) {
  const fieldOfCol = {};
  for (const [k, col] of Object.entries(mapping || {})) {
    if (col !== undefined && col !== null && col !== '') fieldOfCol[col] = k;
  }
  const ids = uniqueIds(headers);
  const cols = [];
  headers.forEach((h, i) => {
    const field = fieldOfCol[i];
    if (field && NOT_COLUMNS.includes(field)) return;
    if (isAppOnlyHeader(h)) return; // columnas que escribió la app, nunca suyas
    cols.push({ id: ids[i], title: titleFromHeader(h, field), key: field || 'extra:' + ids[i] });
  });
  return { cols, topRows: topRows || 0, widths: widths || [], mod: now };
}

// La hoja de una instalación que importó antes de que existiera la hoja (o null). Sin sus filas
// de arriba ni sus anchos: `origen: 'meta'` hace que la próxima vez que suba su Excel la hoja
// tome su forma (ver hojaAfter en uploadPlan.js)
export function sheetFromMeta(meta, now) {
  if (!meta || !Array.isArray(meta.importHeaders) || !meta.importMapping) return null;
  return { ...sheetFromImport(meta.importHeaders, meta.importMapping, 0, [], meta.lastImport || meta.created || now), origen: 'meta' };
}

// Los anchos van en el mismo orden que las columnas: al añadir o quitar una se mueven con ellas
export function addColumn(hoja, title, afterId, now) {
  const id = 'c' + uid();
  const col = { id, title, key: 'extra:' + id };
  const cols = hoja.cols.slice();
  const widths = (hoja.widths || []).slice();
  const at = afterId === null || afterId === undefined ? -1 : cols.findIndex((c) => c.id === afterId);
  if (at < 0) cols.push(col);
  else {
    cols.splice(at + 1, 0, col);
    if (widths.length > at + 1) widths.splice(at + 1, 0, null);
  }
  return { hoja: { ...hoja, cols, widths, mod: now }, col };
}

export function renameColumn(hoja, id, title, now) {
  return { ...hoja, cols: hoja.cols.map((c) => (c.id === id ? { ...c, title } : c)), mod: now };
}

export function removeColumn(hoja, id, now) {
  const at = hoja.cols.findIndex((c) => c.id === id);
  const widths = (hoja.widths || []).filter((_, i) => i !== at);
  return { ...hoja, cols: hoja.cols.filter((c) => c.id !== id), widths, mod: now };
}

// Campos del formulario de un cliente que solo salen si su Excel tiene esa columna o el cliente
// ya tiene algo escrito en ella (para no esconder nada). Devuelve las claves que SÍ se ven.
export const OPTIONAL_FIELDS = ['contacto', 'email', 'codigo'];
export function visibleOptionalFields(hoja, client) {
  return OPTIONAL_FIELDS.filter((k) => (hoja && hoja.cols.some((c) => c.key === k)) || (client && String(client[k] ?? '').trim()));
}

export function notesColumn(hoja) {
  return (hoja && hoja.cols.find((c) => c.key === 'observaciones')) || null;
}

// Gana la más nueva; si coinciden, la de JSON mayor (así todos los aparatos eligen la misma)
export function mergeSheet(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  if ((a.mod || '') !== (b.mod || '')) return (a.mod || '') > (b.mod || '') ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

const extraName = (col) => col.key.slice('extra:'.length);

export function cellValue(c, col) {
  if (col.key.startsWith('extra:')) return (c.extra || {})[extraName(col)] || '';
  return c[col.key] || '';
}

export function cellPatch(c, col, value) {
  if (col.key.startsWith('extra:')) return { extra: { ...(c.extra || {}), [extraName(col)]: value } };
  return { [col.key]: value };
}

// Columnas propias de un cliente para su ficha: [título, valor] con el título actual de la
// hoja y en su orden. Sin título: «#».
// Lo que no está en la hoja (columnas quitadas) no sale. Sin hoja devuelve null.
export function fichaExtras(c, hoja) {
  if (!hoja || !Array.isArray(hoja.cols)) return null;
  const out = [];
  for (const col of hoja.cols) {
    if (!col.key.startsWith('extra:')) continue;
    const v = String(cellValue(c, col) ?? '').trim();
    if (!v) continue;
    const title = col.title || UNTITLED;
    out.push([title, v]);
  }
  return out;
}
