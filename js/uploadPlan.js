// Subir un Excel sin preguntar nada a su padre. Funciones puras, sin DOM:
//   planUpload({ data, XLSX }, { clients, hoja, ... })  -> qué haría la subida (no cambia nada)
//   applyUpload(clients, plan, now)                     -> aplica lo que se puede aplicar
//   uploadAviso(plan, extra)                            -> informe para Samuel (store.addAviso)
// Problema de columna: no se aplica nada. Problema de fila: solo esa fila queda en pausa, con
// todos sus valores en el informe. Nunca se borra un cliente. Nunca lanza un error.
// La comparación de cada cliente con su fila está en importer.js.
import { norm, normAddress, stampAfter } from './model.js';
import { readWorkbook, analyzeSheet, readRecords, rowCells, columnLetter, NOTES_APP } from './excel.js';
import { NOT_COLUMNS, UNNAMED, cellValue, titleFromHeader } from './sheet.js';
import { diffImport, applyImport, indexBy, keyNameAddr } from './importer.js';

export const FRASE_PARADA = 'No se ha podido subir el Excel. Lo dejo en pausa: avisa a Samuel.';
const frasePausa = (n) => `${n} ${n === 1 ? 'fila se ha quedado' : 'filas se han quedado'} en pausa: avisa a Samuel.`;

const MOTIVOS = {
  'no-se-lee': 'No se puede leer el archivo (¿no es un Excel?)',
  vacio: 'El archivo no tiene ninguna hoja con datos',
  'sin-nombre': 'No se encuentra la columna del nombre',
  'sin-filas': 'No hay filas de clientes debajo de los títulos',
  'nombres-vacios': 'La mayoría de las filas no tienen nombre (¿la columna del nombre es otra?)',
  'filas-movidas': 'Muchas filas ya no son las de su «ID de la app» (¿se ordenaron solo algunas columnas?)',
  error: 'Fallo inesperado de la app',
};

// Filas del mismo cliente dos veces: mismo «ID de la app», o mismo nombre y dirección (salvo que
// sean clientes distintos de la app, con su ID cada uno). Devuelve Map registro -> { texto, con }
function duplicates(records) {
  const out = new Map();
  const mark = (list, texto) => {
    for (const r of list) out.set(r, { texto, con: list.filter((x) => x !== r).map((x) => x.row) });
  };
  for (const list of indexBy(records, (r) => r.appId || '').values()) if (list.length > 1) mark(list, 'El mismo cliente dos veces (mismo ID de la app)');
  const rest = records.filter((r) => !out.has(r));
  for (const list of indexBy(rest, (r) => keyNameAddr(r.fields)).values()) {
    if (list.length < 2) continue;
    const ids = list.map((r) => r.appId);
    if (ids.every(Boolean) && new Set(ids).size === ids.length) continue;
    mark(list, 'El mismo cliente dos veces (mismo nombre y dirección)');
  }
  return out;
}

// Una fila emparejada por su «ID de la app» con otro nombre y otra dirección que ese cliente
// (ni los de ahora, ni los de su Excel, ni los del Excel descargado): se pegó otra fila encima o
// se ordenaron sus columnas sin las escondidas. Sin dirección en el archivo no se puede saber.
function notItsRow(r, c) {
  if (!c || !r.present || !r.present.has('direccion')) return false;
  const known = (k, fn) => new Set([c[k], c.excel && c.excel.fields && c.excel.fields[k], r.base && r.base.fields[k],
    c.subido && c.subido[k] && c.subido[k].v].filter((x) => x !== undefined && x !== null).map(fn));
  return !known('nombre', norm).has(norm(r.fields.nombre)) && !known('direccion', normAddress).has(normAddress(r.fields.direccion));
}

