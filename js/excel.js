// Lectura y escritura de Excel. Recibe la librería SheetJS como parámetro
// para poder probarse en Node sin navegador.

import {
  FIELDS, FIELD_KEYS, cleanText, keepCell, cleanCP, cleanPhone, parseCoord, norm, activeNotes,
  lastVisit, formatDateLong, hasLocation,
} from './model.js';
import { cellValue, notesColumn, uniqueId, uniqueIds, NOT_COLUMNS } from './sheet.js';
import { joinNotes } from './notesColumn.js';

// Columna «Notas» que añade la app cuando su Excel no tiene columna de notas: solo lleva
// notas del móvil (nunca es su texto de observaciones). Ver buildSheetRows.
export const NOTES_APP = 'notas-app';
// Primera celda de la hoja escondida `_base` del Excel que saca la app
export const BASE_MARK = 'mis-clientes-base';

// Campos que se pueden asignar a una columna al importar.
export const IMPORT_FIELDS = [
  ...FIELDS.map((f) => ({ key: f.key, label: f.label.replace(' (calle y número)', '') })),
  { key: 'numero', label: 'Número de la calle (si va aparte)' },
  { key: 'lat', label: 'Latitud' },
  { key: 'lng', label: 'Longitud' },
  { key: 'appId', label: 'ID de la app' },
];

const SYNONYMS = {
  appId: ['id app', 'id no tocar', 'id mis clientes', 'id de la app'],
  lat: ['lat', 'latitud', 'latitude'],
  lng: ['lng', 'lon', 'long', 'longitud', 'longitude'],
  cp: ['cp', 'c p', 'codigo postal', 'cod postal', 'postal', 'zip', 'cod post'],
  email: ['email', 'e mail', 'correo', 'correo electronico', 'mail'],
  codigo: ['codigo', 'cod', 'codigo cliente', 'cod cliente', 'n cliente', 'num cliente',
    'numero cliente', 'numero de cliente', 'codigo de cliente', 'id cliente', 'id', 'ref',
    'referencia', 'cliente n', 'n de cliente'],
  telefono: ['telefono', 'tel', 'tlf', 'tlfno', 'telf', 'tfno', 'telefono 1', 'telefono1',
    'tel 1', 'tlf 1', 'movil', 'celular', 'phone', 'telefono fijo', 'fijo', 'telefonos'],
  telefono2: ['telefono 2', 'telefono2', 'otro telefono', 'movil 2', 'tel 2', 'tlf 2',
    'segundo telefono', 'movil', 'telefono movil', 'fax', 'phone number', 'phone 2', 'mobile'],
  contacto: ['contacto', 'persona contacto', 'persona de contacto', 'nombre contacto',
    'nombre de contacto', 'responsable', 'encargado', 'encargada', 'atencion', 'interlocutor',
    'dueno', 'propietario', 'gerente'],
  observaciones: ['observaciones', 'notas', 'nota', 'comentarios', 'comentario', 'obs',
    'observacion', 'informacion', 'info'],
  numero: ['numero', 'n', 'num', 'portal', 'no', 'n portal'],
  poblacion: ['poblacion', 'municipio', 'localidad', 'ciudad', 'pueblo', 'town', 'city'],
  direccion: ['direccion', 'domicilio', 'calle', 'via', 'direccion completa', 'address', 'dir',
    'domicilio social', 'direccion postal', 'direccion cliente', 'domicilio cliente'],
  nombre: ['nombre', 'cliente', 'nombre cliente', 'nombre del cliente', 'razon social', 'empresa',
    'establecimiento', 'nombre comercial', 'denominacion', 'negocio', 'comercio', 'local',
    'nombre fiscal', 'titular', 'nombre establecimiento', 'account name', 'account', 'name',
    'company', 'company name', 'customer', 'customer name'],
};

// Orden de preferencia cuando dos campos empatan en una misma columna.
const PRIORITY = Object.keys(SYNONYMS);

