// Historial de cambios: cada vez que un aparato sube los datos a GitHub queda
// una versión guardada. Aquí se compara una versión con la anterior (qué
// cambió) y se prepara la vuelta atrás. Sin DOM: se prueba en Node.
import { MERGE_GROUPS, groupKeys, touch, stampAfter, extraChanges } from './model.js';

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const vals = (c, g) => JSON.stringify(groupKeys(g).map((k) => (c[k] === undefined ? null : c[k])));

const LABELS = {
  nombre: 'nombre', contacto: 'contacto', telefono: 'teléfono', telefono2: 'otro teléfono', email: 'correo',
  direccion: 'dirección', cp: 'código postal', poblacion: 'población', observaciones: 'observaciones',
  codigo: 'código', loc: 'sitio en el mapa', cara: 'cara', extra: 'otros datos',
};

function listChanges(a = [], b = []) {
  const before = new Map(a.map((x) => [x.id, x]));
  let nuevas = 0;
  let borradas = 0;
  for (const x of b) {
    const p = before.get(x.id);
    if (!p) { if (!x.borrada) nuevas++; continue; }
    if (!p.borrada && x.borrada) borradas++;
    if (p.borrada && !x.borrada) nuevas++;
  }
  return { nuevas, borradas };
}

const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);

// Qué cambió de una versión a la siguiente: [{ id, nombre, partes: [texto] }]
export function diffVersions(prev, next) {
  const out = [];
  const a = (prev && prev.clients) || {};
  const b = (next && next.clients) || {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const p = a[id];
    const n = b[id];
    const nombre = (n && n.nombre) || (p && p.nombre) || 'Sin nombre';
    const partes = [];
    if (!p && n) partes.push(n.borrado ? 'nuevo, ya en la papelera' : 'cliente nuevo');
    else if (p && !n) partes.push('borrado del todo');
    else {
      if (!p.borrado && n.borrado) partes.push('a la papelera');
      else if (p.borrado && !n.borrado) partes.push('recuperado de la papelera');
      const campos = Object.keys(LABELS).filter((g) => vals(p, g) !== vals(n, g));
      if (campos.length) partes.push('cambió ' + campos.map((g) => LABELS[g]).join(', '));
      if (vals(p, 'revisar') !== vals(n, 'revisar')) partes.push(n.revisar ? 'cambios del Excel por revisar' : 'revisado');
      const notas = listChanges(p.notas, n.notas);
      if (notas.nuevas) partes.push(plural(notas.nuevas, 'nota nueva', 'notas nuevas'));
      if (notas.borradas) partes.push(plural(notas.borradas, 'nota borrada', 'notas borradas'));
      const vis = listChanges(p.visitas, n.visitas);
      if (vis.nuevas) partes.push(plural(vis.nuevas, 'visita apuntada', 'visitas apuntadas'));
      if (vis.borradas) partes.push(plural(vis.borradas, 'visita quitada', 'visitas quitadas'));
      if (!partes.length && vals(p, 'excel') !== vals(n, 'excel')) partes.push('datos del Excel al día');
    }
    if (partes.length) out.push({ id, nombre, partes });
  }
  return out.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es', { sensitivity: 'base' }));
}

// Última vez que se borró o se recuperó una nota o visita (ver merge.js)
const lastFlip = (x) => ((x.borrada || '') > (x.restaurada || '') ? x.borrada : (x.restaurada || ''));

// Notas o visitas como estaban: lo añadido después se borra; lo borrado después se recupera.
// La fecha del borrado o la recuperación va después de la última que tenía (stampAfter), para
// que gane al unir aunque esa viniera de un aparato con la hora adelantada.
function restoreList(cur = [], was = [], now) {
  const before = new Map(was.map((x) => [x.id, x]));
  const out = cur.map((x) => {
    const w = before.get(x.id);
    const t = stampAfter(lastFlip(x), now);
    if (!w) return x.borrada ? x : { ...x, borrada: t };
    if (w.borrada && !x.borrada) return { ...x, borrada: t };
    if (!w.borrada && x.borrada) { const { borrada, ...rest } = x; return { ...rest, restaurada: t }; }
    return x;
  });
  const have = new Set(cur.map((x) => x.id));
  for (const w of was) if (!have.has(w.id)) out.push(clone(w));
  return out;
}