// La hoja (columnas de la tabla) después de subir, o null si no cambia:
// - sin hoja, la de este Excel;
// - con hoja, la misma con las columnas nuevas de este Excel en su sitio. Si es su Excel (no el
//   que saca la app), además con sus filas de arriba y el ancho de cada columna suya; los títulos
//   y el orden que tenga en la app no se tocan (pueden ser cambios hechos en la tabla);
// - si la hoja nunca tuvo la forma de su Excel (`origen`: 'meta' de una instalación anterior o
//   'defecto', la de siempre), al subir su Excel se monta con sus títulos, su orden y su forma.
// La fecha va detrás de la de la hoja guardada (stampAfter), para que gane al unir.
function hojaAfter(hoja, sheet, a, now, { own = false, clients = {} } = {}) {
  const isCol = (c) => c && c.key && c.key !== NOTES_APP && !NOT_COLUMNS.includes(c.key);
  const title = (i) => (UNNAMED.test(a.headers[i]) ? '' : a.headers[i]);
  const width = (i) => (sheet.widths || [])[i] || null;
  const builtTitle = (i) => titleFromHeader(a.headers[i], a.cols[i].key); // al montar la hoja con su Excel
  const fileIdx = () => a.cols.map((c, i) => i).filter((i) => isCol(a.cols[i]));
  if (!hoja) {
    const idx = fileIdx();
    return { cols: idx.map((i) => ({ id: a.cols[i].id, title: builtTitle(i), key: a.cols[i].key })), topRows: a.headerIdx, widths: idx.map(width), mod: stampAfter(null, now) };
  }
  if (own && (hoja.origen === 'meta' || hoja.origen === 'defecto')) return shapedByFile(hoja, a, now, clients, { fileIdx, title: builtTitle, width });
  const cols = hoja.cols.slice();
  const widths = cols.map((_, i) => (hoja.widths || [])[i] || null);
  const topRows = own ? a.headerIdx : hoja.topRows || 0;
  const before = JSON.stringify([cols, widths, hoja.topRows || 0]);
  const hasData = (i) => a.dataRows.some((r) => String((sheet.text[r] || [])[i] ?? '').trim());
  let after = -1;
  a.cols.forEach((c, i) => {
    if (!isCol(c)) return;
    if (!c.nueva) {
      const at = cols.findIndex((x) => x.id === c.id);
      if (at >= 0) {
        after = at;
        if (own) widths[at] = width(i);
      }
      return;
    }
    if (!title(i) && !hasData(i)) return; // columna vacía y sin título: nada que guardar
    cols.splice(after + 1, 0, { id: c.id, title: title(i), key: c.key });
    widths.splice(after + 1, 0, width(i));
    after++;
  });
  if (JSON.stringify([cols, widths, topRows]) === before) return null;
  return { ...hoja, cols, widths, topRows, mod: stampAfter(hoja.mod, now) };
}

// La hoja montada con su Excel: sus columnas con sus títulos, en su orden y con sus anchos. Las
// columnas que solo están en la app se quedan detrás de la columna que tenían delante (o al
// final); las de un dato que no está en su Excel y nadie ha rellenado, no.
function shapedByFile(hoja, a, now, clients, { fileIdx, title, width }) {
  const list = fileIdx().map((i) => ({ col: { id: a.cols[i].id, title: title(i), key: a.cols[i].key }, w: width(i) }));
  const placed = (id) => list.findIndex((x) => x.col.id === id);
  const used = (col) => Object.values(clients).some((c) => !c.borrado && String(cellValue(c, col) ?? '').trim());
  hoja.cols.forEach((col, j) => {
    if (placed(col.id) >= 0) return;
    if (!col.key.startsWith('extra:') && !used(col)) return;
    let at = -1;
    for (let k = j - 1; k >= 0 && at < 0; k--) at = placed(hoja.cols[k].id);
    const item = { col, w: (hoja.widths || [])[j] || null };
    if (at < 0) list.push(item);
    else list.splice(at + 1, 0, item);
  });
  const { origen, ...rest } = hoja;
  return { ...rest, cols: list.map((x) => x.col), widths: list.map((x) => x.w), topRows: a.headerIdx, mod: stampAfter(hoja.mod, now) };
}