function scoreHeader(header, synonyms) {
  const h = norm(header);
  if (!h) return 0;
  let best = 0;
  for (const s of synonyms) {
    if (h === s) return 100;
    const re = new RegExp('(^| )' + s.replace(/ /g, ' ') + '( |$)');
    if (s.length >= 3 && re.test(h)) best = Math.max(best, 50 + Math.min(s.length, 20));
  }
  return best;
}

// exclude: datos que ya tienen columna (no se buscan otra vez)
export function detectMapping(headers, exclude = null) {
  const pairs = [];
  headers.forEach((h, col) => {
    for (const field of PRIORITY) {
      if (exclude && exclude.has(field)) continue;
      const sc = scoreHeader(h, SYNONYMS[field]);
      if (sc > 0) pairs.push({ field, col, sc });
    }
  });
  pairs.sort((a, b) =>
    b.sc - a.sc || PRIORITY.indexOf(a.field) - PRIORITY.indexOf(b.field) || a.col - b.col);
  const mapping = {};
  const usedCols = new Set();
  for (const p of pairs) {
    if (mapping[p.field] !== undefined || usedCols.has(p.col)) continue;
    mapping[p.field] = p.col;
    usedCols.add(p.col);
  }
  return mapping;
}

function rowSignal(row) {
  let matches = 0;
  let texts = 0;
  for (const cell of row) {
    if (typeof cell === 'string' && cell.trim()) {
      texts++;
      for (const f of PRIORITY) {
        if (scoreHeader(cell, SYNONYMS[f]) >= 60) { matches++; break; }
      }
    }
  }
  return matches * 5 + texts;
}

// titles: títulos de su hoja (si ya se conocen), que cuentan mucho para encontrar la fila
export function detectHeaderRow(rows, titles = null) {
  let best = 0;
  let bestScore = -1;
  const limit = Math.min(rows.length, 20);
  for (let i = 0; i < limit; i++) {
    const row = rows[i] || [];
    let s = rowSignal(row);
    if (titles) s += 5 * row.filter((c) => titles.has(keepCell(c))).length;
    if (s > bestScore) { bestScore = s; best = i; }
  }
  return best;
}

// La fila de títulos: la que lleva «ID de la app» si el Excel lo sacó la app; si no, la que
// más se parece a una fila de títulos (y a los de su hoja)
function findHeaderRow(rows, hoja) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    if ((rows[i] || []).some((c) => keepCell(c) === 'ID de la app')) return i;
  }
  const titles = hoja ? new Set(hoja.cols.map((c) => c.title).filter(Boolean)) : null;
  return detectHeaderRow(rows, titles);
}

function isEmptyRow(row) {
  return !row || row.every((c) => c === null || c === undefined || String(c).trim() === '');
}

export function columnLetter(i) {
  let s = '';
  i += 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

// La hoja escondida `_base`: fila 1 [marca, fecha, ...títulos de columna al salir], fila 2
// ['id', ...ids de columna] y una fila por cliente [id, ...valores tal como salieron de la app].
// titles: null si el archivo no los trae.
function parseBase(text) {
  const head = text[1] || [];
  if (String(head[0] ?? '').trim() !== 'id') return null;
  const colIds = head.slice(1).map((x) => String(x ?? ''));
  while (colIds.length && !colIds[colIds.length - 1]) colIds.pop();
  const rows = new Map();
  for (const r of text.slice(2)) {
    const id = String(r[0] ?? '').trim();
    if (id && !rows.has(id)) rows.set(id, colIds.map((_, j) => String(r[j + 1] ?? '')));
  }
  const first = text[0] || [];
  const titles = first.length > 2 ? colIds.map((_, j) => keepCell(first[j + 2])) : null;
  return { fecha: String(first[1] ?? ''), colIds, titles, rows };
}

// Anchos de sus columnas (las escondidas, que son de la app, no cuentan)
function widthsOf(ws) {
  return Array.from(ws['!cols'] || [], (c) => (c && !c.hidden && (c.wch || c.width) ? { wch: c.wch || Math.round(c.width) } : null));
}

// Lee el libro y devuelve las hojas con datos: [{name, text: [[...]], raw: [[...]], rows, widths}].
// La hoja escondida `_base` del Excel que saca la app no es de datos: va en `.base` del
// resultado ({ fecha, colIds, rows: Map<id de cliente, valores> }), o null si no la trae.
export function readWorkbook(data, XLSX) {
  const wb = XLSX.read(data, { type: 'array', cellDates: true, dense: false, cellStyles: true });
  const sheets = [];
  let base = null;
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const text = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true, dateNF: 'dd/mm/yyyy' });
    if (String((text[0] || [])[0] ?? '').trim() === BASE_MARK) { base = base || parseBase(text); continue; }
    const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
    const nonEmpty = text.filter((r) => !isEmptyRow(r)).length;
    if (nonEmpty > 0) sheets.push({ name, text, raw, rows: nonEmpty, widths: widthsOf(ws) });
  }
  sheets.base = base;
  return sheets;
}

