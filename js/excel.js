// Lectura y escritura de Excel. Recibe la librería SheetJS como parámetro
// para poder probarse en Node sin navegador.

import {
  FIELDS, cleanText, keepCell, cleanCP, cleanPhone, parseCoord, norm, activeNotes,
  lastVisit, formatDateLong, hasLocation,
} from './model.js';
import { cellValue, notesColumn } from './sheet.js';
import { joinNotes } from './notesColumn.js';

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

export function detectMapping(headers) {
  const pairs = [];
  headers.forEach((h, col) => {
    for (const field of PRIORITY) {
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

export function detectHeaderRow(rows) {
  let best = 0;
  let bestScore = -1;
  const limit = Math.min(rows.length, 20);
  for (let i = 0; i < limit; i++) {
    const s = rowSignal(rows[i] || []);
    if (s > bestScore) { bestScore = s; best = i; }
  }
  return best;
}

function isEmptyRow(row) {
  return !row || row.every((c) => c === null || c === undefined || String(c).trim() === '');
}

function columnLetter(i) {
  let s = '';
  i += 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

// Lee el libro y devuelve las hojas con datos: [{name, text: [[...]], raw: [[...]]}]
export function readWorkbook(data, XLSX) {
  const wb = XLSX.read(data, { type: 'array', cellDates: true, dense: false });
  const sheets = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const text = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true, dateNF: 'dd/mm/yyyy' });
    const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
    const nonEmpty = text.filter((r) => !isEmptyRow(r)).length;
    if (nonEmpty > 0) sheets.push({ name, text, raw, rows: nonEmpty });
  }
  return sheets;
}

// Prepara una hoja: detecta cabecera y columnas.
// Cabeceras que pone la app en el Excel que saca (notas y última visita)
const APP_ONLY_HEADERS = ['mis notas', 'ultima visita'];
export function isAppOnlyHeader(h) {
  return APP_ONLY_HEADERS.includes(norm(h || ''));
}

export function analyzeSheet(sheet) {
  const headerIdx = detectHeaderRow(sheet.text);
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
  const mapping = detectMapping(detect);
  // Las columnas que añade la propia app al sacar el Excel no son datos del cliente
  for (const [k, col] of Object.entries(mapping)) if (isAppOnlyHeader(headers[col])) delete mapping[k];
  const dataRows = [];
  for (let i = headerIdx + 1; i < sheet.text.length; i++) {
    if (!isEmptyRow(sheet.text[i])) dataRows.push(i);
  }
  // Sin columna de notas reconocida: la columna sin asignar con los textos más largos
  if (mapping.observaciones === undefined) {
    const used = new Set(Object.values(mapping));
    let best = -1;
    let bestAvg = 0;
    for (let col = 0; col < width; col++) {
      if (used.has(col) || isAppOnlyHeader(headers[col])) continue;
      const vals = dataRows.map((i) => cleanText(sheet.text[i][col])).filter(Boolean);
      if (vals.length < Math.max(3, dataRows.length * 0.2)) continue;
      const avg = vals.reduce((a, v) => a + v.length, 0) / vals.length;
      if (avg > 40 && avg > bestAvg) { best = col; bestAvg = avg; }
    }
    if (best >= 0) mapping.observaciones = best;
  }
  return { headerIdx, headers, mapping, dataRows };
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

// Convierte las filas en registros listos para importar.
export function buildRecords(sheet, analysis, mapping) {
  const records = [];
  const mappedCols = new Set(Object.values(mapping).filter((c) => c !== undefined && c !== null && c !== ''));
  for (const i of analysis.dataRows) {
    const text = sheet.text[i] || [];
    const raw = sheet.raw[i] || [];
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
    if (!fields.nombre && !fields.direccion) continue;
    if (!fields.nombre) fields.nombre = fields.direccion;
    let lat = NaN;
    let lng = NaN;
    if (mapping.lat !== undefined && mapping.lat !== '') lat = parseCoord(raw[mapping.lat] !== '' ? raw[mapping.lat] : text[mapping.lat]);
    if (mapping.lng !== undefined && mapping.lng !== '') lng = parseCoord(raw[mapping.lng] !== '' ? raw[mapping.lng] : text[mapping.lng]);
    const extra = {};
    analysis.headers.forEach((h, col) => {
      if (mappedCols.has(col)) return;
      const v = keepCell(text[col]);
      if (v && !isAppOnlyHeader(h)) extra[h] = v;
    });
    records.push({
      row: i + 1,
      fields,
      extra,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      appId: cleanText(get('appId')),
    });
  }
  return records;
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

const NOTES_APP = 'notas-app';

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
  // Hoja muy escondida: cómo estaba cada fila al salir, para comparar al volver a subirlo
  const base = [['mis-clientes-base', now], ['id', ...h.cols.map((col) => col.id)],
    ...list.map((c, i) => [c.id, ...rows[i].slice(0, visible)])];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName || 'Hoja1');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(base), '_base');
  wb.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 2 }] };
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}
