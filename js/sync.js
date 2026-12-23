// Sincronización automática y cifrada entre aparatos (ordenador y móvil).
// El usuario no tiene que hacer nada: se guarda siempre primero en el
// aparato y, cuando hay internet, se sube y se baja solo.

import * as store from './store.js';
import { state, on, kvGet, kvSet } from './store.js';
import { toast } from './ui.js';
import {
  githubClient, syncOnce, mergeSync, hashOf, payloadOf, newKey, pairingPayload, parsePairing, encryptJSON, decryptJSON,
  parseRepo, SyncError, DEFAULT_PATH, stableStringify,
} from './syncCore.js';

const KV = 'sync';
const DEBOUNCE = 6000; // espera tras el último cambio antes de subir
const MAX_WAIT = 30000; // pero nunca más de esto si hay cambios seguidos
const POLL = 120000; // mira si hay novedades cada 2 minutos con la app abierta

let cfg = null; // {repo, token, key, path, enlazado}
let cache = {};
let label = 'aparato';
let applying = false;
let timer = null;
let firstPending = 0;
let running = null;
let again = false;
let warnedToken = false;

export const status = { state: 'off', last: null, error: null, kind: null };
const listeners = new Set();
export function onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function setStatus(s, extra = {}) {
  Object.assign(status, { state: s }, extra);
  for (const fn of listeners) { try { fn(status); } catch (e) { console.error(e); } }
}

export const isLinked = () => !!cfg;
export const linkedRepo = () => (cfg ? cfg.repo : null);
export const linkedKey = () => (cfg ? cfg.key : null);

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const client = () => githubClient({ token: cfg.token, repo: cfg.repo, path: cfg.path || DEFAULT_PATH });

async function persist() {
  await kvSet(KV, cfg ? { cfg, cache, last: status.last } : null);
}

export async function init({ device }) {
  label = device;
  try {
    const saved = await kvGet(KV);
    if (saved && saved.cfg) {
      cfg = saved.cfg;
      cache = saved.cache || {};
      status.last = saved.last || null;
      status.state = 'idle';
    }
  } catch (e) { console.error('No se pudo leer la sincronización', e); }

  on((reason) => {
    if (['clients', 'geo', 'hoja', 'avisos'].includes(reason) && cfg && !applying) schedule(DEBOUNCE);
  });
  window.addEventListener('online', () => schedule(500));
  window.addEventListener('offline', () => { if (cfg) setStatus('offline'); });
  document.addEventListener('visibilitychange', () => {
    if (!cfg) return;
    if (document.visibilityState === 'visible') schedule(300);
    else if (timer) { clearTimeout(timer); timer = null; syncNow(); }
  });
  setInterval(() => {
    if (cfg && document.visibilityState === 'visible' && online() && !running) syncNow();
  }, POLL);
  if (cfg) schedule(800);
}

function schedule(ms) {
  if (!cfg) return;
  const now = Date.now();
  if (!timer) firstPending = now;
  clearTimeout(timer);
  const wait = Math.min(ms, Math.max(0, firstPending + MAX_WAIT - now));
  timer = setTimeout(() => { timer = null; syncNow(); }, wait);
}

export function syncNow() {
  if (!cfg) return Promise.resolve(null);
  if (running) { again = true; return running; }
  running = (async () => {
    let last = null;
    do { again = false; last = await runOnce(); } while (again && cfg);
    return last;
  })().finally(() => { running = null; });
  return running;
}

async function runOnce() {
  if (!online()) { setStatus('offline'); return null; }
  setStatus('syncing');
  try {
    await store.flush();
    const snapshot = JSON.parse(JSON.stringify({ clients: state.clients, purgados: state.purgados || {}, hoja: state.hoja || null, avisos: state.avisos || [] }));
    const res = await syncOnce({ client: client(), key: cfg.key, local: snapshot, cache, label });
    if (!cfg) return null; // se desenlazó mientras tanto
    cache = res.cache;
    if (res.merged) {
      // Une con lo que haya ahora mismo (por si se tocó algo mientras se subía) y
      // se aplica sin esperas de por medio, para que nada guardado entretanto se pierda
      const current = { clients: state.clients, purgados: state.purgados || {}, hoja: state.hoja || null, avisos: state.avisos || [] };
      const final = mergeSync(current, res.merged);
      const finalPayload = payloadOf(final);
      if (stableStringify(finalPayload) !== stableStringify(payloadOf(current))) {
        applying = true;
        try { store.applySynced(final.clients, final.purgados, final.hoja, final.avisos); } finally { applying = false; }
      }
      if ((await hashOf(finalPayload)) !== cache.hash) again = true;
    }
    warnedToken = false;
    setStatus('idle', { last: new Date().toISOString(), error: null, kind: null });
    await persist();
    return res;
  } catch (e) {
    const kind = e instanceof SyncError ? e.kind : 'github';
    if (kind === 'offline') { setStatus('offline'); return null; }
    console.warn('Sincronización:', e);
    setStatus('error', { error: e.message, kind });
    if (['token', 'clave', 'repo', 'publico', 'formato'].includes(kind)) {
      if (!warnedToken) {
        warnedToken = true;
        toast(label === 'ordenador' ? `La sincronización con el móvil ha dejado de funcionar: ${e.message}` : 'No se está pasando al ordenador. Lo de este móvil está a salvo. Avisa a Samuel.');
      }
    } else {
      schedule(60000); // GitHub ocupado o choque: se reintenta en un minuto
    }
    return null;
  }
}