// Prepara una hoja: detecta cabecera y columnas.
// Cabeceras que pone la app en el Excel que saca (notas y última visita)
const APP_ONLY_HEADERS = ['mis notas', 'ultima visita'];
export function isAppOnlyHeader(h) {
  return APP_ONLY_HEADERS.includes(norm(h || ''));
}

// Columnas de la app escondidas al final del Excel que saca: dónde empiezan (o -1)
function hiddenStart(headers) {
  const k = headers.indexOf('ID de la app');
  return k >= 2 && headers[k - 1] === 'Longitud' && headers[k - 2] === 'Latitud' ? k - 2 : -1;
}

// Qué es cada columna de su Excel: [{ id, key, nueva, por }].
//   key: un dato ('nombre'…, y 'numero', 'lat', 'lng', 'appId', que no son columnas de la hoja),
//   'extra:<id>' (columna propia), NOTES_APP (notas del móvil) o null (se ignora).
//   nueva: no está en su hoja. por: 'id', 'titulo', 'detectado', 'nueva', 'app' o 'quitada'.
// Se reconocen así, por orden: 1) si el archivo lo sacó la app, por la hoja escondida: la columna
// que al descargar tenía ese título (aunque él la mueva o se renombre después en la app);
// 2) por los títulos de su hoja; 3) por lo que dice el título (sinónimos); 4) columna nueva.
function recognize(headers, detect, hoja, base) {
  const hojaCols = hoja ? hoja.cols : [];
  const out = headers.map(() => null);
  const used = new Set(); // ids de su hoja ya reconocidos
  const usedKeys = new Set(); // datos que ya tienen columna
  const set = (i, id, key, nueva, por) => {
    out[i] = { id, key, nueva, por };
    if (key && !key.startsWith('extra:')) usedKeys.add(key);
  };
  const take = (i, col, por) => { used.add(col.id); set(i, col.id, col.key, false, por); };
  const hs = hiddenStart(headers);
  if (hs >= 0) ['lat', 'lng', 'appId'].forEach((k, j) => set(hs + j, k, k, false, 'app'));
  // 1) Por la hoja escondida: cada columna es la que tenía ese mismo título al descargar
  //    (aunque él la haya movido o se haya renombrado después en la app)
  const baseId = [];
  const byId = new Map(hojaCols.map((c) => [c.id, c]));
  const sameHoja = !hoja || (base && base.colIds.some((id) => byId.has(id)));
  const byBaseId = (i, id) => {
    baseId[i] = id;
    if (id === NOTES_APP) return set(i, id, NOTES_APP, false, 'id');
    const col = byId.get(id);
    if (col && !used.has(id)) return take(i, col, 'id');
    if (!hoja && FIELD_KEYS.includes(id) && !usedKeys.has(id)) return set(i, id, id, true, 'id');
    // Quitada en la app después de descargar el Excel: no vuelve
    if (hoja && !col && hoja.mod && base.fecha && hoja.mod > base.fecha) return set(i, id, null, false, 'quitada');
    return undefined;
  };
  if (base && sameHoja && base.titles) {
    const free = base.colIds.map((id, j) => ({ id, t: base.titles[j], taken: false }));
    const same = (f, h) => (f.t ? f.t === h : UNNAMED.test(h));
    headers.forEach((h, i) => {
      if (out[i]) return;
      const f = free[i] && !free[i].taken && same(free[i], h) ? free[i] : free.find((x) => !x.taken && same(x, h));
      if (!f) return;
      f.taken = true;
      byBaseId(i, f.id);
    });
  } else if (base && sameHoja && hs === base.colIds.length) {
    base.colIds.forEach((id, i) => byBaseId(i, id)); // sin títulos: por su sitio, si no cambió nada
  }
  // 2) Por los títulos de su hoja (las columnas sin título, por su letra)
  if (hoja) {
    headers.forEach((h, i) => {
      if (out[i]) return;
      const free = hojaCols.filter((c) => !used.has(c.id));
      const col = free.find((c) => (c.title ? c.title === h : c.id === h))
        || free.find((c) => c.title && norm(c.title) && norm(c.title) === norm(h));
      if (col) take(i, col, 'titulo');
    });
  }
  // La columna «Notas» de la app (solo notas del móvil) aunque se hayan movido columnas
  if (base && base.colIds.includes(NOTES_APP) && !out.some((o) => o && o.key === NOTES_APP)) {
    const i = headers.findIndex((h, j) => !out[j] && h === 'Notas');
    if (i >= 0) set(i, NOTES_APP, NOTES_APP, false, 'id');
  }
  // 3) y 4) Lo que queda: lo que diga su título (si ese dato no tiene ya columna) o columna nueva
  const auto = detectMapping(detect.map((d, i) => (out[i] || isAppOnlyHeader(headers[i]) ? '' : d)), usedKeys);
  const fieldAt = {};
  for (const [k, col] of Object.entries(auto)) fieldAt[col] = k;
  const taken = new Set([...hojaCols.map((c) => c.id), ...out.filter(Boolean).map((o) => o.id)]);
  const newId = (i) => {
    if (baseId[i] && !taken.has(baseId[i])) { taken.add(baseId[i]); return baseId[i]; }
    return uniqueId(headers[i], taken);
  };
  headers.forEach((h, i) => {
    if (out[i]) return;
    if (isAppOnlyHeader(h)) return set(i, h, null, false, 'app');
    const f = fieldAt[i];
    if (f && NOT_COLUMNS.includes(f)) return set(i, f, f, false, 'detectado');
    if (f) {
      const col = hojaCols.find((c) => c.key === f && !used.has(c.id));
      if (col) return take(i, col, 'detectado'); // la misma columna, con otro título en su Excel
      return set(i, newId(i), f, true, 'detectado');
    }
    const id = newId(i);
    return set(i, id, 'extra:' + id, true, 'nueva');
  });
  return out;
}

