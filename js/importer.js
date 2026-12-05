// Compara un Excel nuevo con los clientes guardados y aplica los cambios.
// Funciones puras: reciben y devuelven objetos, no tocan almacenamiento.

import { FIELDS, FIELD_KEYS, ADDRESS_KEYS, norm, normAddress, newClient, haversine } from './model.js';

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
        if (nv !== cur) changes.push({ field: k, label: LABELS[k], antes: cur, despues: nv });
      } else if (nv && nv !== cur) {
        changes.push({ field: k, label: LABELS[k], antes: cur, despues: nv });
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
        if (nv !== cur) changes.push({ field: 'extra:' + k, label: k, antes: cur, despues: nv });
      } else if (nv && nv !== cur) {
        changes.push({ field: 'extra:' + k, label: k, antes: cur, despues: nv });
      }
    }
    let coords = false;
    if (Number.isFinite(r.lat) && Number.isFinite(r.lng)) {
      const prev = snap ? { lat: snap.lat, lng: snap.lng } : null;
      if (!prev || coordsDiffer(prev, r)) coords = coordsDiffer(c, r);
    }
    if (changes.length || coords) {
      result.cambiados.push({ id: c.id, nombre: c.nombre, record: r, changes, coords });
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
 *   skipChanges: Set de ids de "cambiados" que NO se quieren aplicar
 *   removeMissing: Set de ids de "desaparecidos" que se mandan a la papelera
 * @returns {{clients, added: string[], updated: string[], removed: string[]}}
 */
export function applyImport(clients, diff, opts = {}, now = new Date().toISOString()) {
  const skip = opts.skipChanges || new Set();
  const remove = opts.removeMissing || new Set();
  const out = { ...clients };
  const added = [];
  const updated = [];
  const removed = [];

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
    if (!skip.has(ch.id)) {
      let addressChanged = false;
      for (const x of ch.changes) {
        if (x.field.startsWith('extra:')) {
          const k = x.field.slice(6);
          if (x.despues) c.extra[k] = x.despues; else delete c.extra[k];
        } else {
          c[x.field] = x.despues;
          if (ADDRESS_KEYS.includes(x.field)) addressChanged = true;
        }
      }
      if (ch.coords) {
        c.lat = ch.record.lat; c.lng = ch.record.lng; c.geo = 'exacta';
      } else if (addressChanged && c.geo !== 'manual') {
        c.geo = 'pendiente';
      }
      c.modificado = now;
      updated.push(c.id);
    }
    if (!c.origen) c.origen = 'excel';
    out[c.id] = c;
  }

  for (const it of [...diff.iguales, ...diff.enPapelera]) {
    const prev = out[it.id];
    if (!prev) continue;
    out[it.id] = { ...prev, excel: snapshot(it.record), origen: prev.origen || 'excel' };
  }

  for (const m of diff.desaparecidos) {
    if (!remove.has(m.id) || !out[m.id]) continue;
    out[m.id] = { ...out[m.id], borrado: now, modificado: now };
    removed.push(m.id);
  }
  return { clients: out, added, updated, removed };
}
