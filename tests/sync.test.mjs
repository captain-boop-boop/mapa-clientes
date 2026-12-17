// Tests de la sincronización cifrada contra un GitHub falso en memoria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newKey, encryptJSON, decryptJSON, githubClient, syncOnce, mergeSync, parsePairing, pairingPayload,
  parseRepo, hashOf, stableStringify, SyncError, payloadOf,
} from '../js/syncCore.js';
import { sheetFromImport, renameColumn } from '../js/sheet.js';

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

// ---------- Unión dato a dato y cambios del Excel aplazados ----------
import { mergeClients } from '../js/merge.js';
import { diffImport, applyImport, reviewItems } from '../js/importer.js';
import { newClient, touch } from '../js/model.js';

test('cambios distintos en cada aparato sobre el mismo cliente: se quedan los dos', () => {
  const base = newClient({ nombre: 'Bar Sol', telefono: '911', direccion: 'Calle A 1', poblacion: 'Getafe' }, '2026-01-01T00:00:00Z');
  const pc = structuredClone(base);
  pc.direccion = 'Calle B 2';
  touch(pc, ['direccion'], '2026-02-01T10:00:00Z');
  const movil = structuredClone(base);
  movil.telefono = '600';
  touch(movil, ['telefono'], '2026-02-01T09:00:00Z'); // antes que el ordenador
  const a = mergeClients({ [base.id]: pc }, { [base.id]: movil }).clients[base.id];
  const b = mergeClients({ [base.id]: movil }, { [base.id]: pc }).clients[base.id];
  for (const m of [a, b]) {
    assert.equal(m.direccion, 'Calle B 2');
    assert.equal(m.telefono, '600');
  }
  assert.equal(a.modificado, '2026-02-01T10:00:00Z');
});

test('borrar en un aparato y editar en otro: queda borrado pero con el dato nuevo', () => {
  const base = newClient({ nombre: 'Bar Sol', telefono: '911' }, '2026-01-01T00:00:00Z');
  const pc = structuredClone(base);
  pc.borrado = '2026-02-01T10:00:00Z';
  touch(pc, ['borrado'], pc.borrado);
  const movil = structuredClone(base);
  movil.telefono = '600';
  touch(movil, ['telefono'], '2026-02-01T11:00:00Z');
  const m = mergeClients({ [base.id]: pc }, { [base.id]: movil }).clients[base.id];
  assert.equal(m.borrado, '2026-02-01T10:00:00Z');
  assert.equal(m.telefono, '600');
  // Recuperar de la papelera más tarde gana al borrado
  const back = structuredClone(m);
  delete back.borrado;
  touch(back, ['borrado'], '2026-02-02T00:00:00Z');
  assert.equal(mergeClients({ [base.id]: m }, { [base.id]: back }).clients[base.id].borrado, undefined);
});

test('reimportar: usar el Excel, quedarme con lo mío o decidir más tarde', () => {
  const rec = (codigo, nombre, telefono, direccion) => ({ fields: { codigo, nombre, telefono, direccion, poblacion: 'Getafe' }, extra: {} });
  const d1 = diffImport({}, [rec('1', 'Uno', '911', 'Calle 1'), rec('2', 'Dos', '922', 'Calle 2'), rec('3', 'Tres', '933', 'Calle 3')]);
  let clients = applyImport({}, d1, {}, '2026-01-01T00:00:00Z').clients;
  const id = (code) => Object.values(clients).find((c) => c.codigo === code).id;
  // En la app se cambia el teléfono de Tres (conflicto con el Excel)
  clients[id('3')] = touch({ ...clients[id('3')], telefono: '600' }, ['telefono'], '2026-01-10T00:00:00Z');
  const d2 = diffImport(clients, [rec('1', 'Uno', '911-B', 'Calle 1'), rec('2', 'Dos', '922-B', 'Calle 2'), rec('3', 'Tres', '933-B', 'Calle 3')]);
  assert.equal(d2.cambiados.length, 3);
  assert.equal(d2.cambiados.find((c) => c.id === id('3')).conflicto, true);
  assert.equal(d2.cambiados.find((c) => c.id === id('1')).conflicto, false);
  const decisions = new Map([[id('1'), 'excel'], [id('2'), 'mio'], [id('3'), 'luego']]);
  const res = applyImport(clients, d2, { decisions }, '2026-02-01T00:00:00Z');
  clients = res.clients;
  assert.equal(clients[id('1')].telefono, '911-B');
  assert.equal(clients[id('2')].telefono, '922');
  assert.equal(clients[id('3')].telefono, '600');
  assert.deepEqual(res.deferred, [id('3')]);
  assert.deepEqual(reviewItems(clients[id('3')]).map((x) => [x.field, x.ahora, x.despues]), [['telefono', '600', '933-B']]);
  // Volver a cargar el mismo Excel no vuelve a preguntar
  const d3 = diffImport(clients, [rec('1', 'Uno', '911-B', 'Calle 1'), rec('2', 'Dos', '922-B', 'Calle 2'), rec('3', 'Tres', '933-B', 'Calle 3')]);
  assert.equal(d3.cambiados.length, 0);
  // Si se cambia a mano al mismo valor, ya no queda nada por decidir
  const t = { ...clients[id('3')], telefono: '933-B' };
  assert.equal(reviewItems(t).length, 0);
});