function mappingOf(cols) {
  const mapping = {};
  cols.forEach((c, i) => {
    if (c && c.key && !c.key.startsWith('extra:') && c.key !== NOTES_APP && mapping[c.key] === undefined) mapping[c.key] = i;
  });
  return mapping;
}

// opts: { hoja, base }: su hoja (state.hoja) y la hoja escondida del archivo, para reconocer
// sus columnas sin preguntar. Sin ellas, solo por lo que dicen los títulos.
// Devuelve { headerIdx, headers, mapping, dataRows, cols } (cols: ver recognize).
export function analyzeSheet(sheet, opts = {}) {
  const hoja = opts.hoja || null;
  const base = opts.base || null;
  const headerIdx = findHeaderRow(sheet.text, hoja);
  const headerRow = sheet.text[headerIdx] || [];
  let width = 0;
  for (const r of sheet.text) width = Math.max(width, r.length);
  const headers = [];
  const detect = [];
  for (let i = 0; i < width; i++) {
    const h = keepCell(headerRow[i]);
    headers.push(h || 'Columna ' + columnLetter(i));
    // Un título largo, escrito como una frase (una nota que se coló en esa celda), se
    // guarda tal cual pero no sirve para adivinar qué es la columna.
    detect.push(h && h.length <= 45 && h.split(/\s+/).length <= 7 ? h : '');
  }
  const dataRows = [];
  for (let i = headerIdx + 1; i < sheet.text.length; i++) {
    if (!isEmptyRow(sheet.text[i])) dataRows.push(i);
  }
  const cols = recognize(headers, detect, hoja, base);
  const mapping = mappingOf(cols);
  // Sin columna de notas reconocida: la columna nueva con los textos más largos
  if (mapping.observaciones === undefined) {
    let best = -1;
    let bestAvg = 0;
    for (let col = 0; col < width; col++) {
      const c = cols[col];
      if (!c.nueva || !c.key || !c.key.startsWith('extra:')) continue;
      const vals = dataRows.map((i) => cleanText(sheet.text[i][col])).filter(Boolean);
      if (vals.length < Math.max(3, dataRows.length * 0.2)) continue;
      const avg = vals.reduce((a, v) => a + v.length, 0) / vals.length;
      if (avg > 40 && avg > bestAvg) { best = col; bestAvg = avg; }
    }
    if (best >= 0) {
      const own = hoja && hoja.cols.find((x) => x.key === 'observaciones' && !cols.some((y) => y.id === x.id));
      cols[best] = own ? { id: own.id, key: 'observaciones', nueva: false, por: 'detectado' } : { ...cols[best], key: 'observaciones', por: 'detectado' };
      mapping.observaciones = best;
    }
  }
  return { headerIdx, headers, mapping, dataRows, cols };
}

