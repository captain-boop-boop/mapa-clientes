// Datos de la app guardados en el propio dispositivo (IndexedDB).
import { uid, newClient, FIELD_KEYS, ADDRESS_KEYS, touch, after, lastChange, extraChanges, keepCell, stampAfter } from './model.js';
import { sheetFromMeta, cellValue, cellPatch, addColumn, renameColumn, removeColumn, mergeSheet, notesTitleMigrated } from './sheet.js';
import { joinNotes, splitNotes } from './notesColumn.js';
import { defaultSheet, NOTES_APP } from './excel.js';
import { makeAviso, mergeAvisos } from './avisos.js';
import { mergeClients } from './merge.js';
import { applyChanges } from './importer.js';
import { reviewItems, decideReview, undoDecision } from './review.js';
import { notesAfter } from './importNotes.js';

const DB_NAME = 'mis-clientes';
const STORE = 'kv';
const KEY = 'state';

function defaults() {
  return {
    version: 1,
    clients: {},
    purgados: {}, // id -> fecha: clientes vaciados de la papelera (para que no vuelvan al sincronizar)
    avisos: [], // informes de errores para Samuel (sin pantalla); viajan cifrados. Ver avisos.js
    hoja: null, // definición de la tabla (columnas); viaja con los clientes. Ver sheet.js
    settings: {
      font: 'normal',
      tema: 'oscuro', // 'oscuro' | 'claro' (solo en este aparato; ver js/tema.js)
      saludo: 'Fernandito', // cómo le saluda la app al abrirla
      mapStyle: 'claro',
      casa: null, // {lat, lng, label}
      routeStart: 'ubicacion', // 'ubicacion' | 'casa'
      routeEnd: 'ultimo', // 'ultimo' | 'casa' | 'salida'
      ocultarVisitados: false, // el ojo del mapa: esconde los pines verdes (solo en este aparato)
    },
    route: { stops: [], started: false, current: 0, visited: [], skipped: [], fecha: null, usada: null },
    meta: { created: new Date().toISOString(), lastBackup: null, lastImport: null, importMapping: null, importSheet: null },
  };
}

export const state = defaults();
const listeners = new Set();

export function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit(reason = 'change') { for (const fn of listeners) { try { fn(reason); } catch (e) { console.error(e); } } }

// ---------- IndexedDB ----------

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

export async function kvGet(key) { return idbGet(key); }
export async function kvSet(key, value) { return idbSet(key, value); }

async function idbGet(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function idbSet(key, value) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    // Sin espacio u otro fallo al confirmar: la transacción se aborta (no siempre llega onerror)
    tx.onabort = () => reject(tx.error || new Error('Guardado cancelado'));
  });
}

// Si no se pudieron leer los datos, no se guarda nada encima (se perderían)
let loadFailed = false;
export const saveProblem = { failed: false, error: null, readFailed: false };

export async function load() {
  try {
    const saved = await idbGet(KEY);
    if (saved && typeof saved === 'object') {
      const d = defaults();
      state.version = saved.version || 1;
      state.clients = saved.clients || {};
      state.purgados = saved.purgados || {};
      state.settings = { ...d.settings, ...(saved.settings || {}) };
      state.route = { ...d.route, ...(saved.route || {}) };
      state.meta = { ...d.meta, ...(saved.meta || {}) };
      state.hoja = saved.hoja || null;
      state.avisos = saved.avisos || [];
      // Instalaciones que importaron antes de que existiera la hoja: se monta con la última carga
      if (!state.hoja) state.hoja = sheetFromMeta(state.meta, new Date().toISOString());
    }
  } catch (e) {
    console.error('No se pudieron leer los datos', e);
    loadFailed = true;
    saveProblem.readFailed = true;
  }
  // Limpia de la ruta clientes que ya no existan
  state.route.stops = state.route.stops.filter((id) => state.clients[id] && !state.clients[id].borrado);
}

let saveTimer = null;
let saving = Promise.resolve();
export function save(reason = 'change') {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
  emit(reason);
}
export function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (loadFailed) return saving;
  const snapshot = JSON.parse(JSON.stringify(state));
  // Cada guardado espera al anterior, pero un fallo no bloquea los siguientes
  saving = saving.catch(() => {}).then(() => idbSet(KEY, snapshot)).then(() => {
    if (saveProblem.failed) { saveProblem.failed = false; saveProblem.error = null; emit('save-ok'); }
    notifyOthers();
  }, (e) => {
    console.error('No se pudo guardar', e);
    saveProblem.failed = true;
    saveProblem.error = e;
    emit('save-error');
    // Se reintenta un poco más tarde por si se ha liberado espacio
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => flush(), 15000);
  });
  return saving;
}
let retryTimer = null;