// ---------- Casos de la revisión de seguridad ----------
import { after, lastChange } from '../js/model.js';

test('vaciar de la papelera no borra notas que llegaron después del otro aparato', () => {
  const c = newClient({ nombre: 'Bar' }, '2026-01-01T00:00:00Z');
  const movil = structuredClone(c);
  movil.notas = [{ id: 'n1', fecha: '2026-03-02T00:00:00Z', texto: 'nota nueva' }];
  movil.modificado = '2026-03-02T00:00:00Z';
  const pc = { clients: {}, purgados: { [c.id]: '2026-03-01T00:00:00Z' } };
  const m = mergeSync(pc, { clients: { [c.id]: movil }, purgados: {} });
  assert.ok(m.clients[c.id], 'el cliente sigue porque tiene una nota posterior');
  assert.equal(m.purgados[c.id], undefined);
  // Pero si la lápida es posterior a todo, se borra
  const m2 = mergeSync({ clients: {}, purgados: { [c.id]: '2026-04-01T00:00:00Z' } }, { clients: { [c.id]: movil }, purgados: {} });
  assert.equal(m2.clients[c.id], undefined);
});

test('reloj adelantado en el otro aparato: un cambio posterior aquí sigue ganando', () => {
  const c = newClient({ nombre: 'Bar', telefono: '1' }, '2026-01-01T00:00:00Z');
  // (las fechas reales siempre llevan milisegundos, como toISOString)
  touch(c, ['telefono'], '2026-06-01T00:00:00.000Z'); // vino del aparato con la hora adelantada
  const local = structuredClone(c);
  local.telefono = '2';
  touch(local, ['telefono'], '2026-02-01T00:00:00.000Z'); // aquí el reloj va "atrasado"
  assert.equal(local.mod.telefono, after('2026-06-01T00:00:00.000Z'));
  assert.equal(mergeClients({ [c.id]: c }, { [c.id]: local }).clients[c.id].telefono, '2');
});

test('empate exacto con datos distintos: los dos aparatos eligen lo mismo', () => {
  const c = newClient({ nombre: 'Bar' }, '2026-01-01T00:00:00Z');
  const a = touch({ ...structuredClone(c), email: 'a@x.es' }, ['email'], '2026-02-01T00:00:00Z');
  const b = touch({ ...structuredClone(c), email: 'b@x.es' }, ['email'], '2026-02-01T00:00:00Z');
  const ab = mergeClients({ [c.id]: a }, { [c.id]: b }).clients[c.id].email;
  const ba = mergeClients({ [c.id]: b }, { [c.id]: a }).clients[c.id].email;
  assert.equal(ab, ba);
});

test('recuperar una nota borrada gana si se hizo después', () => {
  const base = newClient({ nombre: 'Bar' }, '2026-01-01T00:00:00Z');
  const borrada = { ...structuredClone(base), notas: [{ id: 'n', fecha: '2026-01-02', texto: 'x', borrada: '2026-01-03T00:00:00Z' }] };
  const recuperada = { ...structuredClone(base), notas: [{ id: 'n', fecha: '2026-01-02', texto: 'x', restaurada: '2026-01-03T00:00:05Z' }] };
  for (const [l, r] of [[borrada, recuperada], [recuperada, borrada]]) {
    const n = mergeClients({ [base.id]: l }, { [base.id]: r }).clients[base.id].notas[0];
    assert.equal(n.borrada, undefined);
  }
});

test('primer sello: los datos sin tocar conservan la fecha antigua', () => {
  const c = newClient({ nombre: 'Bar', telefono: '1' }, '2026-01-01T00:00:00Z');
  c.modificado = '2026-01-05T00:00:00Z';
  touch(c, ['email'], '2026-02-01T00:00:00Z');
  assert.equal(c.mod.telefono, '2026-01-05T00:00:00Z');
  assert.equal(c.mod.email, '2026-02-01T00:00:00Z');
  assert.equal(lastChange(c), '2026-02-01T00:00:00Z');
});

// ---------- Caras ----------
import { sexFromName, inferSex } from '../js/genero.js';
import { faceFor } from '../js/avatar.js';

