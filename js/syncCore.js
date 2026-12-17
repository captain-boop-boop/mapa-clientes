// Núcleo de la sincronización entre el ordenador y el móvil.
// Sin DOM: se puede probar en Node.
//
// Cómo funciona:
// - Los datos (clientes, notas, visitas, papelera) se cifran en el propio
//   dispositivo con AES-GCM de 256 bits. La clave solo está en los aparatos
//   enlazados; GitHub guarda un archivo que sin la clave no se puede leer.
// - El archivo vive en un repositorio privado de GitHub. Cada subida es un
//   "commit", así que el historial sirve también de copias antiguas.
// - Si dos aparatos cambian cosas a la vez, se unen: gana el dato modificado
//   más reciente de cada cliente y las notas y visitas se suman.

import { mergeClients } from './merge.js';
import { lastChange } from './model.js';
import { mergeSheet } from './sheet.js';
import { mergeAvisos } from './avisos.js';

export const FILE_FORMAT = 'mis-clientes-cifrado';
export const DEFAULT_PATH = 'mis-clientes.datos';
const API = 'https://api.github.com';

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- base64 ----------

export function bytesToB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
export function b64ToBytes(b64) {
  const s = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const b64url = (bytes) => bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function fromB64url(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return b64ToBytes(t + '='.repeat((4 - (t.length % 4)) % 4));
}
// Texto (con tildes) <-> base64
export const textToB64url = (t) => b64url(enc.encode(t));
export const b64urlToText = (s) => dec.decode(fromB64url(s));

// ---------- Compresión (si el navegador la tiene) ----------

const canZip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}
const gzip = (b) => pipe(b, new CompressionStream('gzip'));
const gunzip = (b) => pipe(b, new DecompressionStream('gzip'));

// ---------- Cifrado ----------

export function newKey() {
  const raw = new Uint8Array(32);
  globalThis.crypto.getRandomValues(raw);
  return b64url(raw);
}

function importKey(keyB64url) {
  const raw = fromB64url(keyB64url);
  if (raw.length !== 32) throw new SyncError('clave', 'La clave de cifrado no es válida.');
  return subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptJSON(obj, keyB64url) {
  const key = await importKey(keyB64url);
  let plain = enc.encode(JSON.stringify(obj));
  const z = canZip() ? 1 : 0;
  if (z) plain = await gzip(plain);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const aad = enc.encode(`${FILE_FORMAT}:1:${z}`);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plain));
  return JSON.stringify({ f: FILE_FORMAT, v: 1, z, iv: bytesToB64(iv), ct: bytesToB64(ct) });
}

export async function decryptJSON(fileText, keyB64url) {
  let box;
  try { box = JSON.parse(fileText); } catch (e) { throw new SyncError('formato', 'El archivo de GitHub no es de Mis Clientes.'); }
  if (!box || box.f !== FILE_FORMAT || box.v !== 1) throw new SyncError('formato', 'El archivo de GitHub no es de Mis Clientes.');
  const key = await importKey(keyB64url);
  const aad = enc.encode(`${FILE_FORMAT}:1:${box.z ? 1 : 0}`);
  let plain;
  try {
    plain = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: b64ToBytes(box.iv), additionalData: aad }, key, b64ToBytes(box.ct)));
  } catch (e) {
    throw new SyncError('clave', 'La clave de este aparato no abre los datos de GitHub.');
  }
  if (box.z) {
    if (!canZip()) throw new SyncError('formato', 'Este navegador es demasiado antiguo para leer los datos.');
    plain = await gunzip(plain);
  }
  return JSON.parse(dec.decode(plain));
}

// ---------- Datos que viajan ----------

export function payloadOf({ clients, purgados, hoja, avisos }) {
  const p = { app: 'mis-clientes', v: 1, clients: clients || {}, purgados: purgados || {} };
  if (hoja) p.hoja = hoja; // la definición de la tabla (columnas); solo si existe
  if (avisos && avisos.length) p.avisos = avisos; // informes de errores para Samuel; solo si hay
  return p;
}

// JSON con las claves ordenadas, para comparar contenidos sin importar el orden
export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
}

export async function hashOf(obj) {
  const d = new Uint8Array(await subtle().digest('SHA-256', enc.encode(stableStringify(obj))));
  return b64url(d);
}