// ---------- Varias ventanas a la vez ----------
// Si la app está abierta dos veces (la app instalada y una pestaña de Chrome),
// cada una avisa a la otra al guardar y la otra une los datos en vez de pisarlos.
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mis-clientes') : null;
const instanceId = Math.random().toString(36).slice(2);
function notifyOthers() {
  try { if (channel) channel.postMessage({ type: 'saved', from: instanceId }); } catch (e) { /* nada */ }
}
let otherMerge = null;
export function onOtherWindowSaved(fn) { otherMerge = fn; }
if (channel) {
  channel.onmessage = async (ev) => {
    if (!ev.data || ev.data.type !== 'saved' || ev.data.from === instanceId || loadFailed) return;
    try {
      const saved = await idbGet(KEY);
      if (saved && otherMerge) otherMerge(saved);
    } catch (e) { console.error(e); }
  };
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) flush(); });
  window.addEventListener('pagehide', () => { if (saveTimer) flush(); });
}

// Pide al navegador que no borre los datos aunque falte espacio.
export async function askPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch (e) { /* no pasa nada */ }
  return false;
}

// ---------- Clientes ----------

const now = () => new Date().toISOString();

export function activeClients() {
  return Object.values(state.clients).filter((c) => !c.borrado);
}
export function deletedClients() {
  return Object.values(state.clients).filter((c) => c.borrado);
}
export function getClient(id) { return state.clients[id] || null; }

export function addClient(fields, loc = null) {
  const c = newClient(fields);
  c.origen = 'manual';
  if (loc && Number.isFinite(loc.lat)) { c.lat = loc.lat; c.lng = loc.lng; c.geo = loc.geo || 'manual'; }
  state.clients[c.id] = c;
  save('clients');
  return c;
}

export function updateClient(id, patch) {
  const c = patchClient(id, patch);
  if (c) save('clients');
  return c;
}

// Cambia un cliente con la fecha de cada dato, sin guardar todavía (para cambiar muchos de una vez)
function patchClient(id, patch) {
  const c = state.clients[id];
  if (!c) return null;
  const addrChanged = ADDRESS_KEYS.some((k) => k in patch && (patch[k] || '') !== (c[k] || ''));
  const changed = Object.keys(patch).filter((k) => JSON.stringify(patch[k]) !== JSON.stringify(c[k]));
  if ('extra' in patch) changed.push(...extraChanges(c.extra, patch.extra));
  Object.assign(c, patch);
  if (addrChanged && !('lat' in patch) && c.geo !== 'manual') { c.geo = 'pendiente'; changed.push('geo'); }
  touch(c, changed);
  return c;
}

export function setLocation(id, lat, lng, geo = 'manual') {
  return updateClient(id, { lat, lng, geo });
}

export function deleteClient(id) {
  const c = state.clients[id];
  if (!c) return;
  c.borrado = now();
  touch(c, ['borrado'], c.borrado);
  removeFromRoute(id, false);
  save('clients');
}

export function restoreClient(id) {
  const c = state.clients[id];
  if (!c) return;
  delete c.borrado;
  touch(c, ['borrado']);
  save('clients');
}

export function purgeClient(id) {
  const c = state.clients[id];
  // La fecha de vaciado siempre posterior a su último cambio (aunque viniera de un reloj adelantado)
  const t = now();
  const last = c ? after(lastChange(c)) : '';
  delete state.clients[id];
  state.purgados = { ...(state.purgados || {}), [id]: last > t ? last : t };
  save('clients');
}

export function addNote(id, texto) {
  const c = state.clients[id];
  if (!c || !texto) return null;
  const n = { id: uid(), fecha: now(), texto };
  c.notas = [...(c.notas || []), n];
  c.modificado = n.fecha;
  save('clients');
  return n;
}

export function deleteNote(id, noteId) {
  const c = state.clients[id];
  if (!c) return;
  c.notas = (c.notas || []).map((n) => (n.id === noteId ? { ...n, borrada: now() } : n));
  c.modificado = now();
  save('clients');
}