function sample(sheet, analysis, col) {
  for (const i of analysis.dataRows) {
    const v = cleanText(sheet.text[i][col]);
    if (v) return v;
  }
  return '';
}

export function columnSamples(sheet, analysis) {
  return analysis.headers.map((h, col) => sample(sheet, analysis, col));
}

// Una firma de las cabeceras para reconocer el mismo formato de Excel otra vez.
export function headersSignature(headers) {
  return headers.map((h) => norm(h)).join('|');
}

// A qué dato va cada columna al comparar: 'telefono'…, 'extra:<id>', NOTES_APP, o null
function columnKeys(analysis, mapping) {
  const fieldAt = {};
  for (const [f, col] of Object.entries(mapping || {})) {
    if (col !== undefined && col !== null && col !== '') fieldAt[col] = f;
  }
  return analysis.headers.map((h, i) => {
    const f = fieldAt[i];
    if (f) return FIELD_KEYS.includes(f) ? f : f === 'numero' ? 'direccion' : null;
    const c = (analysis.cols || [])[i];
    if (!c) return isAppOnlyHeader(h) ? null : 'extra:' + h;
    if (!c.key) return null;
    if (c.key === NOTES_APP || c.key.startsWith('extra:')) return c.key;
    return 'extra:' + c.id; // un dato que esta asignación no usa: se guarda como columna propia
  });
}