function emptyPlan(now) {
  return {
    parar: null, frase: null, now,
    hojas: [], hojaExcel: null, conBase: false, baseFecha: null, fila: null,
    titulos: [], columnas: [], ignoradas: [],
    pausadas: [], choques: [], faltan: [], vaciados: [],
    hoja: null, diff: null,
    resumen: { filas: 0, nuevos: 0, cambiados: 0, iguales: 0, papelera: 0, pausadas: 0, choques: 0, faltan: 0 },
  };
}

function stop(plan, motivo, detalle = '') {
  plan.parar = { motivo, texto: MOTIVOS[motivo] + (detalle ? ': ' + detalle : '') };
  plan.frase = FRASE_PARADA;
  plan.resumen.pausadas = plan.pausadas.length; // las filas que se listan para el informe
  return plan;
}

/**
 * Qué haría subir este Excel. No cambia nada y nunca lanza.
 * @param source { data: Uint8Array, XLSX } o { sheets } (salida de readWorkbook)
 * @param ctx { clients, hoja, sheetName (hoja de Excel de la última vez), purgados, now }
 * @returns plan:
 *   parar: null | { motivo, texto }  no se aplica nada (problema de columna o fallo); motivo:
 *     'no-se-lee' (no es un Excel), 'vacio' (sin hojas con datos), 'sin-nombre' (no hay columna
 *     del nombre), 'sin-filas', 'nombres-vacios' (más de la mitad de las filas sin nombre),
 *     'filas-movidas' (muchas filas no son las de su «ID de la app»), 'error' (fallo inesperado;
 *     texto lleva la pila)
 *   frase: la frase para su padre (FRASE_PARADA, o «N filas se han quedado en pausa…») o null
 *   hojas, hojaExcel: hojas del libro y la usada; conBase, baseFecha: trae la hoja escondida
 *   fila: número de fila de los títulos; titulos: tal cual (sin título: «Columna X»)
 *   columnas: [{ letra, titulo, id, dato, nueva, por }]; ignoradas: las quitadas en la app
 *   pausadas: [{ fila, motivo, texto, con?, appId?, valores: [{ letra, columna, valor }] }] filas
 *     que no se aplican; motivo: 'sin-nombre', 'repetido' (con: las otras filas) o 'no-coincide'
 *     (otro nombre y otra dirección que el cliente de su «ID de la app»). Con parar
 *     'filas-movidas' lista esas filas.
 *   choques: [{ id, nombre, direccion, poblacion, campo, columna, antiguo, cambiado, nuevo }]
 *   faltan: [{ id, nombre, direccion, poblacion }] (se quedan; no es un error)
 *   vaciados: [{ fila, appId, nombre }] filas de clientes vaciados de la papelera (no vuelven)
 *   hoja: la hoja que hay que guardar (store.setSheet) o null si no cambia
 *   resumen: { filas, nuevos, cambiados, iguales, papelera, pausadas, choques, faltan }
 *     (pausadas === pausadas.length siempre)
 *   diff: para applyUpload (null si parar)
 */
export function planUpload(source, ctx = {}) {
  const plan = emptyPlan(ctx.now || new Date().toISOString());
  try {
    return buildPlan(plan, source, ctx);
  } catch (e) {
    // Nunca se escapa un fallo: la subida se para y la pila queda en el informe para Claude
    plan.diff = null;
    plan.hoja = null;
    return stop(plan, 'error', (e && e.stack) || String(e));
  }
}