export function undeleteNote(id, noteId) {
  const c = state.clients[id];
  if (!c) return;
  c.notas = (c.notas || []).map((n) => {
    if (n.id !== noteId) return n;
    const { borrada, ...rest } = n;
    return { ...rest, restaurada: now() };
  });
  c.modificado = now();
  save('clients');
}

export function addVisit(id, texto = '', fecha = null) {
  const c = state.clients[id];
  if (!c) return null;
  const v = { id: uid(), fecha: fecha || now() };
  if (texto) v.texto = texto;
  c.visitas = [...(c.visitas || []), v];
  c.modificado = now();
  save('clients');
  return v;
}

export function deleteVisit(id, visitId) {
  const c = state.clients[id];
  if (!c) return;
  c.visitas = (c.visitas || []).map((v) => (v.id === visitId ? { ...v, borrada: now() } : v));
  c.modificado = now();
  save('clients');
}

export function replaceClients(clients, hoja = null) {
  state.clients = clients;
  // Al volver a una versión también vuelven sus columnas (con fecha de ahora para que llegue a todos)
  if (hoja) state.hoja = { ...hoja, mod: after(state.hoja && state.hoja.mod > now() ? state.hoja.mod : now()) };
  // Un cliente que vuelve (por ejemplo, desde una copia) deja de estar vaciado,
  // y se marca como cambiado ahora para que tampoco lo borre el otro aparato
  for (const id of Object.keys(clients)) {
    if (state.purgados && state.purgados[id]) {
      delete state.purgados[id];
      clients[id] = touch({ ...clients[id] }, ['borrado']);
    }
  }
  state.route.stops = state.route.stops.filter((id) => clients[id] && !clients[id].borrado);
  save('clients');
}

// ---------- Tabla del ordenador ----------

// Un cliente nuevo desde la tabla (fila nueva). Sin dirección todavía: no se busca en el mapa
// hasta que se escriba (como un cliente nuevo sin dirección en «Nuevo»).
export function addEmptyClient() {
  const c = newClient({ nombre: 'Cliente nuevo' });
  c.origen = 'manual';
  c.geo = 'fallo';
  state.clients[c.id] = c;
  save('clients');
  return c.id;
}

// Escribe en una celda de la tabla lo que se ha tecleado, tal cual (solo espacios cuenta como
// vacía). El nombre es obligatorio: vacío no se guarda. En la columna de notas, las notas del
// móvil que siguen igual al final se quedan como notas; lo demás es su texto.
export function setCell(clientId, col, value) {
  const c = state.clients[clientId];
  if (!c || !col || col.key === NOTES_APP) return { ok: false };
  const v = keepCell(value);
  if (col.key === 'nombre' && !v) return { ok: false, motivo: 'nombre' };
  if (col.key === 'observaciones') {
    if (v === joinNotes(c.observaciones, c.notas)) return { ok: true };
    const prev = c.observaciones || '';
    const { base, borrar } = splitNotes(v, c.notas, prev);
    if (base !== prev) updateClient(clientId, { observaciones: base });
    for (const id of borrar) deleteNote(clientId, id);
    return { ok: true };
  }
  if (v !== String(cellValue(c, col) ?? '')) updateClient(clientId, cellPatch(c, col, v));
  return { ok: true };
}

// La hoja guardada o, si nunca se cargó un Excel, la de siempre (para poder cambiar columnas)
function sheetToEdit() {
  return state.hoja || defaultSheet(activeClients());
}
const sheetStamp = () => stampAfter(state.hoja && state.hoja.mod, now());

export function addSheetColumn(title, afterId = null) {
  const { hoja, col } = addColumn(sheetToEdit(), title, afterId, sheetStamp());
  setSheet(hoja);
  return col;
}

export function renameSheetColumn(id, title) {
  setSheet(renameColumn(sheetToEdit(), id, title, sheetStamp()));
}

