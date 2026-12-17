// Compara un Excel con los clientes guardados (emparejar filas y comparar celda a celda) y
// aplica los cambios. Funciones puras: reciben y devuelven objetos, no tocan almacenamiento.
// Comparación a tres bandas por celda: cómo salió de la app (hoja escondida `_base`) o, si el
// archivo no la trae, cómo vino en la última carga de su Excel (`c.excel`); cómo viene; cómo está
// en la app. Solo entra lo que cambió en el Excel (y no lo había traído ya otra subida,
// `c.subido`). Si cambió en los dos sitios (choque) entra lo del Excel y lo de la app queda en
// «Por revisar» (review.js). Las notas del móvil en la celda: importNotes.js. La subida entera
// (columnas, filas en pausa, informe): uploadPlan.js.

import { FIELDS, FIELD_KEYS, ADDRESS_KEYS, norm, normAddress, newClient, haversine, touch, uid, stampAfter } from './model.js';
import { NOTES_APP } from './excel.js';
import { looseCandidates, stripTail, notesFieldChange, notesAppChange, notesAfter } from './importNotes.js';
import { appValue, reviewItems, prunePending, dropPending, pendingReview, appliedReview } from './review.js';

// Lo que usan otras partes de la app (y la pantalla antigua de cargar el Excel) desde aquí
export { reviewItems, decideReview } from './review.js';
export { notesAfter } from './importNotes.js';
export { planUpload, applyUpload, uploadAviso, FRASE_PARADA } from './uploadPlan.js';

const LABELS = Object.fromEntries(FIELDS.map((f) => [f.key, f.label.replace(' (calle y número)', '')]));

export function keyNameAddr(f) {
  const n = norm(f.nombre);
  const a = normAddress(f.direccion);
  return n && a ? n + '|' + a : '';
}
function keyNameTown(f) {
  const n = norm(f.nombre);
  const t = norm(f.poblacion);
  return n && t ? n + '|' + t : '';
}

export function indexBy(list, keyFn) {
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
      // Sin la hoja escondida, qué notas del móvil pueden ir en su celda: si la fila lleva el ID de
      // la app viene de un Excel que sacó la app (todas); si no, solo las que ya había cuando una
      // subida trajo esa celda por última vez
      const hasta = r.appId ? '\uffff' : (sub.observaciones && sub.observaciones.t) || (c.mod && c.mod.excel) || '';
      if ((baseCell !== null && cell === baseCell) || brought(k, cell)) {
        valores[k] = ff ? cur : stripTail(cell, looseCandidates(c, hasta), cur);
        continue;
      }
      const { nv, bv, borrar } = notesFieldChange(c, cell, baseCell, ff, opts.baseFecha, hasta);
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
// `t` va después del que había (stampAfter): así gana al unir con el otro aparato aunque aquel
// viniera de uno con la hora adelantada, igual que el dato que se acaba de cambiar.
function subidoAfter(prev, r, now) {
  const out = { ...(prev || {}) };
  let changed = false;
  for (const k of r.present || []) {
    const v = k === NOTES_APP ? r.notasApp || '' : valueOf(r, k);
    if (out[k] && out[k].v === v) continue;
    out[k] = { v, t: stampAfter(out[k] && out[k].t, now) };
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