// Los valores de una fila, limpios igual para su Excel que para la hoja escondida
function rowValues(text, raw, mapping, keys) {
  const get = (field) => {
    const col = mapping[field];
    if (col === undefined || col === null || col === '') return '';
    return text[col];
  };
  const fields = {};
  for (const f of FIELDS) fields[f.key] = keepCell(get(f.key));
  fields.telefono = cleanPhone(fields.telefono);
  fields.telefono2 = cleanPhone(fields.telefono2);
  fields.cp = cleanCP(fields.cp);
  const numero = cleanText(get('numero'));
  if (numero && fields.direccion && !new RegExp('\\b' + numero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$').test(fields.direccion)) {
    fields.direccion = fields.direccion + ' ' + numero;
  } else if (numero && !fields.direccion) {
    fields.direccion = numero;
  }
  let lat = NaN;
  let lng = NaN;
  if (mapping.lat !== undefined && mapping.lat !== '') lat = parseCoord(raw[mapping.lat] !== '' ? raw[mapping.lat] : text[mapping.lat]);
  if (mapping.lng !== undefined && mapping.lng !== '') lng = parseCoord(raw[mapping.lng] !== '' ? raw[mapping.lng] : text[mapping.lng]);
  const extra = {};
  let notasApp = '';
  keys.forEach((k, i) => {
    if (k === NOTES_APP) notasApp = keepCell(text[i]);
    else if (k && k.startsWith('extra:')) {
      const v = keepCell(text[i]);
      if (v) extra[k.slice(6)] = v;
    }
  });
  return {
    fields,
    extra,
    notasApp,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    appId: cleanText(get('appId')),
  };
}

// Cómo salió de la app una fila (por el id del cliente), con las mismas columnas que el archivo.
// has: los datos que la hoja escondida trae para esa fila.
function baseRecord(base, id, analysis, mapping, keys) {
  const row = base.rows.get(id);
  if (!row) return null;
  const byId = new Map(base.colIds.map((cid, j) => [cid, row[j]]));
  const cols = analysis.cols || [];
  const aligned = analysis.headers.map((h, i) => (cols[i] && byId.has(cols[i].id) ? byId.get(cols[i].id) : undefined));
  const has = new Set(keys.filter((k, i) => k && aligned[i] !== undefined));
  const vals = aligned.map((x) => (x === undefined ? '' : x));
  const v = rowValues(vals, vals, mapping, keys);
  return { fields: v.fields, extra: v.extra, notasApp: v.notasApp, has };
}

// Las filas de su Excel: { records, sinNombre }.
// Una fila con datos pero sin nombre no es un registro: va a `sinNombre` ({ row, appId }) para
// dejarla en pausa. Una fila con solo su numeración (columna sin título) no cuenta como datos.
// Cada registro: { row, fields, extra, notasApp, lat, lng, appId, present, titulos, base }
//   present: datos que trae el archivo (lo que no trae no se compara); titulos: dato -> título
//   de su columna; base: cómo salió de la app esa fila (hoja escondida) o null.
export function readRecords(sheet, analysis, mapping = analysis.mapping, base = null) {
  const keys = columnKeys(analysis, mapping);
  const present = new Set(keys.filter(Boolean));
  const titulos = {};
  keys.forEach((k, i) => { if (k && !(k in titulos)) titulos[k] = analysis.headers[i]; });
  const numbering = (j, x) => UNNAMED.test(analysis.headers[j] || '') && /^\d+([.,]\d+)?$/.test(String(x).trim());
  const records = [];
  const sinNombre = [];
  for (const i of analysis.dataRows) {
    const text = sheet.text[i] || [];
    const v = rowValues(text, sheet.raw[i] || [], mapping, keys);
    if (!v.fields.nombre) {
      if (text.some((x, j) => x !== null && x !== undefined && String(x).trim() && !numbering(j, x))) sinNombre.push({ row: i + 1, appId: v.appId });
      continue;
    }
    records.push({ row: i + 1, ...v, present, titulos, base: base && v.appId ? baseRecord(base, v.appId, analysis, mapping, keys) : null });
  }
  return { records, sinNombre };
}

// Convierte las filas en registros listos para importar (las que tienen nombre).
export function buildRecords(sheet, analysis, mapping = analysis.mapping, base = null) {
  return readRecords(sheet, analysis, mapping, base).records;
}

// Las celdas con algo de una fila (row: su número en Excel), para el informe
export function rowCells(sheet, analysis, row) {
  const text = sheet.text[row - 1] || [];
  const out = [];
  analysis.headers.forEach((h, i) => {
    const v = text[i];
    if (v !== null && v !== undefined && String(v).trim() !== '') out.push({ letra: columnLetter(i), columna: h, valor: String(v) });
  });
  return out;
}

// ---------- Exportar ----------

export const EXPORT_HEADERS = {
  codigo: 'Código', nombre: 'Nombre', contacto: 'Persona de contacto', telefono: 'Teléfono',
  telefono2: 'Otro teléfono', email: 'Correo', direccion: 'Dirección', cp: 'Código postal',
  poblacion: 'Población', observaciones: 'Observaciones',
};

// Columnas del "Excel definitivo": las del Excel del padre en su mismo orden y con sus
// mismos nombres (si ya se cargó alguno) y, si no, unas por defecto. Las columnas que
// añade la app (notas, última visita, posición, ID) van siempre al final.
// layout: {headers: [...], mapping: {campo: númeroDeColumna}} de la última carga.
export function sheetColumns(clients, layout = null) {
  const cols = [];
  const has = (key) => cols.some((c) => c.key === key);
  // Una columna sin título en su Excel se guarda como «Columna A» y vuelve a salir sin título
  const extraCol = (name) => ({ key: 'extra:' + name, label: UNNAMED.test(name) ? '' : name, name, get: (c) => (c.extra || {})[name] || '' });
  const fieldCol = (key, label) => ({ key, label, get: (c) => c[key] || '' });
  if (layout && Array.isArray(layout.headers) && layout.mapping) {
    const fieldOfCol = {};
    for (const [k, col] of Object.entries(layout.mapping)) fieldOfCol[col] = k;
    layout.headers.forEach((hd, i) => {
      const k = fieldOfCol[i];
      if (k && EXPORT_HEADERS[k]) { if (!has(k)) cols.push(fieldCol(k, hd)); return; }
      if (k) return; // número aparte (va dentro de la dirección), posición e ID: los pone la app
      if (hd && !isAppOnlyHeader(hd) && !has('extra:' + hd) && (!UNNAMED.test(hd) || clients.some((c) => (c.extra || {})[hd]))) cols.push(extraCol(hd));
    });
  }
  // Datos que no estaban en su Excel pero que algún cliente tiene (p. ej. añadidos en la app)
  for (const [k, label] of Object.entries(EXPORT_HEADERS)) {
    if (!has(k) && (!layout || clients.some((c) => c[k]))) cols.push(fieldCol(k, label));
  }
  for (const c of clients) for (const k of Object.keys(c.extra || {})) if (!has('extra:' + k)) cols.push(extraCol(k));
  return cols;
}

const UNNAMED = /^Columna [A-Z]+$/;

// Las visitas no salen en el Excel. «Mis notas» y «Última visita» solo se siguen reconociendo
// (isAppOnlyHeader) al importar un Excel antiguo; ya no se escriben.
export const APP_COLUMNS = [
  { key: 'notas', label: 'Mis notas', get: (c) => activeNotes(c).map((n) => `${formatDateLong(n.fecha)}: ${n.texto}`).join('\n') },
  { key: 'visita', label: 'Última visita', get: (c) => { const lv = lastVisit(c); return lv ? formatDateLong(lv) : ''; } },
];

// Columnas escondidas que la app necesita para reconocer cada fila y su sitio en el mapa
const HIDDEN_COLUMNS = [
  { label: 'Latitud', get: (c) => (hasLocation(c) ? Number(c.lat.toFixed(6)) : '') },
  { label: 'Longitud', get: (c) => (hasLocation(c) ? Number(c.lng.toFixed(6)) : '') },
  { label: 'ID de la app', get: (c) => c.id },
];

// La hoja de quien nunca cargó un Excel: las columnas de siempre y las propias que haya
function defaultSheet(clients) {
  const cols = Object.entries(EXPORT_HEADERS).map(([k, label]) => ({ id: k, title: k === 'observaciones' ? 'Notas' : label, key: k }));
  const seen = new Set();
  for (const c of clients) for (const k of Object.keys(c.extra || {})) {
    if (seen.has(k)) continue;
    seen.add(k);
    cols.push({ id: k, title: UNNAMED.test(k) ? '' : k, key: 'extra:' + k });
  }
  return { cols, topRows: 0, widths: [], mod: '' };
}

// Orden de las filas: por el número de su primera columna sin título si lo hay; si no, por alta
function orderClients(clients, hoja) {
  const numCol = hoja.cols.find((col) => !col.title && col.key.startsWith('extra:'));
  const numOf = (c) => {
    if (!numCol) return null;
    const t = String(cellValue(c, numCol)).trim();
    return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
  };
  const created = (c) => String(c.creado || '');
  return clients.filter((c) => !c.borrado).map((c) => ({ c, n: numOf(c) })).sort((a, b) => {
    if (a.n !== null && b.n !== null && a.n !== b.n) return a.n - b.n;
    if ((a.n === null) !== (b.n === null)) return a.n === null ? 1 : -1;
    return created(a.c) < created(b.c) ? -1 : created(a.c) > created(b.c) ? 1 : (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : 0);
  }).map((x) => x.c);
}

// Lo que se escribe en cada celda visible de un cliente
function visibleValues(c, hoja) {
  const notes = notesColumn(hoja);
  return hoja.cols.map((col) => {
    const v = cellValue(c, col);
    if (col.key === NOTES_APP) return joinNotes('', c.notas);
    if (col === notes) return joinNotes(v, c.notas);
    return col.key.startsWith('extra:') && /^[1-9]\d{0,6}$/.test(v) ? Number(v) : v;
  });
}

export function buildSheetRows(clients, hoja = null) {
  let h = hoja || defaultSheet(clients);
  const list = orderClients(clients, h);
  // Sin columna de notas en su Excel, las notas del móvil van en una columna «Notas» al final
  if (!notesColumn(h) && list.some((c) => joinNotes('', c.notas))) {
    h = { ...h, cols: [...h.cols, { id: NOTES_APP, title: 'Notas', key: NOTES_APP }] };
  }
  return {
    headers: [...h.cols.map((col) => col.title), ...HIDDEN_COLUMNS.map((x) => x.label)],
    visible: h.cols.length,
    hoja: h,
    clients: list,
    rows: list.map((c) => [...visibleValues(c, h), ...HIDDEN_COLUMNS.map((x) => x.get(c))]),
  };
}

export function buildExportRows(clients) {
  const extraKeys = [];
  for (const c of clients) {
    for (const k of Object.keys(c.extra || {})) if (!extraKeys.includes(k)) extraKeys.push(k);
  }
  return clients.map((c) => {
    const row = {};
    for (const [k, label] of Object.entries(EXPORT_HEADERS)) row[label] = c[k] || '';
    for (const k of extraKeys) row[k] = (c.extra || {})[k] || '';
    row['Mis notas'] = activeNotes(c).map((n) => `${formatDateLong(n.fecha)}: ${n.texto}`).join('\n');
    const lv = lastVisit(c);
    row['Última visita'] = lv ? formatDateLong(lv) : '';
    row['Latitud'] = hasLocation(c) ? Number(c.lat.toFixed(6)) : '';
    row['Longitud'] = hasLocation(c) ? Number(c.lng.toFixed(6)) : '';
    row['ID de la app'] = c.id;
    return row;
  });
}

export function exportWorkbook(clients, XLSX, hoja = null, now = new Date().toISOString(), sheetName = null) {
  const { headers, rows, visible, clients: list, hoja: h } = buildSheetRows(clients, hoja);
  const top = h.topRows || 0;
  const aoa = [...Array.from({ length: top }, () => []), headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const width = headers.length;
  // Sin esto las filas vacías de arriba se perderían y la cabecera subiría al principio
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: width - 1 } });
  ws['!cols'] = headers.map((t, i) => {
    if (i >= visible) return { wch: i === width - 1 ? 38 : 12, hidden: true };
    const w = (h.widths || [])[i];
    if (w && typeof w === 'object') return w;
    return { wch: w || (h.cols[i].key === 'observaciones' ? 50 : 16) };
  });
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: top, c: 0 }, e: { r: aoa.length - 1, c: width - 1 } }) };
  // Hoja muy escondida: cómo estaba cada fila al salir, para comparar al volver a subirlo.
  // Fila 1: marca, fecha y el título de cada columna al salir (para reconocerlas aunque él las
  // mueva o se renombren luego en la app); fila 2: sus ids; luego una fila por cliente.
  const base = [[BASE_MARK, now, ...h.cols.map((col) => col.title)], ['id', ...h.cols.map((col) => col.id)],
    ...list.map((c, i) => [c.id, ...rows[i].slice(0, visible)])];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName || 'Hoja1');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(base), '_base');
  wb.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 2 }] };
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}
