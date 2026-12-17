// Une una copia de seguridad (o lo que llega de otro aparato) con los datos
// actuales sin perder nada. Regla: de cada dato de un cliente gana el cambio
// más reciente; las notas y visitas se suman (y un borrado se respeta).
import { MERGE_GROUPS, groupKeys } from './model.js';

// Última vez que se borró o se recuperó una nota o visita
const lastFlip = (x) => ((x.borrada || '') > (x.restaurada || '') ? x.borrada : (x.restaurada || ''));

function unionById(a = [], b = []) {
  const m = new Map();
  for (const x of a) m.set(x.id, { ...x });
  for (const x of b) {
    const prev = m.get(x.id);
    // Gana lo último que se hizo: borrarla o recuperarla (a la vez exacta, gana borrarla)
    if (!prev) { m.set(x.id, { ...x }); continue; }
    const fx = lastFlip(x);
    const fp = lastFlip(prev);
    if (fx > fp || (fx === fp && x.borrada && !prev.borrada)) m.set(x.id, { ...x });
  }
  // Orden fijo (fecha y, si coincide, id) para que los dos aparatos lleguen a lo mismo
  return [...m.values()].sort((p, q) => (p.fecha < q.fecha ? -1 : p.fecha > q.fecha ? 1 : p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
}

function sameList(a = [], b = []) {
  if (a.length !== b.length) return false;
  const key = (x) => x.id + '|' + lastFlip(x) + (x.borrada ? '!' : '');
  const s = new Set(a.map(key));
  return b.every((x) => s.has(key(x)));
}

// Momento en que se cambió un dato en una versión del cliente.
// Sin `mod` (datos antiguos) cuenta la fecha de modificación del cliente.
function stamp(c, g) {
  if (c.mod) return c.mod[g] || c.creado || '';
  return c.modificado || '';
}

const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);

// `subido` (lo último que trajo una subida del Excel, ver importer.js): se une dato a dato y de
// cada dato gana lo que trajo la subida más reciente (t). Así dos ordenadores que suben no se pisan.
function mergeSubido(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) {
    const p = out[k];
    const tv = (v && v.t) || '';
    const tp = (p && p.t) || '';
    if (!p || tv > tp || (tv === tp && JSON.stringify(v) > JSON.stringify(p))) out[k] = v;
  }
  return out;
}

// Une dos versiones del mismo cliente dato a dato
export function mergeOne(loc, inc) {
  const base = (inc.modificado || '') > (loc.modificado || '') ? inc : loc;
  const merged = { ...base };
  const mod = {};
  const vals = (c, g) => JSON.stringify(groupKeys(g).map((k) => (c[k] === undefined ? null : c[k])));
  for (const g of MERGE_GROUPS) {
    const tl = stamp(loc, g);
    const ti = stamp(inc, g);
    // Empate con datos distintos: se decide por el contenido, igual en los dos aparatos
    const win = ti > tl ? inc : ti < tl ? loc : (vals(inc, g) > vals(loc, g) ? inc : loc);
    for (const k of groupKeys(g)) {
      if (win[k] === undefined) delete merged[k];
      else merged[k] = win[k];
    }
    const t = ti > tl ? ti : tl;
    if ((loc.mod && loc.mod[g]) || (inc.mod && inc.mod[g])) mod[g] = t;
  }
  // Columnas propias: cada una por su lado, con su fecha (o la de todo `extra` si no la tiene)
  const keys = new Set([...Object.keys(loc.extra || {}), ...Object.keys(inc.extra || {})]);
  const xl = (c, k) => (c.mod && c.mod['extra:' + k]) || '';
  // Sin fecha propia: la de antes de que hubiera fechas por columna
  const xs = (c, k) => xl(c, k) || (c.mod && c.mod.extraBase) || stamp(c, 'extra');
  if (loc.mod?.extraBase || inc.mod?.extraBase) {
    const extra = {};
    for (const k of keys) {
      const tl = xs(loc, k);
      const ti = xs(inc, k);
      const vl = (loc.extra || {})[k];
      const vi = (inc.extra || {})[k];
      const v = ti > tl ? vi : ti < tl ? vl : (String(vi ?? '') > String(vl ?? '') ? vi : vl);
      if (v !== undefined && v !== '') extra[k] = v;
      const t = ti > tl ? ti : tl;
      if (xl(loc, k) || xl(inc, k)) mod['extra:' + k] = t;
    }
    merged.extra = extra;
    mod.extraBase = [loc.mod?.extraBase, inc.mod?.extraBase].filter(Boolean).sort().pop();
  }
  if (loc.mod || inc.mod) merged.mod = mod;
  else delete merged.mod;
  if (loc.subido || inc.subido) merged.subido = mergeSubido(loc.subido, inc.subido);
  else delete merged.subido;
  merged.notas = unionById(loc.notas, inc.notas);
  merged.visitas = unionById(loc.visitas, inc.visitas);
  merged.modificado = (inc.modificado || '') > (loc.modificado || '') ? inc.modificado : loc.modificado;
  return merged;
}

function differs(a, b) {
  for (const g of MERGE_GROUPS) for (const k of groupKeys(g)) if (!same(a[k], b[k])) return true;
  if (!same(a.subido, b.subido)) return true;
  return !sameList(a.notas, b.notas) || !sameList(a.visitas, b.visitas);
}

export function mergeClients(local, incoming) {
  const out = { ...local };
  const stats = { nuevos: 0, actualizados: 0, notas: 0, visitas: 0 };
  for (const inc of Object.values(incoming || {})) {
    if (!inc || !inc.id) continue;
    const loc = out[inc.id];
    if (!loc) {
      out[inc.id] = { ...inc };
      stats.nuevos++;
      continue;
    }
    const merged = mergeOne(loc, inc);
    stats.notas += Math.max(0, merged.notas.length - (loc.notas || []).length);
    stats.visitas += Math.max(0, merged.visitas.length - (loc.visitas || []).length);
    if (differs(loc, merged)) {
      stats.actualizados++;
      out[inc.id] = merged;
    } else if (!same(loc.mod, merged.mod) || loc.modificado !== merged.modificado) {
      out[inc.id] = merged;
    }
  }
  return { clients: out, stats };
}

export function validateBackup(data) {
  if (!data || typeof data !== 'object') return 'El archivo no es una copia de Mis Clientes.';
  if (data.app !== 'mis-clientes') return 'El archivo no es una copia de Mis Clientes.';
  if (!data.clients || typeof data.clients !== 'object') return 'La copia no tiene clientes.';
  return null;
}