function buildPlan(plan, source, ctx) {
  const clients = ctx.clients || {};
  const hoja = ctx.hoja || null;
  const now = plan.now;
  let sheets;
  try {
    sheets = source.sheets || readWorkbook(source.data, source.XLSX);
  } catch (e) {
    return stop(plan, 'no-se-lee', (e && e.message) || String(e));
  }
  const base = sheets.base || null;
  plan.hojas = sheets.map((s) => s.name);
  plan.conBase = !!base;
  plan.baseFecha = base ? base.fecha : null;
  if (!sheets.length) return stop(plan, 'vacio');

  // La hoja de Excel de la última vez primero; si no, la primera con nombres y filas
  const order = [...sheets].sort((x, y) => (y.name === ctx.sheetName) - (x.name === ctx.sheetName));
  let chosen = null;
  for (const s of order) {
    const a = analyzeSheet(s, { hoja, base });
    if (!chosen || (chosen.a.mapping.nombre === undefined && a.mapping.nombre !== undefined)) chosen = { s, a };
    if (a.mapping.nombre !== undefined && a.dataRows.length) { chosen = { s, a }; break; }
  }
  const { s, a } = chosen;
  plan.hojaExcel = s.name;
  plan.fila = a.headerIdx + 1;
  plan.titulos = a.headers;
  plan.columnas = a.cols.map((c, i) => ({ letra: columnLetter(i), titulo: a.headers[i], id: c.id, dato: c.key, nueva: !!c.nueva, por: c.por }));
  plan.ignoradas = plan.columnas.filter((c) => c.por === 'quitada');
  if (a.mapping.nombre === undefined) return stop(plan, 'sin-nombre');

  const { records, sinNombre } = readRecords(s, a, a.mapping, base);
  plan.resumen.filas = records.length + sinNombre.length;
  if (!plan.resumen.filas) return stop(plan, 'sin-filas');
  if (!records.length || sinNombre.length * 2 > plan.resumen.filas) {
    return stop(plan, 'nombres-vacios', `${sinNombre.length} de ${plan.resumen.filas} filas sin nombre`);
  }

  // Problemas de fila: solo esas filas quedan en pausa, con todos sus valores para el informe
  const dups = duplicates(records);
  const porId = records.filter((r) => !dups.has(r) && r.appId && clients[r.appId]);
  const movidas = new Set(porId.filter((r) => notItsRow(r, clients[r.appId])));
  const pausadas = [
    ...sinNombre.map((x) => ({ fila: x.row, motivo: 'sin-nombre', texto: 'Fila con datos pero sin nombre', appId: x.appId })),
    ...[...dups].map(([r, d]) => ({ fila: r.row, motivo: 'repetido', texto: d.texto, con: d.con, appId: r.appId })),
    ...[...movidas].map((r) => ({ fila: r.row, motivo: 'no-coincide', texto: 'La fila no es la de su ID de la app (otro nombre y otra dirección)', appId: r.appId })),
  ].sort((x, y) => x.fila - y.fila);
  plan.pausadas = pausadas.map(({ appId, ...p }) => ({ ...p, ...(appId ? { appId } : {}), valores: rowCells(s, a, p.fila) }));
  // Muchas filas así: el problema es de columnas, no de filas
  if (movidas.size >= 2 && movidas.size * 4 >= porId.length) {
    return stop(plan, 'filas-movidas', `${movidas.size} de ${porId.length} filas`);
  }
  const ok = records.filter((r) => !dups.has(r) && !movidas.has(r));

  const diff = diffImport(clients, ok, { conBase: !!base, baseFecha: plan.baseFecha, purgados: ctx.purgados });
  plan.diff = diff;
  plan.choques = diff.cambiados.flatMap((ch) => ch.changes.filter((x) => x.conflicto).map((x) => ({
    id: ch.id, nombre: ch.nombre, direccion: ch.direccion || '', poblacion: ch.poblacion || '',
    campo: x.field, columna: x.columna, antiguo: x.antes, cambiado: x.cambiado, nuevo: x.despues,
  })));
  // El cliente de una fila en pausa no «falta»
  const enPausa = new Set(pausadas.map((p) => p.appId).filter(Boolean));
  plan.faltan = diff.faltan.filter((f) => !enPausa.has(f.id));
  plan.vaciados = diff.vaciados.map((r) => ({ fila: r.row, appId: r.appId, nombre: r.fields.nombre }));
  // Su Excel: no el que saca la app (sin hoja escondida ni columna «ID de la app»)
  const own = !base && a.mapping.appId === undefined;
  plan.hoja = hojaAfter(hoja, s, a, now, { own, clients });
  plan.resumen = {
    filas: plan.resumen.filas, nuevos: diff.nuevos.length, cambiados: diff.cambiados.length, iguales: diff.iguales.length,
    papelera: diff.enPapelera.length, pausadas: plan.pausadas.length, choques: plan.choques.length, faltan: plan.faltan.length,
  };
  plan.frase = plan.pausadas.length ? frasePausa(plan.pausadas.length) : null;
  return plan;
}

