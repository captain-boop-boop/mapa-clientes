// «Por revisar»: lo que una subida del Excel deja pendiente de decidir en cada cliente,
// c.revisar = { fecha, cambios: [...], coords }. Funciones puras, sin DOM. Cada cambio es:
//   sin aplicar («Decidir más tarde» de antes): { field, label, despues, notas? }
//   choque ya aplicado con lo del Excel: { field, label, despues, antes, aplicado: true, cambiado, notas? }
//   (antes: lo que había en la app; notas: notas del móvil que se borran si elige lo nuevo)
import { LOC_KEYS } from './model.js';

// El valor de un dato en la app. key: 'telefono'… o 'extra:<id>'
export function appValue(c, key) {
  if (key.startsWith('extra:')) return (c.extra || {})[key.slice(6)] || '';
  return c[key] || '';
}

// Quita de lo pendiente lo que el Excel nuevo ya no dice (valores: dato -> lo que dice).
// Lo ya aplicado de un choque no se quita así: solo al decidirlo. Devuelve si cambió algo.
export function prunePending(c, valores) {
  if (!c.revisar) return false;
  const all = c.revisar.cambios || [];
  const keep = all.filter((x) => x.aplicado || !(x.field in valores) || valores[x.field] === (x.despues || ''));
  if (keep.length === all.length) return false;
  setPending(c, keep, c.revisar.coords);
  return true;
}

// Quita de lo pendiente unos datos ya decididos. Devuelve si cambió algo.
export function dropPending(c, fields, coordsDecided) {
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
export function pendingReview(prev, ch, now) {
  const byField = new Map(((prev && prev.cambios) || []).map((x) => [x.field, x]));
  for (const x of ch.changes) {
    byField.set(x.field, { field: x.field, label: x.label, despues: x.despues, ...(x.notas && x.notas.length ? { notas: x.notas } : {}) });
  }
  const coords = ch.coords ? { lat: ch.record.lat, lng: ch.record.lng } : (prev && prev.coords) || null;
  return { fecha: now, cambios: [...byField.values()], coords };
}

// Choques ya aplicados con lo del Excel: queda lo que había en la app (antes) por si elige lo antiguo
export function appliedReview(prev, changes, now) {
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
 * fields: solo esos datos (por defecto todos, también la posición; 'coords' es la posición).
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
  const coordsPicked = !fields || fields.includes('coords');
  const coords = coordsPicked && choice === 'excel' ? pendingCoords : null;
  const rest = all.filter((x) => !pick(x));
  const keepCoords = coordsPicked ? null : pendingCoords;
  const revisar = rest.length || keepCoords ? { ...c.revisar, cambios: rest, coords: keepCoords } : null;
  return { changes, coords, borrarNotas, revisar };
}

/**
 * Deshacer una decisión (lo usa store.undoReview): solo los datos de esa decisión. Lo decidido
 * después en otros datos del mismo cliente se queda como está.
 * @param c el cliente ahora
 * @param undo lo que devolvió store.resolveReview: { before (el cliente antes de decidir),
 *   fields (los datos decididos; null: todos los que había pendientes), touched }
 * @returns {{ patch, revisar, touched }} patch: claves del cliente que vuelven (undefined: se
 *   quita); revisar: lo pendiente después de deshacer (o null); touched: para model.touch
 */
export function undoDecision(c, undo) {
  const before = undo.before || {};
  const prev = before.revisar || null;
  const prevItems = (prev && prev.cambios) || [];
  const fields = undo.fields || [...prevItems.map((x) => x.field), ...(prev && prev.coords ? ['coords'] : [])];
  const changed = new Set(undo.touched || []);
  const patch = {};
  const touched = ['revisar'];
  let extra = null;
  // Solo vuelve lo que cambió esa decisión (si no, se pisaría lo escrito después)
  for (const f of fields) {
    if (f === 'coords' || !changed.has(f)) continue;
    if (f.startsWith('extra:')) {
      const k = f.slice(6);
      extra = extra || { ...(c.extra || {}) };
      const v = (before.extra || {})[k];
      if (v === undefined) delete extra[k]; else extra[k] = v;
      touched.push(f);
    } else {
      patch[f] = before[f];
      touched.push(f);
    }
  }
  if (extra) patch.extra = extra;
  // La posición (la del Excel, o la dirección que volvió a buscarse en el mapa)
  if (changed.has('loc')) {
    for (const k of LOC_KEYS) patch[k] = before[k];
    touched.push('loc');
  }
  // Lo pendiente: vuelven las preguntas de esos datos; las demás, como estén ahora
  const cur = c.revisar || null;
  const keep = ((cur && cur.cambios) || []).filter((x) => !fields.includes(x.field));
  const back = prevItems.filter((x) => fields.includes(x.field));
  const coords = fields.includes('coords') ? (prev && prev.coords) || null : (cur && cur.coords) || null;
  const revisar = keep.length || back.length || coords ? { ...(prev || {}), ...(cur || {}), cambios: [...keep, ...back], coords } : null;
  return { patch, revisar, touched };
}
