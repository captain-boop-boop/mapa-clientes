// Compara un Excel nuevo con los clientes guardados y aplica los cambios.
// Funciones puras: reciben y devuelven objetos, no tocan almacenamiento.
//
// Subir un Excel (sin preguntar nada a su padre):
//   planUpload({ data, XLSX }, { clients, hoja, ... })  -> qué haría la subida (no cambia nada)
//   applyUpload(clients, plan, now)                     -> aplica lo que se puede aplicar
//   uploadAviso(plan, extra)                            -> informe para Samuel (store.addAviso)
// Comparación a tres bandas por celda: cómo salió de la app (hoja escondida `_base`) o, si el
// archivo no la trae, cómo vino en la última carga (`c.excel`); cómo viene; cómo está en la app.
// Solo entra lo que cambió en el Excel. Si cambió en los dos sitios (choque) entra lo del Excel
// y lo de la app queda guardado en «Por revisar» para poder volver a ello.

import { FIELDS, FIELD_KEYS, ADDRESS_KEYS, norm, normAddress, newClient, haversine, touch, uid } from './model.js';
import { readWorkbook, analyzeSheet, readRecords, rowCells, columnLetter, NOTES_APP } from './excel.js';
import { splitNotes, joinNotes } from './notesColumn.js';
import { NOT_COLUMNS } from './sheet.js';

const LABELS = Object.fromEntries(FIELDS.map((f) => [f.key, f.label.replace(' (calle y número)', '')]));

function keyNameAddr(f) {
  const n = norm(f.nombre);
  const a = normAddress(f.direccion);
  return n && a ? n + '|' + a : '';
}
function keyNameTown(f) {
  const n = norm(f.nombre);
  const t = norm(f.poblacion);
  return n && t ? n + '|' + t : '';
}

function indexBy(list, keyFn) {
  const m = new Map();
  for (const item of list) {
    const k = keyFn(item);
    if (!k) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(item);
  }
  return m;
}

function coordsDiffer(a, b) {
  if (!Number.isFinite(a?.lat) || !Number.isFinite(b?.lat)) return Number.isFinite(a?.lat) !== Number.isFinite(b?.lat);
  return haversine([a.lat, a.lng], [b.lat, b.lng]) > 5;
}

// ---------- Valores de un dato ----------

// key: 'telefono'… o 'extra:<id>'. obj: { fields, extra } (un registro, la base o c.excel)
function valueOf(obj, key) {
  if (key.startsWith('extra:')) return ((obj && obj.extra) || {})[key.slice(6)] || '';
  return ((obj && obj.fields) || {})[key] || '';
}
function appValue(c, key) {
  if (key.startsWith('extra:')) return (c.extra || {})[key.slice(6)] || '';
  return c[key] || '';
}
// Cuándo se cambió ese dato en la app
function modOf(c, key) {
  const m = c.mod || {};
  if (key.startsWith('extra:')) return m[key] || m.extraBase || m.extra || c.modificado || c.creado || '';
  return m[key] || c.modificado || c.creado || '';
}

// Compara a tres bandas. bv === null: no se sabe cómo estaba (cliente que nunca vino de un Excel).
// Devuelve null (nada que hacer) o { conflicto }.
function decide(nv, cur, bv) {
  if (bv !== null) {
    if (nv === bv || nv === cur) return null; // su Excel no lo cambió, o ya está igual
    return { conflicto: cur !== bv }; // cambiado también en la app: choque
  }
  if (!nv || nv === cur) return null;
  return { conflicto: !!cur };
}

// ---------- Notas del móvil en su columna de notas ----------