// `subido` (lo último que trajo una subida del Excel; se une dato a dato por su fecha) como
// estaba: cada dato distinto vuelve con fecha de ahora (o justo después de la que tenía, si esa
// viene de un aparato con la hora adelantada) para que la vuelta atrás gane al unir con el otro
// aparato; lo que entonces no había queda vacío (v: null), no se quita, para que no vuelva desde
// el otro aparato. null si no cambia nada.
function restoredSubido(cur, was, now) {
  const a = cur || {};
  const b = was || {};
  const out = { ...a };
  let changed = false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[k] && b[k] && a[k].v === b[k].v) continue;
    if (!a[k] && !b[k]) continue;
    out[k] = { v: b[k] ? b[k].v : null, t: stampAfter(a[k] && a[k].t, now) };
    changed = true;
  }
  return changed ? out : null;
}

// Clientes tal y como estaban en `old`, pero marcados como cambiados ahora para que
// la vuelta atrás llegue a todos los aparatos. Lo creado después va a la papelera
// (no se pierde) y lo vaciado después vuelve.
export function restoreClients(current, old, now = new Date().toISOString()) {
  const out = {};
  for (const id of new Set([...Object.keys(current || {}), ...Object.keys(old || {})])) {
    const cur = current[id];
    const was = old[id];
    if (cur && was) {
      const c = clone(cur);
      const changed = [];
      for (const g of MERGE_GROUPS) {
        if (vals(cur, g) === vals(was, g)) continue;
        for (const k of groupKeys(g)) {
          if (was[k] === undefined) delete c[k];
          else c[k] = clone(was[k]);
        }
        changed.push(g);
        // Cada columna propia lleva también su fecha: si no, al unir con el otro aparato solo
        // contaría esa y la vuelta atrás podría perder en alguna columna
        if (g === 'extra') changed.push(...extraChanges(cur.extra, was.extra));
      }
      const sub = restoredSubido(cur.subido, was.subido, now);
      if (sub) { c.subido = sub; changed.push('subido'); }
      if (changed.length) touch(c, changed, now);
      c.notas = restoreList(cur.notas, was.notas, now);
      c.visitas = restoreList(cur.visitas, was.visitas, now);
      out[id] = c;
    } else if (cur) {
      if (cur.borrado) out[id] = clone(cur);
      else { const c = clone(cur); c.borrado = now; touch(c, ['borrado'], now); out[id] = c; }
    } else {
      const c = clone(was);
      touch(c, MERGE_GROUPS, now);
      out[id] = c;
    }
  }
  return out;
}

// La hoja (columnas) de la versión a la que se vuelve, con fecha de ahora (o justo después de la
// de la hoja actual, si esa viene de un aparato con la hora adelantada) para que gane al unir.
// Si la versión no trae hoja, se queda la actual.
export function restoredSheet(was, cur, now = new Date().toISOString()) {
  return was ? { ...was, mod: stampAfter(cur && cur.mod, now) } : cur || null;
}

// «(móvil)» / «(ordenador)» del mensaje con que se guardó la versión
export function deviceOf(message) {
  const m = /\(([^)]+)\)\s*$/.exec(message || '');
  return m ? m[1] : '';
}
// Cómo se cuenta en pantalla: «desde el móvil», «desde el ordenador» o lo que diga el mensaje
export function deviceText(message) {
  const d = deviceOf(message);
  if (!d) return '';
  return /^(móvil|ordenador|aparato)$/.test(d) ? `desde el ${d}` : d;
}
