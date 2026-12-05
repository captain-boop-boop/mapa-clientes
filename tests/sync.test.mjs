// Tests de la sincronización cifrada contra un GitHub falso en memoria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newKey, encryptJSON, decryptJSON, githubClient, syncOnce, mergeSync, parsePairing, pairingPayload,
  parseRepo, hashOf, stableStringify, SyncError,
} from '../js/syncCore.js';

// GitHub falso: contenidos de un repositorio privado con control de sha y etag
function fakeGitHub({ isPrivate = true, token = 'tok' } = {}) {
  const repo = { file: null, sha: null, n: 0, puts: 0, gets: 0, conflictNext: 0 };
  const json = (status, body, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  async function fetchFn(url, opts = {}) {
    const auth = (opts.headers || {}).Authorization;
    if (auth !== `Bearer ${token}`) return json(401, { message: 'Bad credentials' });
    const u = new URL(url);
    if (u.pathname === '/repos/papa/datos') return json(200, { private: isPrivate, permissions: { push: true } });
    if (u.pathname === '/repos/papa/datos/contents/mis-clientes.datos') {
      if ((opts.method || 'GET') === 'GET') {
        repo.gets++;
        if (!repo.file) return json(404, { message: 'Not Found' });
        const etag = `"${repo.sha}"`;
        if ((opts.headers || {})['If-None-Match'] === etag) return new Response(null, { status: 304 });
        const b64 = Buffer.from(repo.file).toString('base64').replace(/(.{60})/g, '$1\n');
        return json(200, { sha: repo.sha, size: repo.file.length, content: b64, encoding: 'base64' }, { etag });
      }
      if (opts.method === 'PUT') {
        const body = JSON.parse(opts.body);
        if (repo.conflictNext > 0) { repo.conflictNext--; repo.n++; repo.sha = `sha${repo.n}`; return json(409, { message: 'conflict' }); }
        if ((body.sha || null) !== repo.sha) return json(409, { message: 'sha mismatch' });
        repo.file = Buffer.from(body.content, 'base64').toString('utf8');
        repo.n++;
        repo.sha = `sha${repo.n}`;
        repo.puts++;
        return json(repo.n === 1 ? 201 : 200, { content: { sha: repo.sha } });
      }
    }
    return json(404, { message: 'Not Found' });
  }
  return { repo, fetchFn };
}

const cli = (gh, token = 'tok') => githubClient({ token, repo: 'papa/datos', fetchFn: gh.fetchFn });
const cliente = (id, nombre, modificado, extra = {}) => ({ id, nombre, modificado, notas: [], visitas: [], ...extra });

test('cifrar y descifrar devuelve lo mismo; con otra clave no se puede', async () => {
  const k = newKey();
  const data = { clients: { a: cliente('a', 'Bar Peñalara', '2026-01-01') } };
  const text = await encryptJSON(data, k);
  assert.ok(!text.includes('Peñalara') && !text.includes('Penalara'), 'el archivo no debe llevar texto legible');
  assert.deepEqual(await decryptJSON(text, k), data);
  await assert.rejects(() => decryptJSON(text, newKey()), (e) => e instanceof SyncError && e.kind === 'clave');
  // Manipular el archivo se detecta
  const box = JSON.parse(text);
  box.z = box.z ? 0 : 1;
  await assert.rejects(() => decryptJSON(JSON.stringify(box), k), (e) => e.kind === 'clave');
});

test('primera subida, luego otro aparato baja y une', async () => {
  const gh = fakeGitHub();
  const key = newKey();
  const pc = { clients: { a: cliente('a', 'Ana', '2026-01-01T10:00:00Z') }, purgados: {} };
  const r1 = await syncOnce({ client: cli(gh), key, local: pc, label: 'ordenador' });
  assert.equal(r1.pushed, true);
  assert.equal(gh.repo.puts, 1);
  assert.ok(!gh.repo.file.includes('Ana'));

  const movil = { clients: { b: cliente('b', 'Benito', '2026-01-02T10:00:00Z') }, purgados: {} };
  const r2 = await syncOnce({ client: cli(gh), key, local: movil, label: 'móvil' });
  assert.equal(r2.changed, true);
  assert.deepEqual(Object.keys(r2.merged.clients).sort(), ['a', 'b']);
  assert.equal(r2.pushed, true);

  // El ordenador vuelve a sincronizar y recibe a Benito
  const r3 = await syncOnce({ client: cli(gh), key, local: pc, cache: r1.cache, label: 'ordenador' });
  assert.deepEqual(Object.keys(r3.merged.clients).sort(), ['a', 'b']);
  assert.equal(r3.pushed, false, 'no hace falta volver a subir lo mismo');
});

test('sin cambios: GitHub responde 304 y no se sube nada', async () => {
  const gh = fakeGitHub();
  const key = newKey();
  const local = { clients: { a: cliente('a', 'Ana', '2026-01-01') }, purgados: {} };
  const r1 = await syncOnce({ client: cli(gh), key, local });
  const r2 = await syncOnce({ client: cli(gh), key, local, cache: r1.cache });
  // Tras subir no hay etag; esta vuelta baja entero y guarda la etag
  const r3 = await syncOnce({ client: cli(gh), key, local, cache: r2.cache });
  assert.equal(r3.changed, false);
  assert.equal(r3.merged, null);
  assert.equal(gh.repo.puts, 1);
});

test('cambio local con GitHub sin cambios (304) se sube con el sha guardado', async () => {
  const gh = fakeGitHub();
  const key = newKey();
  let local = { clients: { a: cliente('a', 'Ana', '2026-01-01') }, purgados: {} };
  let r = await syncOnce({ client: cli(gh), key, local });
  r = await syncOnce({ client: cli(gh), key, local, cache: r.cache }); // guarda etag
  local = { clients: { ...local.clients, c: cliente('c', 'Carmen', '2026-01-03') }, purgados: {} };
  r = await syncOnce({ client: cli(gh), key, local, cache: r.cache });
  assert.equal(r.pushed, true);
  const remote = await decryptJSON(gh.repo.file, key);
  assert.deepEqual(Object.keys(remote.clients).sort(), ['a', 'c']);
});

test('dos aparatos a la vez: el choque se resuelve y no se pierde ninguna nota', async () => {
  const gh = fakeGitHub();
  const key = newKey();
  const base = { clients: { a: cliente('a', 'Ana', '2026-01-01T00:00:00Z') }, purgados: {} };
  const r0 = await syncOnce({ client: cli(gh), key, local: base });

  const pc = structuredClone(base);
  pc.clients.a.notas = [{ id: 'n1', fecha: '2026-02-01T09:00:00Z', texto: 'Desde el ordenador' }];
  pc.clients.a.modificado = '2026-02-01T09:00:00Z';
  const movil = structuredClone(base);
  movil.clients.a.notas = [{ id: 'n2', fecha: '2026-02-01T09:05:00Z', texto: 'Desde el móvil' }];
  movil.clients.a.telefono = '600111222';
  movil.clients.a.modificado = '2026-02-01T09:05:00Z';

  await syncOnce({ client: cli(gh), key, local: movil, cache: r0.cache });
  // El ordenador tiene un sha viejo: choca, vuelve a bajar y une
  const rp = await syncOnce({ client: cli(gh), key, local: pc, cache: r0.cache });
  const a = rp.merged.clients.a;
  assert.deepEqual(a.notas.map((n) => n.id).sort(), ['n1', 'n2']);
  assert.equal(a.telefono, '600111222', 'gana el cambio más reciente');
  const remote = await decryptJSON(gh.repo.file, key);
  assert.deepEqual(remote.clients.a.notas.map((n) => n.id).sort(), ['n1', 'n2']);
});

test('choques repetidos: reintenta y al final sube', async () => {
  const gh = fakeGitHub();
  const key = newKey();
  const local = { clients: { a: cliente('a', 'Ana', '2026-01-01') }, purgados: {} };
  const r0 = await syncOnce({ client: cli(gh), key, local });
  gh.repo.conflictNext = 2;
  // El archivo "cambió" (sha nuevo) pero el contenido es el mismo
  const r = await syncOnce({ client: cli(gh), key, local: { clients: { ...local.clients, b: cliente('b', 'B', '2026-01-05') }, purgados: {} }, cache: r0.cache });
  assert.equal(r.pushed, true);
});

test('un cliente vaciado de la papelera no vuelve desde el otro aparato', async () => {
  const remote = { clients: { a: cliente('a', 'Ana', '2026-01-01'), b: cliente('b', 'Benito', '2026-01-01') }, purgados: {} };
  const local = { clients: { b: cliente('b', 'Benito', '2026-01-01') }, purgados: { a: '2026-03-01' } };
  const m = mergeSync(local, remote);
  assert.deepEqual(Object.keys(m.clients), ['b']);
  assert.equal(m.purgados.a, '2026-03-01');
  // Y al revés: si el otro lo vació, aquí desaparece
  const m2 = mergeSync(remote, local);
  assert.deepEqual(Object.keys(m2.clients), ['b']);
});

test('llave caducada, repositorio público o sin conexión dan errores claros', async () => {
  const gh = fakeGitHub();
  await assert.rejects(() => cli(gh, 'mala').get(null), (e) => e.kind === 'token');
  await assert.rejects(() => cli(fakeGitHub({ isPrivate: false })).checkRepo(), (e) => e.kind === 'publico');
  const offline = githubClient({ token: 't', repo: 'papa/datos', fetchFn: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(() => offline.get(null), (e) => e.kind === 'offline');
});

test('enlace del QR: ida y vuelta, y rechaza enlaces rotos', () => {
  const key = newKey();
  const d = pairingPayload({ repo: 'papa/datos', token: 'github_pat_ABC', key });
  assert.match(d, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(parsePairing(d), { repo: 'papa/datos', token: 'github_pat_ABC', key, path: 'mis-clientes.datos' });
  assert.equal(parsePairing(d.slice(0, 20)), null);
  assert.equal(parsePairing('basura'), null);
});

test('parseRepo acepta usuario/nombre y la dirección de GitHub', () => {
  assert.equal(parseRepo('papa/datos'), 'papa/datos');
  assert.equal(parseRepo(' https://github.com/papa/datos.git '), 'papa/datos');
  assert.equal(parseRepo('papa'), null);
});

test('el resumen no depende del orden de las claves', async () => {
  assert.equal(stableStringify({ b: 1, a: [{ y: 2, x: 1 }] }), '{"a":[{"x":1,"y":2}],"b":1}');
  assert.equal(await hashOf({ a: 1, b: 2 }), await hashOf({ b: 2, a: 1 }));
});