// Quita la columna. Si es una columna propia, borra también lo escrito en ella en cada cliente
// (con su fecha, para que se borre en el otro aparato). Si es de un dato (teléfono, población…),
// el dato se queda en la ficha.
export function removeSheetColumn(id) {
  const hoja = sheetToEdit();
  const col = hoja.cols.find((c) => c.id === id);
  if (!col) return;
  if (col.key.startsWith('extra:')) {
    const name = col.key.slice('extra:'.length);
    for (const c of Object.values(state.clients)) {
      if (!c.extra || !(name in c.extra)) continue;
      const { [name]: _gone, ...rest } = c.extra;
      patchClient(c.id, { extra: rest });
    }
  }
  setSheet(removeColumn(hoja, id, sheetStamp()));
}

// ---------- Por revisar (cambios del Excel aplazados) ----------

export function needsReview(c) {
  return !!(c && !c.borrado && c.revisar && (reviewItems(c).length || c.revisar.coords));
}
// ¿Se ha apuntado alguna visita? Si no, la app no habla de visitas
export function anyVisits() {
  return Object.values(state.clients).some((c) => !c.borrado && (c.visitas || []).some((v) => !v.borrada));
}

export function reviewClients() {
  return Object.values(state.clients).filter(needsReview);
}

// choice: 'excel' (usar lo del Excel, «Con el nuevo») | 'mio' (quedarme con lo de la app,
// «Con el antiguo»; en un choque ya aplicado vuelve lo que había). fields: solo esos datos
// (por defecto todos). Ver decideReview. Devuelve una copia de antes para poder deshacer.
export function resolveReview(id, choice, fields = null) {
  const c = state.clients[id];
  if (!c || !c.revisar) return null;
  const before = JSON.parse(JSON.stringify(c));
  const touched = ['revisar'];
  const d = decideReview(c, choice, fields);
  Object.assign(c, applyChanges(c, d.changes, d.coords, touched));
  if (d.borrarNotas.length) c.notas = notesAfter(c.notas, d.borrarNotas, '', now());
  if (d.revisar) c.revisar = d.revisar; else delete c.revisar;
  touch(c, touched);
  save('clients');
  return { before, fields, touched: [...new Set(touched)], notas: d.borrarNotas };
}

// Deshace solo esa decisión: sus datos y su pregunta (ver undoDecision). Lo decidido después en
// otros datos del mismo cliente no se toca.
export function undoReview(undo) {
  const c = undo && state.clients[undo.before.id];
  if (!c) return;
  const r = undoDecision(c, undo);
  for (const [k, v] of Object.entries(r.patch)) {
    if (v === undefined) delete c[k]; else c[k] = v;
  }
  if (r.revisar) c.revisar = r.revisar; else delete c.revisar;
  // Las notas del móvil que se borraron al decidir vuelven
  const back = new Set(undo.notas || []);
  if (back.size) {
    c.notas = (c.notas || []).map((n) => {
      if (!back.has(n.id) || !n.borrada) return n;
      const { borrada, ...rest } = n;
      return { ...rest, restaurada: now() };
    });
  }
  touch(c, r.touched);
  save('clients');
}

// ---------- Ruta ----------

export function inRoute(id) { return state.route.stops.includes(id); }

export function addToRoute(id) {
  if (!inRoute(id)) {
    state.route.stops = [...state.route.stops, id];
    state.route.fecha = now();
    save('route');
  }
}
export function removeFromRoute(id, doSave = true) {
  if (!inRoute(id)) return;
  const idx = state.route.stops.indexOf(id);
  state.route.stops = state.route.stops.filter((x) => x !== id);
  if (state.route.started && idx < state.route.current) state.route.current = Math.max(0, state.route.current - 1);
  if (doSave) save('route');
}
export function moveInRoute(id, delta) {
  const s = state.route.stops.slice();
  const i = s.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= s.length) return;
  [s[i], s[j]] = [s[j], s[i]];
  state.route.stops = s;
  save('route');
}
export function setRouteOrder(ids) {
  state.route.stops = ids.slice();
  save('route');
}
export function clearRoute() {
  state.route = { stops: [], started: false, current: 0, visited: [], skipped: [], fecha: null, usada: null };
  save('route');
}
export function startRoute() {
  state.route.started = true;
  state.route.usada = now();
  state.route.current = firstPending();
  save('route');
}
export function stopRoute() {
  state.route.started = false;
  save('route');
}
function firstPending() {
  const r = state.route;
  const i = r.stops.findIndex((id) => !r.visited.includes(id) && !r.skipped.includes(id));
  return i < 0 ? r.stops.length : i;
}
// La ruta se ha usado hoy (impresa o abierta en Google Maps): mañana se preguntará a cuáles fue
export function markRouteUsed() {
  state.route.usada = now();
  save('route');
}