/**
 * Aplica una subida: todo menos las filas en pausa. Los choques entran con lo del Excel y
 * quedan en «Por revisar» (para «Con el antiguo»: store.resolveReview(id, 'mio', [campo])).
 * Nunca borra un cliente y nunca lanza: con un plan parado o un fallo inesperado devuelve
 * ok: false con los clientes tal cual (y el plan queda parado, para uploadAviso).
 * @returns {{ ok, parar, clients, hoja, added, updated, choques }}  hoja: para store.setSheet, o null
 */
export function applyUpload(clients, plan, now = plan && plan.now) {
  const fail = (parar) => {
    if (plan && !plan.parar) { plan.parar = parar; plan.frase = FRASE_PARADA; }
    return { ok: false, parar, clients, hoja: null, added: [], updated: [], choques: [] };
  };
  if (!plan || plan.parar || !plan.diff) return fail((plan && plan.parar) || { motivo: 'error', texto: MOTIVOS.error + ': subida sin preparar' });
  try {
    const res = applyImport(clients, plan.diff, { revisarChoques: true }, now);
    return { ok: true, parar: null, clients: res.clients, hoja: plan.hoja, added: res.added, updated: res.updated, choques: plan.choques };
  } catch (e) {
    return fail({ motivo: 'error', texto: MOTIVOS.error + ': ' + ((e && e.stack) || String(e)) });
  }
}

/**
 * El informe para Samuel (para makeAviso / store.addAviso), o null si no hay nada que contar.
 * extra: datos que añade la pantalla (archivo, versión…), van al principio de detalles.
 */
export function uploadAviso(plan, extra = {}) {
  const r = plan.resumen;
  let tipo = null;
  let mensaje = '';
  if (plan.parar) {
    tipo = 'subida-parada';
    mensaje = 'No se ha subido nada: ' + plan.parar.texto;
  } else if (plan.pausadas.length) {
    tipo = 'subida-filas-en-pausa';
    mensaje = `${plan.pausadas.length} de ${r.filas} filas en pausa (no se han subido); el resto, sí`;
  } else if (plan.choques.length || plan.faltan.length || plan.vaciados.length || plan.ignoradas.length) {
    tipo = 'subida-informe';
    mensaje = 'Subida hecha';
  }
  if (!tipo) return null;
  const extras = [
    plan.choques.length ? `${plan.choques.length} choques (entra lo del Excel; lo de la app, en Por revisar)` : '',
    plan.faltan.length ? `${plan.faltan.length} clientes no están en el Excel (se quedan)` : '',
  ].filter(Boolean);
  if (!plan.parar && extras.length) mensaje += '. ' + extras.join('. ');
  // En un informe de rutina, de los que faltan basta con cuántos y cuáles (sus datos están en la app)
  const faltan = tipo === 'subida-informe' ? { n: plan.faltan.length, ids: plan.faltan.map((f) => f.id) } : plan.faltan;
  return {
    tipo,
    mensaje,
    detalles: {
      ...extra,
      problema: plan.parar,
      resumen: r,
      hojaExcel: plan.hojaExcel,
      hojas: plan.hojas,
      conBase: plan.conBase,
      baseFecha: plan.baseFecha,
      fila: plan.fila,
      titulos: plan.titulos,
      columnas: plan.columnas,
      ignoradas: plan.ignoradas,
      pausadas: plan.pausadas,
      choques: plan.choques,
      vaciados: plan.vaciados,
      faltan,
    },
  };
}