test('el sexo de la cara se deduce del nombre (y se puede fijar a mano)', () => {
  assert.equal(sexFromName('Luis'), 'h');
  assert.equal(sexFromName('María José'), 'm');
  assert.equal(sexFromName('José María'), 'h');
  assert.equal(sexFromName('Puri'), 'm');
  assert.equal(sexFromName('Fernandito'), 'h');
  assert.equal(inferSex({ nombre: 'Peluquería Marisa' }), 'm');
  assert.equal(inferSex({ nombre: 'Bar Paco' }), 'h');
  assert.equal(inferSex({ nombre: 'Ferretería Hermanos Gil' }), null);
  assert.equal(inferSex({ nombre: 'Bar Paco', contacto: 'Ana' }), 'm');
  assert.equal(inferSex({ nombre: 'Bar Paco', cara: 'm' }), 'm');
});

test('cada cliente tiene siempre la misma cara', () => {
  const c = { id: 'abc-123', nombre: 'Bar Sol', contacto: 'Carmen' };
  assert.deepEqual(faceFor(c), faceFor({ ...c }));
  assert.equal(faceFor(c).sex, 'm');
});

test('columnas propias cambiadas en dos aparatos a la vez: no se pisan', async () => {
  const { mergeOne } = await import('../js/merge.js');
  const { touch, extraChanges } = await import('../js/model.js');
  const base = { id: 'a', creado: '2026-01-01T00:00:00.000Z', modificado: '2026-01-01T00:00:00.000Z', nombre: 'X', extra: { Zona: 'Norte', Tipo: 'A' } };
  touch(base, ['nombre'], '2026-01-01T00:00:00.000Z');
  const pc = structuredClone(base);
  const movil = structuredClone(base);
  const e1 = { ...pc.extra, Zona: 'Sur' };
  touch(pc, ['extra', ...extraChanges(pc.extra, e1)], '2026-02-01T10:00:00.000Z'); pc.extra = e1;
  const e2 = { ...movil.extra, Tipo: 'B' };
  touch(movil, ['extra', ...extraChanges(movil.extra, e2)], '2026-02-01T10:05:00.000Z'); movil.extra = e2;
  const m1 = mergeOne(pc, movil);
  const m2 = mergeOne(movil, pc);
  assert.deepEqual(m1.extra, { Zona: 'Sur', Tipo: 'B' });
  assert.deepEqual(m2.extra, { Zona: 'Sur', Tipo: 'B' });
});

test('mergeSync lleva la hoja: la más nueva gana y si solo hay una se conserva', () => {
  const a = sheetFromImport(['A'], {}, 0, [], '2026-01-01T00:00:00.000Z');
  const b = renameColumn(a, 'A', 'B', '2026-01-02T00:00:00.000Z');
  assert.equal(mergeSync({ clients: {}, purgados: {}, hoja: a }, { clients: {}, purgados: {}, hoja: b }).hoja, b);
  assert.deepEqual(mergeSync({ clients: {}, purgados: {}, hoja: a }, { clients: {}, purgados: {} }).hoja, a);
  assert.deepEqual(mergeSync({ clients: {}, purgados: {} }, { clients: {}, purgados: {}, hoja: a }).hoja, a);
  assert.equal('hoja' in payloadOf(mergeSync({ clients: {}, purgados: {} }, { clients: {}, purgados: {} })), false);
  assert.deepEqual(payloadOf({ clients: {}, hoja: a }).hoja, a);
});

test('el ordenador cambia una celda y el móvil escribe una nota a la vez: están las dos cosas', async () => {
  const base = cliente('a', 'Ana', '2026-01-01T00:00:00.000Z', { extra: { Zona: 'norte' } });
  const pc = JSON.parse(JSON.stringify(base));
  pc.extra = { Zona: 'sur' };
  touch(pc, ['extra:Zona'], '2026-02-01T10:00:00.000Z');
  const movil = JSON.parse(JSON.stringify(base));
  movil.notas = [{ id: 'n1', texto: 'Llamar el lunes', fecha: '2026-02-01T10:00:05.000Z' }];
  touch(movil, ['notas'], '2026-02-01T10:00:05.000Z');
  const gh = fakeGitHub();
  const key = newKey();
  await syncOnce({ client: cli(gh), key, local: { clients: { a: movil }, purgados: {} }, label: 'móvil' });
  const r = await syncOnce({ client: cli(gh), key, local: { clients: { a: pc }, purgados: {} }, label: 'ordenador' });
  const c = r.merged.clients.a;
  assert.equal(c.extra.Zona, 'sur');
  assert.deepEqual(c.notas.map((n) => n.texto), ['Llamar el lunes']);
});