// Respuesta a «¿a quién visitaste?» de una ruta de otro día
export function resolvePastRoute(visitedIds, visitFecha, { keepRest }) {
  for (const id of visitedIds) addVisit(id, '', visitFecha);
  const done = new Set([...(state.route.visited || []), ...visitedIds]);
  const rest = state.route.stops.filter((id) => !done.has(id) && state.clients[id] && !state.clients[id].borrado);
  state.route = { stops: keepRest ? rest : [], started: false, current: 0, visited: [], skipped: [], fecha: keepRest && rest.length ? now() : null, usada: null };
  save('route');
  return rest;
}
// «Todavía no he hecho esa ruta»: se queda como está y se vuelve a preguntar mañana
export function postponePastRoute() {
  state.route.usada = now();
  state.route.started = false;
  save('route');
}

export function markRouteStop(id, how) {
  const r = state.route;
  if (how === 'visited' && !r.visited.includes(id)) r.visited = [...r.visited, id];
  if (how === 'skipped' && !r.skipped.includes(id)) r.skipped = [...r.skipped, id];
  r.current = firstPending();
  save('route');
}

// ---------- Ajustes ----------

export function setSetting(key, value) {
  state.settings[key] = value;
  save('settings');
}
// Guarda un informe técnico para Samuel; su padre no lo ve. `aparato`: 'ordenador' o 'móvil'
export function addAviso(info, aparato = 'aparato') {
  const aviso = makeAviso(info, now(), aparato);
  state.avisos = mergeAvisos(state.avisos, [aviso]);
  save('avisos');
  return aviso;
}
export function setSheet(hoja) {
  state.hoja = hoja;
  save('hoja');
}
// Una sola vez en cada aparato, al arrancar: la columna de notas que aún se llama como la frase
// de su Excel pasa a «Observaciones» (ver notesTitleMigrated). Se guarda como cualquier cambio de
// la hoja, así que llega al otro aparato. Devuelve si cambió algo.
const NOTES_MIGRATION = 'migracion-observaciones';
export async function migrateNotesTitleOnce() {
  if (loadFailed || (await kvGet(NOTES_MIGRATION))) return false;
  const hoja = notesTitleMigrated(state.hoja, now());
  const changed = hoja !== state.hoja;
  if (changed) setSheet(hoja);
  await kvSet(NOTES_MIGRATION, now());
  return changed;
}
export function setMeta(key, value) {
  state.meta[key] = value;
  save('meta');
}

// ---------- Copias ----------

export function backupData() {
  return {
    app: 'mis-clientes',
    version: 1,
    exportado: now(),
    clients: state.clients,
    ...(state.hoja ? { hoja: state.hoja } : {}), // las columnas de la tabla (títulos y orden)
    settings: { casa: state.settings.casa },
  };
}

// Une una copia (ya validada con validateBackup) con lo que hay aquí, sin borrar nada: los
// clientes dato a dato y la hoja, la más nueva. Las copias de antes no traen hoja: se queda la
// de aquí. Devuelve las cuentas de mergeClients ({ nuevos, actualizados }).
export function mergeBackup(data) {
  const { clients, stats } = mergeClients(state.clients, data.clients);
  replaceClients(clients);
  if (data.hoja && Array.isArray(data.hoja.cols)) {
    const hoja = mergeSheet(state.hoja, data.hoja);
    if (hoja !== state.hoja) setSheet(hoja);
  }
  return stats;
}

export async function wipeAll() {
  const d = defaults();
  state.clients = {};
  state.purgados = {};
  state.hoja = null;
  state.avisos = [];
  state.route = d.route;
  state.meta = { ...d.meta, created: state.meta.created };
  await flush();
  emit('clients');
}

// Aplica lo que llega de la sincronización sin pisar cambios hechos mientras tanto
export function applySynced(clients, purgados, hoja, avisos) {
  state.clients = clients;
  state.purgados = purgados || {};
  if (hoja) state.hoja = hoja;
  if (avisos) state.avisos = mergeAvisos(state.avisos, avisos);
  state.route.stops = state.route.stops.filter((id) => clients[id] && !clients[id].borrado);
  save('clients');
}

export { FIELD_KEYS };