// Une lo de este aparato con lo de GitHub. Nunca pierde notas ni visitas.
// Los clientes vaciados de la papelera ("purgados") no vuelven.
export function mergeSync(local, remote) {
  const purgados = { ...(local.purgados || {}) };
  for (const [id, f] of Object.entries((remote && remote.purgados) || {})) {
    if (!purgados[id] || f > purgados[id]) purgados[id] = f;
  }
  const { clients: merged, stats } = mergeClients(local.clients || {}, (remote && remote.clients) || {});
  for (const [id, f] of Object.entries(purgados)) {
    const c = merged[id];
    if (!c) continue;
    // Se vació de la papelera después del último cambio: fuera. Si alguien lo
    // cambió después (una nota nueva, recuperarlo de una copia…), se queda.
    if (f >= lastChange(c)) delete merged[id];
    else delete purgados[id];
  }
  const hoja = mergeSheet(local.hoja, remote && remote.hoja);
  const avisos = mergeAvisos(local.avisos, remote && remote.avisos);
  return { clients: merged, purgados, hoja, avisos, stats };
}

// ---------- GitHub ----------

export class SyncError extends Error {
  constructor(kind, message, status) {
    super(message);
    this.kind = kind; // 'offline' | 'token' | 'repo' | 'publico' | 'clave' | 'formato' | 'conflicto' | 'github'
    this.status = status;
  }
}