test('syncOnce sube y baja la hoja con los clientes', async () => {
  const hoja = sheetFromImport(['A', 'B'], {}, 0, [], '2026-01-01T00:00:00.000Z');
  const gh = fakeGitHub();
  const key = newKey();
  await syncOnce({ client: cli(gh), key, local: { clients: {}, purgados: {}, hoja }, label: 'ordenador' });
  const r = await syncOnce({ client: cli(gh), key, local: { clients: {}, purgados: {} }, label: 'móvil' });
  assert.deepEqual(r.merged.hoja, hoja);
});

// ---------- Avisos viajan con los datos ----------
import { makeAviso } from '../js/avisos.js';

test('payloadOf sin avisos no cambia el payload; con avisos los lleva', () => {
  const base = payloadOf({ clients: {}, purgados: {} });
  assert.deepEqual(Object.keys(base).sort(), ['app', 'clients', 'purgados', 'v']);
  assert.deepEqual(payloadOf({ clients: {}, purgados: {}, avisos: [] }), base);
  const av = makeAviso({ tipo: 'excel', mensaje: 'm' }, '2026-12-16T10:00:00.000Z');
  assert.deepEqual(payloadOf({ clients: {}, purgados: {}, avisos: [av] }).avisos, [av]);
});

test('mergeSync conserva los avisos de los dos lados', () => {
  const a1 = makeAviso({ tipo: 'excel', mensaje: 'uno' }, '2026-12-16T10:00:00.000Z', 'ordenador');
  const a2 = makeAviso({ tipo: 'excel', mensaje: 'dos' }, '2026-12-16T11:00:00.000Z', 'móvil');
  const m = mergeSync({ clients: {}, purgados: {}, avisos: [a1] }, { clients: {}, purgados: {}, avisos: [a2] });
  assert.deepEqual(m.avisos.map((x) => x.mensaje), ['uno', 'dos']);
  assert.deepEqual(mergeSync({ clients: {}, purgados: {} }, { clients: {}, purgados: {}, avisos: [a2] }).avisos, [a2]);
});

test('syncOnce: un aviso hecho en un aparato llega al otro cifrado', async () => {
  const gh = fakeGitHub();
  const key = newKey();
  const av = makeAviso({ tipo: 'excel', mensaje: 'falla' }, '2026-12-16T10:00:00.000Z', 'ordenador');
  await syncOnce({ client: cli(gh), key, local: { clients: {}, purgados: {}, avisos: [av] } });
  const res = await syncOnce({ client: cli(gh), key, local: { clients: {}, purgados: {} } });
  assert.deepEqual(res.merged.avisos, [av]);
});

// ---------- Subir el Excel en dos ordenadores ----------
import { createRequire } from 'node:module';
import { exportWorkbook } from '../js/excel.js';
import { planUpload, applyUpload } from '../js/uploadPlan.js';

test('dos ordenadores: subir el Excel de la app en uno no pisa la foto de su Excel que subió el otro; lo subido se une dato a dato', () => {
  const XLSX = createRequire(import.meta.url)('../vendor/xlsx.full.min.js');
  const libro = (aoa) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Hoja1');
    return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  };
  const subir = (buf, st, now) => {
    const plan = planUpload({ data: new Uint8Array(buf), XLSX }, { clients: st.clients, hoja: st.hoja, now });
    const res = applyUpload(st.clients, plan, now);
    assert.ok(res.ok);
    return { clients: res.clients, hoja: res.hoja || st.hoja };
  };
  const H = ['Nombre', 'Teléfono', 'CP'];
  const st = subir(libro([H, ['Bar', '600000001', '28901']]), { clients: {}, hoja: null }, '2026-12-01T09:00:00.000Z');
  const id = Object.keys(st.clients)[0];
  const pc2 = JSON.parse(JSON.stringify(st));
  // Ordenador 2: descarga el Excel de la app y cambia el teléfono en él
  const wb = XLSX.read(exportWorkbook(Object.values(pc2.clients), XLSX, pc2.hoja, '2026-12-02T09:00:00.000Z'), { type: 'array' });
  XLSX.utils.sheet_add_aoa(wb.Sheets.Hoja1, [['611111111']], { origin: 'B2' });
  const delPc2 = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  // Ordenador 1: sube su Excel de siempre con otro código postal
  const pc1 = subir(libro([H, ['Bar', '600000001', '28902']]), st, '2026-12-03T09:00:00.000Z');
  const pc2b = subir(delPc2, pc2, '2026-12-04T09:00:00.000Z');
  for (const [a, b] of [[pc1, pc2b], [pc2b, pc1]]) {
    const c = mergeSync({ clients: a.clients, purgados: {} }, { clients: b.clients, purgados: {} }).clients[id];
    assert.equal(c.cp, '28902');
    assert.equal(c.telefono, '611111111');
    assert.equal(c.excel.fields.cp, '28902', 'la foto de su Excel es la del ordenador 1');
    assert.equal(c.subido.cp.v, '28902');
    assert.equal(c.subido.telefono.v, '611111111');
  }
});