const byFecha = (a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Notas del móvil que podían ir en la celda: las activas y, si se sabe cuándo se descargó el
// Excel, las que se borraron después (al descargar aún estaban)
function noteCandidates(c, desde) {
  return (c.notas || [])
    .filter((n) => String(n.texto ?? '').trim() && (!n.borrada || (desde && n.borrada > desde)))
    .map(({ borrada, ...n }) => n)
    .sort(byFecha);
}

const TERMINAL = /[.!?…]$/;
const sepAfter = (t) => (TERMINAL.test(t) ? ' ' : '. ');

// Las notas que la celda lleva al final, unidas como joinNotes (por fecha, cada una separada por
// lo que pide la anterior). Se buscan desde el final y se saltan las que no están: una escrita
// después de sacar el Excel, o una escrita sin conexión con fecha anterior que llegó más tarde.
function notesInCell(cell, cands, prev) {
  let rest = String(cell ?? '').trimEnd();
  let last = true;
  const found = [];
  for (let i = cands.length - 1; i >= 0 && rest; i--) {
    const t = String(cands[i].texto).trim();
    const tail = last ? t : t + sepAfter(t);
    if (!rest.endsWith(tail)) continue;
    found.unshift(cands[i]);
    rest = rest.slice(0, rest.length - tail.length);
    last = false;
  }
  // splitNotes decide los separadores exactos; si no cuadra, se quitan desde la más antigua
  while (found.length && splitNotes(cell, found, prev).borrar.length) found.shift();
  return found;
}

// La celda sin las notas del móvil que lleva al final (sin borrar ninguna)
function stripTail(cell, cands, prev) {
  const en = notesInCell(cell, cands, prev);
  return en.length ? splitNotes(cell, en, prev).base : cell;
}

const liveIds = (c) => new Set((c.notas || []).filter((n) => !n.borrada).map((n) => n.id));

// Su columna de notas: su texto (observaciones) y, detrás, las notas del móvil.
// Devuelve { nv, bv, borrar }: su texto nuevo, el de base (o null) y las notas del móvil que su
// padre quitó de la celda o metió en su texto. Solo se borran notas que estaban en la celda del
// Excel que sacó la app (hoja escondida): sin ella no se borra ninguna.
function notesFieldChange(c, cell, baseCell, fromFile, desde) {
  const prev = c.observaciones || '';
  if (fromFile) {
    const en = notesInCell(baseCell, noteCandidates(c, desde), prev);
    if (!en.length) return { nv: cell, bv: baseCell, borrar: [] };
    const s = splitNotes(cell, en, prev);
    const live = liveIds(c);
    return { nv: s.base, bv: splitNotes(baseCell, en, prev).base, borrar: s.borrar.filter((id) => live.has(id)) };
  }
  const cands = noteCandidates(c, null);
  return { nv: stripTail(cell, cands, prev), bv: baseCell === null ? null : stripTail(baseCell, cands, prev), borrar: [] };
}

// La columna «Notas» que añade la app: solo notas del móvil. Lo que su padre escriba ahí se
// guarda como nota nueva (nunca en observaciones). Devuelve { borrar, nueva } o null.
function notesAppChange(c, cell, baseCell, desde) {
  if (baseCell !== null) {
    const en = notesInCell(baseCell, noteCandidates(c, desde), '');
    const s = en.length ? splitNotes(cell, en, '') : { base: cell, borrar: [] };
    const sb = en.length ? splitNotes(baseCell, en, '') : { base: baseCell };
    const live = liveIds(c);
    const rest = String(s.base).trim();
    const borrar = s.borrar.filter((id) => live.has(id));
    const nueva = rest && rest !== String(sb.base).trim() ? rest : '';
    return borrar.length || nueva ? { borrar, nueva } : null;
  }
  // Sin saber cómo salió: no se borra nada; solo se guarda texto que no esté ya en sus notas
  const live = (c.notas || []).filter((n) => !n.borrada);
  const rest = String(stripTail(cell, noteCandidates(c, null), '')).trim();
  return rest && !joinNotes('', live).includes(rest) ? { borrar: [], nueva: rest } : null;
}

// Notas con algunas borradas ahora y, si hay, una nueva
export function notesAfter(notas, borrar = [], nueva = '', now = new Date().toISOString()) {
  let list = (notas || []).map((n) => (borrar.includes(n.id) && !n.borrada ? { ...n, borrada: now } : n));
  if (nueva) list = [...list, { id: uid(), fecha: now, texto: nueva }];
  return list;
}

// ---------- Comparar un cliente con su fila ----------

function compareClient(c, r, opts) {
  const snap = c.excel || null;
  const fromFile = (k) => !!(r.base && r.base.has && r.base.has.has(k));
  const baseOf = (k) => (fromFile(k) ? valueOf(r.base, k) : snap ? valueOf(snap, k) : null);
  const keys = r.present
    ? [...r.present]
    : [...FIELD_KEYS, ...new Set([...Object.keys(r.extra || {}), ...Object.keys((snap && snap.extra) || {})].map((k) => 'extra:' + k))];
  // Ya lo trajo una subida (y este archivo se descargó antes de esa subida, o no se sabe cuándo):
  // no es un cambio de su Excel. Así subir dos veces el mismo archivo no pisa lo de después.
  const sub = c.subido || {};
  const brought = (k, raw) => {
    const s = sub[k];
    return !!s && s.v === raw && (!fromFile(k) || !opts.baseFecha || opts.baseFecha < (s.t || ''));
  };
  // Choques anteriores sin decidir: lo escrito a mano en la app sigue en juego
  const pend = new Map(reviewItems(c).filter((x) => x.aplicado).map((x) => [x.field, x]));
  const withPending = (k, nv, d) => {
    const p = d && pend.get(k);
    if (!p || (p.antes || '') === nv) return d;
    return { conflicto: true, antes: p.antes || '', cambiado: p.cambiado, notas: p.notas || [] };
  };
  const valores = {};
  const changes = [];
  let borrarNotas = [];
  let notaNueva = '';
  const label = (k) => (k.startsWith('extra:') ? k.slice(6) : LABELS[k]);
  const push = (k, nv, cur, d, notas = []) => {
    const all = [...new Set([...(d.notas || []), ...notas])];
    changes.push({
      field: k, label: label(k), columna: (r.titulos && r.titulos[k]) || label(k),
      antes: d.antes !== undefined ? d.antes : cur, despues: nv, conflicto: d.conflicto,
      cambiado: d.cambiado || modOf(c, k), ...(all.length ? { notas: all } : {}),
    });
  };
  for (const k of keys) {
    if (k === NOTES_APP) {
      const cell = r.notasApp || '';
      const baseCell = fromFile(NOTES_APP) ? r.base.notasApp || '' : null;
      if ((baseCell !== null && cell === baseCell) || brought(k, cell)) continue;
      const ch = notesAppChange(c, cell, baseCell, opts.baseFecha);
      if (ch) { borrarNotas.push(...ch.borrar); notaNueva = ch.nueva; }
      continue;
    }
    const cur = appValue(c, k);
    if (k === 'observaciones') {
      const cell = r.fields.observaciones || '';
      const baseCell = baseOf(k);
      const ff = fromFile(k);
      if ((baseCell !== null && cell === baseCell) || brought(k, cell)) {
        valores[k] = ff ? cur : stripTail(cell, noteCandidates(c, null), cur);
        continue;
      }
      const { nv, bv, borrar } = notesFieldChange(c, cell, baseCell, ff, opts.baseFecha);
      valores[k] = nv;
      const d = withPending(k, nv, decide(nv, cur, bv));
      if (d && d.conflicto) push(k, nv, cur, d, borrar);
      else {
        if (d) push(k, nv, cur, d);
        borrarNotas.push(...borrar);
      }
      continue;
    }
    const nv = valueOf(r, k);
    valores[k] = nv;
    const d = brought(k, nv) ? null : withPending(k, nv, decide(nv, cur, baseOf(k)));
    if (d) push(k, nv, cur, d);
  }
  // Posición: la que traen las columnas escondidas del Excel de la app es la de la app al
  // descargarlo, así que no mueve al cliente; la de otro Excel entra si cambió desde la última carga
  let coords = false;
  if (!opts.conBase && Number.isFinite(r.lat) && Number.isFinite(r.lng)) {
    const prev = snap && Number.isFinite(snap.lat) ? { lat: snap.lat, lng: snap.lng } : null;
    if (!prev || coordsDiffer(prev, r)) coords = coordsDiffer(c, r);
  }
  return { changes, coords, borrarNotas: [...new Set(borrarNotas)], notaNueva, valores };
}

/**
 * @param {Object<string, object>} clients  mapa id -> cliente (incluye los de la papelera)
 * @param {Array} records  salida de buildRecords() / readRecords().records
 * @param {object} opts
 *   conBase: el archivo trae la hoja escondida (lo sacó la app): no cambia `c.excel` ni la posición
 *   baseFecha: cuándo se descargó (de la hoja escondida)
 *   purgados: { id: fecha } de clientes vaciados de la papelera: sus filas no los resucitan
 */
export function diffImport(clients, records, opts = {}) {
  const list = Object.values(clients);
  const byId = new Map(list.map((c) => [c.id, c]));
  const byCode = indexBy(list, (c) => norm(c.codigo));
  const byNameAddr = indexBy(list, (c) => keyNameAddr(c));
  const byNameTown = indexBy(list, (c) => keyNameTown(c));
  const byName = indexBy(list, (c) => norm(c.nombre));
  const purgados = opts.purgados || {};
  const recordNameCount = new Map();
  for (const r of records) {
    const n = norm(r.fields.nombre);
    recordNameCount.set(n, (recordNameCount.get(n) || 0) + 1);
  }

  const used = new Set();
  const pick = (candidates, r) => {
    if (!candidates) return null;
    const free = candidates.filter((c) => !used.has(c.id));
    if (!free.length) return null;
    // No emparejar si ambos tienen código y es distinto
    const rc = norm(r.fields.codigo);
    const ok = free.filter((c) => !(rc && norm(c.codigo) && norm(c.codigo) !== rc));
    return ok[0] || null;
  };

  const result = {
    nuevos: [], cambiados: [], iguales: [], enPapelera: [], desaparecidos: [], faltan: [], vaciados: [],
    total: records.length, conBase: !!opts.conBase, baseFecha: opts.baseFecha || null,
  };

  for (const r of records) {
    let c = null;
    if (r.appId && byId.has(r.appId) && !used.has(r.appId)) c = byId.get(r.appId);
    // Un cliente vaciado de la papelera no vuelve por traerlo un Excel viejo
    if (!c && r.appId && purgados[r.appId]) { result.vaciados.push(r); continue; }
    if (!c && norm(r.fields.codigo)) c = pick(byCode.get(norm(r.fields.codigo)), r);
    if (!c) c = pick(byNameAddr.get(keyNameAddr(r.fields)), r);
    if (!c) c = pick(byNameTown.get(keyNameTown(r.fields)), r);
    if (!c) {
      const n = norm(r.fields.nombre);
      const cands = byName.get(n);
      if (cands && cands.length === 1 && recordNameCount.get(n) === 1) c = pick(cands, r);
    }
    if (!c) { result.nuevos.push(r); continue; }
    used.add(c.id);

    if (c.borrado) { result.enPapelera.push({ id: c.id, record: r }); continue; }

    const cmp = compareClient(c, r, opts);
    if (cmp.changes.length || cmp.coords || cmp.borrarNotas.length || cmp.notaNueva) {
      result.cambiados.push({
        id: c.id, nombre: c.nombre, poblacion: c.poblacion, direccion: c.direccion, record: r,
        changes: cmp.changes, coords: cmp.coords, conflicto: cmp.changes.some((x) => x.conflicto),
        borrarNotas: cmp.borrarNotas, notaNueva: cmp.notaNueva, valores: cmp.valores,
      });
    } else {
      result.iguales.push({ id: c.id, record: r, valores: cmp.valores });
    }
  }

  for (const c of list) {
    if (c.borrado || used.has(c.id)) continue;
    // Faltan en el Excel: se quedan (subir un Excel nunca borra) y se apuntan en el informe
    result.faltan.push({ id: c.id, nombre: c.nombre, direccion: c.direccion || '', poblacion: c.poblacion || '' });
    if (c.origen === 'excel' && c.excel) {
      result.desaparecidos.push({ id: c.id, nombre: c.nombre, poblacion: c.poblacion });
    }
  }
  return result;
}

// Lo último que trajo una subida (cualquier Excel, también el que saca la app) para cada dato
// que trae este archivo: { dato: { v, t } }. null si no cambia nada. Ver `brought`.
function subidoAfter(prev, r, now) {
  const out = { ...(prev || {}) };
  let changed = false;
  for (const k of r.present || []) {
    const v = k === NOTES_APP ? r.notasApp || '' : valueOf(r, k);
    if (out[k] && out[k].v === v) continue;
    out[k] = { v, t: now };
    changed = true;
  }
  return changed ? out : null;
}

// Lo que dijo su Excel la última vez: solo cambia lo que trae este (lo que no trae se recuerda)
function snapshot(r, prev = null) {
  const fields = { ...((prev && prev.fields) || {}) };
  const extra = { ...((prev && prev.extra) || {}) };
  const keys = r.present ? [...r.present] : [...FIELD_KEYS, ...Object.keys(r.extra || {}).map((k) => 'extra:' + k)];
  if (!r.present) for (const k of Object.keys(extra)) delete extra[k];
  for (const k of keys) {
    if (k === NOTES_APP) continue;
    if (k.startsWith('extra:')) {
      const v = (r.extra || {})[k.slice(6)];
      if (v) extra[k.slice(6)] = v; else delete extra[k.slice(6)];
    } else fields[k] = (r.fields || {})[k] || '';
  }
  const hasCoords = Number.isFinite(r.lat) && Number.isFinite(r.lng);
  return { fields, extra, lat: hasCoords ? r.lat : null, lng: hasCoords ? r.lng : null };
}

/**
 * Aplica el resultado de diffImport. Nunca borra un cliente.
 * @param {object} opts
 *   revisarChoques: lo cambiado en los dos sitios se aplica con lo del Excel y lo de la app
 *     queda en «Por revisar» (`aplicado: true`, ver reviewItems). Es lo que hace applyUpload.
 *   decisions: Map id -> 'excel' | 'mio' | 'luego' para cada cliente cambiado
 *     (por defecto 'excel'). 'luego' lo deja en "Por revisar" sin tocar sus datos.
 *   skipChanges: Set de ids que NO se quieren aplicar (equivale a 'mio')
 * @returns {{clients, added: string[], updated: string[], removed: [], deferred: string[]}}
 */
export function applyImport(clients, diff, opts = {}, now = new Date().toISOString()) {
  const skip = opts.skipChanges || new Set();
  const decisions = opts.decisions || new Map();
  const conBase = !!diff.conBase;
  const out = { ...clients };
  const added = [];
  const updated = [];
  const deferred = [];

  for (const r of diff.nuevos) {
    const c = newClient(r.fields, now);
    c.extra = { ...(r.extra || {}) };
    c.origen = 'excel';
    c.excel = snapshot(r);
    const sub = subidoAfter(null, r, now);
    if (sub) c.subido = sub;
    // Lo escrito en la columna «Notas» de la app es una nota del móvil
    if (r.notasApp && r.notasApp.trim()) c.notas = [{ id: uid(), fecha: now, texto: r.notasApp.trim() }];
    if (Number.isFinite(r.lat) && Number.isFinite(r.lng)) {
      c.lat = r.lat; c.lng = r.lng; c.geo = 'exacta';
    }
    out[c.id] = c;
    added.push(c.id);
  }

  for (const ch of diff.cambiados) {
    const prev = out[ch.id];
    if (!prev) continue;
    const c = { ...prev, extra: { ...(prev.extra || {}) } };
    const touched = [];
    const sub = subidoAfter(prev.subido, ch.record, now);
    if (sub) { c.subido = sub; touched.push('subido'); }
    // El Excel que sacó la app no es «lo que dijo su Excel»: c.excel solo cambia con los demás
    if (!conBase) {
      c.excel = snapshot(ch.record, prev.excel);
      touched.push('excel');
      // Lo pendiente que este Excel ya no dice se quita
      if (prunePending(c, ch.valores || {})) touched.push('revisar');
    }
    const choice = skip.has(ch.id) ? 'mio' : (decisions.get(ch.id) || 'excel');
    if (choice === 'excel') {
      Object.assign(c, applyChanges(c, ch.changes, ch.coords ? { lat: ch.record.lat, lng: ch.record.lng } : null, touched));
      const review = opts.revisarChoques ? ch.changes.filter((x) => x.conflicto) : [];
      // Notas del móvil que su padre quitó: ya; las de un choque, solo si elige lo nuevo
      const borrar = [...(ch.borrarNotas || [])];
      for (const x of ch.changes) if (x.notas && !review.includes(x)) borrar.push(...x.notas);
      if (borrar.length || ch.notaNueva) c.notas = notesAfter(c.notas, borrar, ch.notaNueva, now);
      updated.push(c.id);
      // Los datos que trae este Excel quedan decididos; lo demás pendiente sigue pendiente
      if (dropPending(c, ch.changes.map((x) => x.field), !!ch.coords)) touched.push('revisar');
      if (review.length) {
        c.revisar = appliedReview(c.revisar, review, now);
        touched.push('revisar');
      }
    } else if (choice === 'mio') {
      if (dropPending(c, ch.changes.map((x) => x.field), !!ch.coords)) touched.push('revisar');
    } else if (choice === 'luego') {
      c.revisar = pendingReview(c.revisar, ch, now);
      touched.push('revisar');
      deferred.push(c.id);
    }
    if (!c.origen) { c.origen = 'excel'; touched.push('origen'); }
    touch(c, touched, now);
    out[c.id] = c;
  }

  for (const it of diff.iguales) {
    const prev = out[it.id];
    if (!prev) continue;
    const sub = subidoAfter(prev.subido, it.record, now);
    if (conBase && !sub) continue; // el Excel de la app sin cambios: nada que guardar
    const c = { ...prev };
    const touched = [];
    if (sub) { c.subido = sub; touched.push('subido'); }
    if (!conBase) {
      c.excel = snapshot(it.record, prev.excel);
      c.origen = prev.origen || 'excel';
      touched.push('excel');
      if (prunePending(c, it.valores || {})) touched.push('revisar');
    }
    // Con sello, para que en el otro aparato no vuelva la foto antigua del Excel
    out[it.id] = touch(c, touched, now);
  }
  if (!conBase) {
    for (const it of diff.enPapelera) {
      const prev = out[it.id];
      if (!prev) continue;
      const c = { ...prev, excel: snapshot(it.record, prev.excel), origen: prev.origen || 'excel' };
      const touched = ['excel'];
      if (prunePending(c, it.valores || {})) touched.push('revisar');
      out[it.id] = touch(c, touched, now);
    }
  }
  return { clients: out, added, updated, removed: [], deferred };
}

// Aplica una lista de cambios del Excel a una copia del cliente.
// Devuelve los datos cambiados y apunta en `touched` qué se ha tocado.
export function applyChanges(c, changes, coords, touched = []) {
  const res = { extra: { ...(c.extra || {}) } };
  let addressChanged = false;
  for (const x of changes) {
    if (x.field.startsWith('extra:')) {
      const k = x.field.slice(6);
      if (x.despues) res.extra[k] = x.despues; else delete res.extra[k];
      touched.push('extra', x.field);
    } else {
      res[x.field] = x.despues;
      touched.push(x.field);
      if (ADDRESS_KEYS.includes(x.field)) addressChanged = true;
    }
  }
  if (coords && Number.isFinite(coords.lat)) {
    res.lat = coords.lat; res.lng = coords.lng; res.geo = 'exacta';
    touched.push('loc');
  } else if (addressChanged && c.geo !== 'manual') {
    res.geo = 'pendiente';
    touched.push('loc');
  }
  return res;
}

// Quita de lo pendiente lo que el Excel nuevo ya no dice (valores: dato -> lo que dice).
// Lo ya aplicado de un choque no se quita así: solo al decidirlo. Devuelve si cambió algo.
function prunePending(c, valores) {
  if (!c.revisar) return false;
  const all = c.revisar.cambios || [];
  const keep = all.filter((x) => x.aplicado || !(x.field in valores) || valores[x.field] === (x.despues || ''));
  if (keep.length === all.length) return false;
  setPending(c, keep, c.revisar.coords);
  return true;
}

// Quita de lo pendiente unos datos ya decididos. Devuelve si cambió algo.
function dropPending(c, fields, coordsDecided) {
  if (!c.revisar) return false;
  const keep = (c.revisar.cambios || []).filter((x) => !fields.includes(x.field));
  const coords = coordsDecided ? null : c.revisar.coords;
  if (keep.length === (c.revisar.cambios || []).length && coords === c.revisar.coords) return false;
  setPending(c, keep, coords);
  return true;
}

function setPending(c, cambios, coords) {
  if (!cambios.length && !coords) delete c.revisar;
  else c.revisar = { ...c.revisar, cambios, coords: coords || null };
}

// Cambios aplazados ("Decidir más tarde"): se juntan con los que ya hubiera
function pendingReview(prev, ch, now) {
  const byField = new Map(((prev && prev.cambios) || []).map((x) => [x.field, x]));
  for (const x of ch.changes) {
    byField.set(x.field, { field: x.field, label: x.label, despues: x.despues, ...(x.notas && x.notas.length ? { notas: x.notas } : {}) });
  }
  const coords = ch.coords ? { lat: ch.record.lat, lng: ch.record.lng } : (prev && prev.coords) || null;
  return { fecha: now, cambios: [...byField.values()], coords };
}

// Choques ya aplicados con lo del Excel: queda lo que había en la app (antes) por si elige lo antiguo
function appliedReview(prev, changes, now) {
  const byField = new Map(((prev && prev.cambios) || []).map((x) => [x.field, x]));
  for (const x of changes) {
    byField.set(x.field, {
      field: x.field, label: x.columna || x.label, despues: x.despues, antes: x.antes, aplicado: true,
      cambiado: x.cambiado, ...(x.notas && x.notas.length ? { notas: x.notas } : {}),
    });
  }
  return { ...(prev || {}), fecha: now, cambios: [...byField.values()], coords: (prev && prev.coords) || null };
}

// Lo que queda por decidir de un cliente. Cada cosa: { field, label, despues, ahora, nuevo,
// antiguo, aplicado?, antes?, cambiado?, notas? }. nuevo: lo del Excel; antiguo: lo de la app.
//   Sin aplicar (Decidir más tarde): sigue pendiente mientras la app no tenga lo del Excel.
//   Aplicado (choque): sigue pendiente mientras la app tenga lo del Excel y antes fuera distinto.
export function reviewItems(c) {
  if (!c || !c.revisar) return [];
  const out = [];
  for (const x of c.revisar.cambios || []) {
    const cur = appValue(c, x.field);
    const despues = x.despues || '';
    const live = x.aplicado ? cur === despues && (x.antes || '') !== cur : cur !== despues;
    if (live) out.push({ ...x, ahora: cur, nuevo: despues, antiguo: x.aplicado ? x.antes || '' : cur });
  }
  return out;
}

/**
 * Qué hacer al decidir lo pendiente de un cliente (lo usa store.resolveReview).
 * choice: 'excel' («Con el nuevo», lo del Excel) | 'mio' («Con el antiguo», lo de la app).
 * fields: solo esos datos (por defecto todos, también la posición).
 * @returns {{ changes: {field, despues}[], coords, borrarNotas: string[], revisar }}
 *   changes y coords para applyChanges; borrarNotas: notas del móvil que hay que borrar;
 *   revisar: lo que queda pendiente (o null).
 */
export function decideReview(c, choice, fields = null) {
  const all = (c && c.revisar && c.revisar.cambios) || [];
  const pick = (x) => !fields || fields.includes(x.field);
  const changes = [];
  const borrarNotas = [];
  for (const x of reviewItems(c).filter(pick)) {
    if (x.aplicado) {
      if (choice === 'mio') changes.push({ field: x.field, despues: x.antes || '' });
      else borrarNotas.push(...(x.notas || []));
    } else if (choice === 'excel') {
      changes.push({ field: x.field, despues: x.despues || '' });
      borrarNotas.push(...(x.notas || []));
    }
  }
  const pendingCoords = (c && c.revisar && c.revisar.coords) || null;
  const coords = !fields && choice === 'excel' ? pendingCoords : null;
  const rest = all.filter((x) => !pick(x));
  const keepCoords = fields ? pendingCoords : null;
  const revisar = rest.length || keepCoords ? { ...c.revisar, cambios: rest, coords: keepCoords } : null;
  return { changes, coords, borrarNotas, revisar };
}

// ---------- Subir un Excel ----------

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

const UNNAMED = /^Columna [A-Z]+$/;

// La hoja (columnas de la tabla) después de subir: sin hoja, la de este Excel; con hoja, la misma
// con las columnas nuevas de este Excel en su sitio. null si no cambia.
function hojaAfter(hoja, sheet, a, now) {
  const isCol = (c) => c && c.key && c.key !== NOTES_APP && !NOT_COLUMNS.includes(c.key);
  const title = (i) => (UNNAMED.test(a.headers[i]) ? '' : a.headers[i]);
  const width = (i) => (sheet.widths || [])[i] || null;
  if (!hoja) {
    const idx = a.cols.map((c, i) => i).filter((i) => isCol(a.cols[i]));
    return { cols: idx.map((i) => ({ id: a.cols[i].id, title: title(i), key: a.cols[i].key })), topRows: a.headerIdx, widths: idx.map(width), mod: now };
  }
  const cols = hoja.cols.slice();
  const widths = cols.map((_, i) => (hoja.widths || [])[i] || null);
  const hasData = (i) => a.dataRows.some((r) => String((sheet.text[r] || [])[i] ?? '').trim());
  let after = -1;
  let added = false;
  a.cols.forEach((c, i) => {
    if (!isCol(c)) return;
    if (!c.nueva) {
      const at = cols.findIndex((x) => x.id === c.id);
      if (at >= 0) after = at;
      return;
    }
    if (!title(i) && !hasData(i)) return; // columna vacía y sin título: nada que guardar
    cols.splice(after + 1, 0, { id: c.id, title: title(i), key: c.key });
    widths.splice(after + 1, 0, width(i));
    after++;
    added = true;
  });
  return added ? { ...hoja, cols, widths, mod: now } : null;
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
  return plan;
}

/**
 * Qué haría subir este Excel. No cambia nada.
 * @param source { data: Uint8Array, XLSX } o { sheets } (salida de readWorkbook)
 * @param ctx { clients, hoja, sheetName (hoja de Excel de la última vez), purgados, now }
 * @returns plan:
 *   parar: null | { motivo, texto }  problema de columna: no se aplica nada
 *     (motivo: 'no-se-lee' | 'vacio' | 'sin-nombre' | 'sin-filas' | 'nombres-vacios')
 *   frase: la frase para su padre (parar o filas en pausa) o null
 *   hojas, hojaExcel: hojas del libro y la usada; conBase, baseFecha: trae la hoja escondida
 *   fila: número de fila de los títulos; titulos: tal cual (sin título: «Columna X»)
 *   columnas: [{ letra, titulo, id, dato, nueva, por }]; ignoradas: las quitadas en la app
 *   pausadas: [{ fila, motivo: 'sin-nombre' | 'repetido', texto, con?, valores: [{ letra, columna, valor }] }]
 *   choques: [{ id, nombre, direccion, poblacion, campo, columna, antiguo, cambiado, nuevo }]
 *   faltan: [{ id, nombre, direccion, poblacion }] (se quedan; no es un error)
 *   vaciados: filas de clientes vaciados de la papelera (no vuelven)
 *   hoja: la hoja que hay que guardar (store.setSheet) o null si no cambia
 *   resumen: { filas, nuevos, cambiados, iguales, papelera, pausadas, choques, faltan }
 *   diff: para applyUpload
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
  plan.hoja = hojaAfter(hoja, s, a, now);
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
      faltan: plan.faltan,
    },
  };
}