// ---------- Historial (versiones guardadas en GitHub) ----------

export async function listVersions(opts) {
  if (!cfg) throw new SyncError('off', 'La sincronización no está activada.');
  return client().listVersions(opts);
}
// Datos de una versión ya descifrados: { clients, purgados }
export async function loadVersion(sha) {
  if (!cfg) throw new SyncError('off', 'La sincronización no está activada.');
  const text = await client().getAt(sha);
  if (!text) return null;
  const data = await decryptJSON(text, cfg.key);
  if (!data || data.app !== 'mis-clientes') throw new SyncError('formato', 'Esa versión no es de Mis Clientes.');
  return data;
}

// ---------- Activar, enlazar y desenlazar ----------

// Ordenador: primera vez, con el repositorio privado y la llave de GitHub
export async function setup({ repo, token }, { overwrite = false } = {}) {
  const r = parseRepo(repo);
  if (!r) throw new SyncError('repo', 'Escribe el repositorio así: usuario/nombre.');
  const t = String(token || '').trim();
  if (!t) throw new SyncError('token', 'Falta la llave de GitHub.');
  const c = githubClient({ token: t, repo: r });
  await c.checkRepo();
  const existing = await c.get(null);
  if (existing.status === 'ok' && !overwrite) {
    throw new SyncError('existe', 'Ese repositorio ya tiene datos de Mis Clientes guardados con otra clave.');
  }
  cfg = { repo: r, token: t, key: newKey(), path: DEFAULT_PATH, enlazado: new Date().toISOString() };
  cache = existing.status === 'ok' ? { sha: existing.sha } : {};
  if (existing.status === 'ok') {
    // Se empieza de nuevo: se sube lo de este aparato encima (el historial de GitHub guarda lo anterior)
    const text = await encryptJSON(payloadOf({ clients: state.clients, purgados: state.purgados, hoja: state.hoja, avisos: state.avisos }), cfg.key);
    const put = await c.put(text, existing.sha, `Datos de Mis Clientes (${label}, nueva clave)`);
    cache = { sha: put.sha };
  }
  await persist();
  return syncNow();
}

// Móvil (o cualquier aparato): con el enlace del código QR
export async function link(pairing) {
  const p = typeof pairing === 'string' ? parsePairing(pairing) : pairing;
  if (!p) throw new SyncError('formato', 'Ese código no es de Mis Clientes o está incompleto.');
  // Un enlace nunca cambia el sitio con el que ya se sincroniza este aparato
  // (así nadie puede llevarse los datos mandando un enlace suyo)
  if (cfg && cfg.repo !== p.repo) {
    throw new SyncError('otro', 'Este aparato ya está enlazado con otro sitio. Para cambiarlo, primero desenlázalo en Ajustes, Sincronizar.');
  }
  const c = githubClient({ token: p.token, repo: p.repo, path: p.path });
  await c.checkRepo();
  cfg = { ...p, enlazado: new Date().toISOString() };
  cache = {};
  await persist();
  const res = await syncNow();
  if (status.state === 'error' || status.state === 'offline') {
    const err = status.state === 'offline'
      ? new SyncError('offline', 'Sin conexión con GitHub.')
      : new SyncError(status.kind || 'github', status.error || 'No se ha podido sincronizar.');
    await unlink();
    throw err;
  }
  return res;
}

export async function unlink() {
  cfg = null;
  cache = {};
  clearTimeout(timer);
  timer = null;
  await persist();
  setStatus('off', { last: null, error: null, kind: null });
}

// Enlace que lleva el código QR. La parte tras # no sale nunca del aparato hacia la web.
// Lo que lleva el código QR normal: solo texto, no un enlace. Se lee desde dentro
// de la app, así la llave no pasa por el historial del navegador.
export const QR_PREFIX = 'MISCLIENTES1:';
export function pairingText() {
  return cfg ? QR_PREFIX + pairingPayload(cfg) : null;
}

export function pairingUrl() {
  if (!cfg) return null;
  const base = location.origin + location.pathname;
  return `${base}#/enlazar?d=${pairingPayload(cfg)}`;
}

export function describeStatus() {
  if (!cfg) return { text: 'Sin enlazar', tone: 'off' };
  if (status.state === 'syncing') return { text: 'Sincronizando…', tone: 'busy' };
  if (status.state === 'error') {
    // En el ordenador se ve el detalle; en el móvil, un mensaje sencillo
    const wide = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(min-width: 900px)').matches;
    if (wide) return { text: status.error || 'Error al sincronizar', tone: 'error' };
    return { text: 'No se está pasando al ordenador. Lo de este móvil está a salvo. Avisa a Samuel.', tone: 'error' };
  }
  const when = status.last ? haceCuanto(status.last) : null;
  if (status.state === 'offline' || !online()) {
    return { text: when ? `Sin internet. Lo nuevo se subirá solo al volver la conexión (última vez ${when}).` : 'Sin internet. Se subirá solo al volver la conexión.', tone: 'offline' };
  }
  return { text: when ? `Al día (${when})` : 'Enlazado', tone: 'ok' };
}

export function haceCuanto(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'hace un momento';
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? 'hace 1 minuto' : `hace ${m} minutos`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? 'hace 1 hora' : `hace ${h} horas`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ayer' : `hace ${d} días`;
}