export function parseRepo(text) {
  const t = String(text || '').trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  const m = t.match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

export function githubClient({ token, repo, path = DEFAULT_PATH, fetchFn = globalThis.fetch.bind(globalThis) }) {
  const headers = (extra = {}) => ({
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    ...extra,
  });
  const fileUrl = `${API}/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;

  async function call(url, opts = {}) {
    let res;
    try {
      res = await fetchFn(url, { cache: 'no-store', ...opts });
    } catch (e) {
      throw new SyncError('offline', 'Sin conexión con GitHub.');
    }
    if (res.status === 401) throw new SyncError('token', 'La llave de GitHub ya no vale (caducada o borrada).', 401);
    if (res.status === 403 || res.status === 429) {
      const left = res.headers.get('x-ratelimit-remaining');
      if (left === '0' || res.status === 429) throw new SyncError('github', 'GitHub pide esperar un rato.', res.status);
      throw new SyncError('token', 'La llave de GitHub no tiene permiso para este repositorio.', 403);
    }
    return res;
  }

  return {
    // Comprueba que el repositorio existe, es privado y se puede escribir
    async checkRepo() {
      const res = await call(`${API}/repos/${repo}`, { headers: headers() });
      if (res.status === 404) throw new SyncError('repo', 'No encuentro ese repositorio con esa llave.', 404);
      if (!res.ok) throw new SyncError('github', `GitHub ha respondido ${res.status}.`, res.status);
      const info = await res.json();
      if (!info.private) throw new SyncError('publico', 'Ese repositorio es público. Tiene que ser privado.');
      if (info.permissions && info.permissions.push === false) throw new SyncError('token', 'La llave no deja escribir en ese repositorio.');
      return info;
    },

    // Lee el archivo. Devuelve {status:'missing'} | {status:'same'} | {status:'ok', text, sha, etag}
    async get(etag) {
      const res = await call(fileUrl, { headers: headers(etag ? { 'If-None-Match': etag } : {}) });
      if (res.status === 304) return { status: 'same' };
      if (res.status === 404) return { status: 'missing' };
      if (!res.ok) throw new SyncError('github', `GitHub ha respondido ${res.status}.`, res.status);
      const info = await res.json();
      let b64 = info.content || '';
      if (!b64 && info.size > 0 && info.sha) {
        // Archivos de más de 1 MB: se piden por el blob
        const r2 = await call(`${API}/repos/${repo}/git/blobs/${info.sha}`, { headers: headers() });
        if (!r2.ok) throw new SyncError('github', `GitHub ha respondido ${r2.status}.`, r2.status);
        b64 = (await r2.json()).content || '';
      }
      const text = dec.decode(b64ToBytes(b64));
      return { status: 'ok', text, sha: info.sha, etag: res.headers.get('etag') || null };
    },

    // Versiones guardadas del archivo (la más nueva primero): [{ sha, fecha, mensaje }]
    async listVersions({ perPage = 30, page = 1 } = {}) {
      const url = `${API}/repos/${repo}/commits?path=${encodeURIComponent(path)}&per_page=${perPage}&page=${page}`;
      const res = await call(url, { headers: headers() });
      if (res.status === 404) throw new SyncError('repo', 'No encuentro ese repositorio con esa llave.', 404);
      if (!res.ok) throw new SyncError('github', `GitHub ha respondido ${res.status}.`, res.status);
      const list = await res.json();
      return (Array.isArray(list) ? list : []).map((x) => ({
        sha: x.sha,
        fecha: (x.commit && ((x.commit.committer && x.commit.committer.date) || (x.commit.author && x.commit.author.date))) || '',
        mensaje: (x.commit && x.commit.message) || '',
      }));
    },

    // El archivo tal y como quedó en una versión
    async getAt(sha) {
      const res = await call(`${fileUrl}?ref=${encodeURIComponent(sha)}`, { headers: headers() });
      if (res.status === 404) return null;
      if (!res.ok) throw new SyncError('github', `GitHub ha respondido ${res.status}.`, res.status);
      const info = await res.json();
      let b64 = info.content || '';
      if (!b64 && info.size > 0 && info.sha) {
        const r2 = await call(`${API}/repos/${repo}/git/blobs/${info.sha}`, { headers: headers() });
        if (!r2.ok) throw new SyncError('github', `GitHub ha respondido ${r2.status}.`, r2.status);
        b64 = (await r2.json()).content || '';
      }
      return dec.decode(b64ToBytes(b64));
    },

    // Sube el archivo. Si otro aparato subió antes, lanza 'conflicto'.
    async put(text, sha, message) {
      const body = { message, content: bytesToB64(enc.encode(text)) };
      if (sha) body.sha = sha;
      const res = await call(fileUrl, { method: 'PUT', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
      if (res.status === 409 || res.status === 422) throw new SyncError('conflicto', 'Otro aparato ha subido cambios a la vez.', res.status);
      if (res.status === 404) throw new SyncError('repo', 'No encuentro ese repositorio con esa llave.', 404);
      if (!res.ok) throw new SyncError('github', `GitHub ha respondido ${res.status}.`, res.status);
      const info = await res.json();
      return { sha: info.content && info.content.sha };
    },
  };
}

// Una vuelta completa: bajar, unir, subir si hace falta.
// local: {clients, purgados, hoja, avisos}. cache: {sha, etag, hash} de la última vuelta buena.
// Devuelve {changed, merged, cache, pushed, stats}.
export async function syncOnce({ client, key, local, cache = {}, label = 'aparato', maxTries = 4 }) {
  let useEtag = cache.etag || null;
  for (let attempt = 0; attempt < maxTries; attempt++) {
    const remote = await client.get(useEtag);
    let remoteData = null;
    let sha = null;
    let etag = null;
    if (remote.status === 'same') {
      // Nada nuevo en GitHub desde la última vez
      const h = await hashOf(payloadOf(local));
      if (h === cache.hash) return { changed: false, merged: null, cache, pushed: false, stats: null };
      remoteData = cache.lastRemote || null;
      sha = cache.sha || null;
      if (!remoteData) { useEtag = null; continue; }
    } else if (remote.status === 'ok') {
      remoteData = await decryptJSON(remote.text, key);
      if (!remoteData || remoteData.app !== 'mis-clientes') throw new SyncError('formato', 'El archivo de GitHub no es de Mis Clientes.');
      sha = remote.sha;
      etag = remote.etag;
    }
    const merged = remoteData ? mergeSync(local, remoteData) : { clients: { ...(local.clients || {}) }, purgados: { ...(local.purgados || {}) }, hoja: local.hoja || null, avisos: local.avisos || [], stats: null };
    const mergedPayload = payloadOf(merged);
    const mergedHash = await hashOf(mergedPayload);
    const localHash = await hashOf(payloadOf(local));
    const remoteHash = remoteData ? await hashOf(payloadOf(remoteData)) : null;
    const changed = mergedHash !== localHash;

    if (mergedHash === remoteHash) {
      return { changed, merged, pushed: false, stats: merged.stats, cache: { sha, etag, hash: mergedHash, lastRemote: payloadOf(merged) } };
    }
    try {
      const text = await encryptJSON(mergedPayload, key);
      const put = await client.put(text, sha, `Datos de Mis Clientes (${label})`);
      // Tras subir no sabemos la nueva etiqueta de GitHub: la próxima vez se baja entero
      return { changed, merged, pushed: true, stats: merged.stats, cache: { sha: put.sha, etag: null, hash: mergedHash, lastRemote: payloadOf(merged) } };
    } catch (e) {
      if (e.kind !== 'conflicto') throw e;
      // Otro aparato subió justo antes: se vuelve a bajar y a unir
      local = { clients: merged.clients, purgados: merged.purgados, hoja: merged.hoja, avisos: merged.avisos };
      useEtag = null;
    }
  }
  throw new SyncError('conflicto', 'No se ha podido subir tras varios intentos.');
}

// ---------- Enlace para el móvil (código QR) ----------

export function pairingPayload({ repo, token, key, path = DEFAULT_PATH }) {
  const o = { r: repo, t: token, k: key };
  if (path && path !== DEFAULT_PATH) o.p = path;
  return textToB64url(JSON.stringify(o));
}
export function parsePairing(d) {
  try {
    const o = JSON.parse(b64urlToText(d));
    const repo = parseRepo(o.r);
    if (!repo || !o.t || !o.k || fromB64url(o.k).length !== 32) return null;
    return { repo, token: String(o.t), key: String(o.k), path: o.p || DEFAULT_PATH };
  } catch (e) {
    return null;
  }
}
