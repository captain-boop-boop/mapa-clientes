// Compara un Excel nuevo con los clientes guardados y aplica los cambios.
// Funciones puras: reciben y devuelven objetos, no tocan almacenamiento.

import { FIELDS, FIELD_KEYS, ADDRESS_KEYS, norm, normAddress, newClient, haversine, touch } from './model.js';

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

/**
 * @param {Object<string, object>} clients  mapa id -> cliente (incluye los de la papelera)
 * @param {Array} records  salida de buildRecords()
 */
export function diffImport(clients, records) {
  const list = Object.values(clients);
  const byId = new Map(list.map((c) => [c.id, c]));
  const byCode = indexBy(list, (c) => norm(c.codigo));
  const byNameAddr = indexBy(list, (c) => keyNameAddr(c));
  const byNameTown = indexBy(list, (c) => keyNameTown(c));
  const byName = indexBy(list, (c) => norm(c.nombre));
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

  const result = { nuevos: [], cambiados: [], iguales: [], enPapelera: [], desaparecidos: [], total: records.length };

  for (const r of records) {
    let c = null;
    if (r.appId && byId.has(r.appId) && !used.has(r.appId)) c = byId.get(r.appId);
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

    const snap = c.excel;
    const changes = [];
    for (const k of FIELD_KEYS) {
      const nv = r.fields[k] || '';
      const cur = c[k] || '';
      if (snap) {
        const old = (snap.fields && snap.fields[k]) || '';
        if (nv === old) continue; // el Excel no ha cambiado este dato
        // Conflicto: también se cambió en la app desde el último Excel
        if (nv !== cur) changes.push({ field: k, label: LABELS[k], antes: cur, despues: nv, conflicto: cur !== old });
      } else if (nv && nv !== cur) {
        changes.push({ field: k, label: LABELS[k], antes: cur, despues: nv, conflicto: !!cur });
      }
    }
    const oldExtra = (snap && snap.extra) || null;
    const keys = new Set([...Object.keys(r.extra || {}), ...Object.keys(oldExtra || {})]);
    for (const k of keys) {
      const nv = (r.extra || {})[k] || '';
      const cur = (c.extra || {})[k] || '';
      if (oldExtra) {
        const old = oldExtra[k] || '';
        if (nv === old) continue;
        if (nv !== cur) changes.push({ field: 'extra:' + k, label: k, antes: cur, despues: nv, conflicto: cur !== old });
      } else if (nv && nv !== cur) {
        changes.push({ field: 'extra:' + k, label: k, antes: cur, despues: nv, conflicto: !!cur });
      }
    }
    let coords = false;
    if (Number.isFinite(r.lat) && Number.isFinite(r.lng)) {
      const prev = snap ? { lat: snap.lat, lng: snap.lng } : null;
      if (!prev || coordsDiffer(prev, r)) coords = coordsDiffer(c, r);
    }
    if (changes.length || coords) {
      result.cambiados.push({ id: c.id, nombre: c.nombre, poblacion: c.poblacion, record: r, changes, coords, conflicto: changes.some((x) => x.conflicto) });
    } else {
      result.iguales.push({ id: c.id, record: r });
    }
  }

  for (const c of list) {
    if (c.borrado || used.has(c.id)) continue;
    if (c.origen === 'excel' && c.excel) {
      result.desaparecidos.push({ id: c.id, nombre: c.nombre, poblacion: c.poblacion });
    }
  }
  return result;
}

function snapshot(r) {
  return {
    fields: { ...r.fields },
    extra: { ...(r.extra || {}) },
    lat: Number.isFinite(r.lat) ? r.lat : null,
    lng: Number.isFinite(r.lng) ? r.lng : null,
  };
}

/**
 * Aplica el resultado de diffImport.
 * @param {object} opts
 *   decisions: Map id -> 'excel' | 'mio' | 'luego' para cada cliente cambiado
 *     (por defecto 'excel'). 'luego' lo deja en "Por revisar" sin tocar sus datos.
 *   skipChanges: Set de ids que NO se quieren aplicar (equivale a 'mio')
 *   removeMissing: Set de ids de "desaparecidos" que se mandan a la papelera
 * @returns {{clients, added: string[], updated: string[], removed: string[], deferred: string[]}}
 */
export function applyImport(clients, diff, opts = {}, now = new Date().toISOString()) {
  const skip = opts.skipChanges || new Set();
  const decisions = opts.decisions || new Map();
  const remove = opts.removeMissing || new Set();
  const out = { ...clients };
  const added = [];
  const updated = [];
  const removed = [];
  const deferred = [];

  for (const r of diff.nuevos) {
    const c = newClient(r.fields, now);
    c.extra = { ...(r.extra || {}) };
    c.origen = 'excel';
    c.excel = snapshot(r);
    if (Number.isFinite(r.lat) && Number.isFinite(r.lng)) {
      c.lat = r.lat; c.lng = r.lng; c.geo = 'exacta';
    }
    out[c.id] = c;
    added.push(c.id);
  }

  for (const ch of diff.cambiados) {
    const prev = out[ch.id];
    if (!prev) continue;
    const c = { ...prev, extra: { ...(prev.extra || {}) }, excel: snapshot(ch.record) };
    const touched = ['excel'];
    // Lo pendiente que este Excel ya no dice se quita
    if (prunePending(c, ch.record)) touched.push('revisar');
    const choice = skip.has(ch.id) ? 'mio' : (decisions.get(ch.id) || 'excel');
    if (choice === 'excel' || choice === 'mio') {
      if (choice === 'excel') {
        Object.assign(c, applyChanges(c, ch.changes, ch.coords ? { lat: ch.record.lat, lng: ch.record.lng } : null, touched));
        updated.push(c.id);
      }
      // Los datos que trae este Excel quedan decididos; lo demás pendiente sigue pendiente
      if (dropPending(c, ch.changes.map((x) => x.field), !!ch.coords)) touched.push('revisar');
    } else if (choice === 'luego') {
      c.revisar = pendingReview(c.revisar, ch, now);
      touched.push('revisar');
      deferred.push(c.id);
    }
    if (!c.origen) c.origen = 'excel';
    touch(c, touched, now);
    out[c.id] = c;
  }

  for (const it of [...diff.iguales, ...diff.enPapelera]) {
    const prev = out[it.id];
    if (!prev) continue;
    const c = { ...prev, excel: snapshot(it.record), origen: prev.origen || 'excel' };
    const touched = ['excel'];
    if (prunePending(c, it.record)) touched.push('revisar');
    // Con sello, para que en el otro aparato no vuelva la foto antigua del Excel
    out[it.id] = touch(c, touched, now);
  }

  for (const m of diff.desaparecidos) {
    if (!remove.has(m.id) || !out[m.id]) continue;
    out[m.id] = touch({ ...out[m.id], borrado: now }, ['borrado'], now);
    removed.push(m.id);
  }
  return { clients: out, added, updated, removed, deferred };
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
      touched.push('extra');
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

// Valor que trae un registro del Excel para un dato (o un dato extra)
function recordValue(r, field) {
  if (field.startsWith('extra:')) return ((r.extra || {})[field.slice(6)]) || '';
  return (r.fields && r.fields[field]) || '';
}

// Quita de lo pendiente lo que el Excel nuevo ya no dice. Devuelve si cambió algo.
function prunePending(c, record) {
  if (!c.revisar) return false;
  const keep = (c.revisar.cambios || []).filter((x) => recordValue(record, x.field) === (x.despues || ''));
  if (keep.length === (c.revisar.cambios || []).length) return false;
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
  for (const x of ch.changes) byField.set(x.field, { field: x.field, label: x.label, despues: x.despues });
  const coords = ch.coords ? { lat: ch.record.lat, lng: ch.record.lng } : (prev && prev.coords) || null;
  return { fecha: now, cambios: [...byField.values()], coords };
}

// Lo que queda por decidir de un cliente: quita lo que ya coincide con lo actual
export function reviewItems(c) {
  if (!c || !c.revisar) return [];
  return (c.revisar.cambios || []).filter((x) => {
    const cur = x.field.startsWith('extra:') ? ((c.extra || {})[x.field.slice(6)] || '') : (c[x.field] || '');
    return cur !== (x.despues || '');
  }).map((x) => ({
    ...x,
    ahora: x.field.startsWith('extra:') ? ((c.extra || {})[x.field.slice(6)] || '') : (c[x.field] || ''),
  }));
}
