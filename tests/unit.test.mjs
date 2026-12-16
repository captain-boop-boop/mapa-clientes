// Tests de la lógica (sin navegador). Ejecutar: node --test tests/unit.test.mjs tests/sync.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { norm, normAddress, cleanCP, whatsappHref, isMobileES, formatDistance, formatDuration, newClient, geocodeQuery } from '../js/model.js';
import { detectMapping, detectHeaderRow, readWorkbook, analyzeSheet, buildRecords, exportWorkbook } from '../js/excel.js';
import { diffImport, applyImport } from '../js/importer.js';
import { mergeClients } from '../js/merge.js';
import { solveOrder, pathCost } from '../js/tsp.js';
import { parseCartoCiudad, parseNominatim, geocodeText } from '../js/geocode.js';
import { googleRouteUrl, googleNavigateUrl, optimizeOrder } from '../js/routing.js';
import { pendingPastRoute, dayLabel, visitDateFor, dayKey } from '../js/pastRoute.js';
import { diffVersions, restoreClients, deviceOf } from '../js/history.js';
import { sheetFromImport, sheetFromMeta, addColumn, renameColumn, removeColumn, notesColumn, mergeSheet, cellValue, cellPatch } from '../js/sheet.js';

const require = createRequire(import.meta.url);
const XLSX = require('../vendor/xlsx.full.min.js'); // la misma versión que usa la app

function workbook(aoa) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Hoja1');
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}

function importAoa(aoa, clients = {}) {
  const sheets = readWorkbook(workbook(aoa), XLSX);
  const a = analyzeSheet(sheets[0]);
  const records = buildRecords(sheets[0], a, a.mapping);
  return { a, records, diff: diffImport(clients, records) };
}

test('normaliza textos y direcciones', () => {
  assert.equal(norm('  Peluquería  Ñoño, S.L. '), 'peluqueria nono s l');
  assert.equal(normAddress('C/ Mayor, nº 5'), normAddress('Calle Mayor 5'));
  assert.equal(normAddress('Avda. de la Constitución 12'), normAddress('avenida de la constitucion 12'));
  assert.equal(cleanCP(8001), '08001');
  assert.equal(cleanCP('28901'), '28901');
});

test('teléfonos y formatos', () => {
  assert.equal(whatsappHref('612 345 678'), 'https://wa.me/34612345678');
  assert.equal(whatsappHref('+34 612345678'), 'https://wa.me/34612345678');
  assert.ok(isMobileES('612345678'));
  assert.ok(!isMobileES('916123456'));
  assert.equal(formatDistance(850), '850 m');
  assert.equal(formatDistance(2340), '2,3 km');
  assert.equal(formatDuration(3600 + 25 * 60), '1 h 25 min');
  assert.equal(geocodeQuery({ direccion: 'Calle Mayor 5', poblacion: 'Getafe' }), 'Calle Mayor 5, Getafe');
  assert.equal(geocodeQuery({ direccion: 'Calle Mayor 5' }), 'Calle Mayor 5, Madrid');
  assert.equal(geocodeQuery({ direccion: 'C/ Mayor, nº 14', cp: '28921', poblacion: 'Alcorcón' }), 'Calle Mayor 14, Alcorcón');
  assert.equal(geocodeQuery({ direccion: 'Avda. de España, 12', poblacion: 'Fuenlabrada' }), 'Avenida de España 12, Fuenlabrada');
  assert.equal(geocodeQuery({ direccion: 'Pza. Mayor s/n', poblacion: 'Parla' }), 'Plaza Mayor, Parla');
});

test('detecta columnas con nombres habituales', () => {
  const m = detectMapping(['Cód. cliente', 'Razón social', 'Persona de contacto', 'Teléfono', 'Móvil', 'Dirección', 'C.P.', 'Población', 'Observaciones', 'Ruta']);
  assert.equal(m.codigo, 0);
  assert.equal(m.nombre, 1);
  assert.equal(m.contacto, 2);
  assert.equal(m.telefono, 3);
  assert.equal(m.telefono2, 4);
  assert.equal(m.direccion, 5);
  assert.equal(m.cp, 6);
  assert.equal(m.poblacion, 7);
  assert.equal(m.observaciones, 8);
  assert.equal(Object.values(m).includes(9), false);
});

test('detecta "Nombre" y "Nombre contacto" sin confundirlos', () => {
  const m = detectMapping(['Nombre', 'Nombre contacto', 'Tlf', 'Domicilio', 'Nº', 'Municipio']);
  assert.equal(m.nombre, 0);
  assert.equal(m.contacto, 1);
  assert.equal(m.telefono, 2);
  assert.equal(m.direccion, 3);
  assert.equal(m.numero, 4);
  assert.equal(m.poblacion, 5);
});

test('encuentra la fila de cabecera aunque haya un título encima', () => {
  const rows = [['LISTADO DE CLIENTES 2026'], [], ['Cliente', 'Dirección', 'Localidad', 'Teléfono'], ['Bar Pepe', 'C/ Mayor 3', 'Getafe', 916000000]];
  assert.equal(detectHeaderRow(rows), 2);
});

test('lee un Excel y une calle + número', () => {
  const { records, a } = importAoa([
    ['Listado'],
    ['Cliente', 'Calle', 'Nº', 'CP', 'Localidad', 'Teléfono', 'Zona'],
    ['Bar Pepe', 'Calle Mayor', 3, 28901, 'Getafe', 916123456, 'Sur'],
    ['', '', '', '', '', '', ''],
    ['Ferretería López', 'Av. de España', '12', '28943', 'Fuenlabrada', '612 345 678', 'Sur'],
  ]);
  assert.equal(a.headerIdx, 1);
  assert.equal(records.length, 2);
  assert.equal(records[0].fields.direccion, 'Calle Mayor 3');
  assert.equal(records[0].fields.telefono, '916123456');
  assert.equal(records[0].fields.cp, '28901');
  assert.deepEqual(records[0].extra, { Zona: 'Sur' });
  assert.equal(records[1].fields.telefono, '612 345 678');
});

test('primera importación: todo nuevo', () => {
  const { diff } = importAoa([['Nombre', 'Dirección', 'Población'], ['A', 'Calle 1', 'Getafe'], ['B', 'Calle 2', 'Pinto']]);
  assert.equal(diff.nuevos.length, 2);
  const res = applyImport({}, diff);
  assert.equal(Object.keys(res.clients).length, 2);
  const c = Object.values(res.clients)[0];
  assert.equal(c.origen, 'excel');
  assert.equal(c.geo, 'pendiente');
});

test('reimportar detecta nuevos, cambiados, desaparecidos y respeta lo editado a mano', () => {
  const v1 = [
    ['Código', 'Nombre', 'Dirección', 'Población', 'Teléfono'],
    ['C1', 'Bar Pepe', 'Calle Mayor 3', 'Getafe', '911111111'],
    ['C2', 'Ferretería López', 'Calle Sol 5', 'Pinto', '922222222'],
    ['C3', 'Panadería Ana', 'Calle Luna 7', 'Parla', '933333333'],
  ];
  let { diff } = importAoa(v1);
  let clients = applyImport({}, diff).clients;
  const pepe = Object.values(clients).find((c) => c.codigo === 'C1');
  const lopez = Object.values(clients).find((c) => c.codigo === 'C2');
  // El padre corrige el teléfono de Pepe en el móvil y añade una nota
  clients[pepe.id] = { ...clients[pepe.id], telefono: '600000000', notas: [{ id: 'n1', fecha: '2026-11-20T10:00:00Z', texto: 'Cierra los lunes' }], lat: 40.3, lng: -3.73, geo: 'exacta' };
  clients[lopez.id] = { ...clients[lopez.id], lat: 40.24, lng: -3.7, geo: 'exacta' };

  const v2 = [
    ['Código', 'Nombre', 'Dirección', 'Población', 'Teléfono'],
    ['C1', 'Bar Pepe', 'Calle Mayor 3', 'Getafe', '911111111'], // teléfono igual que antes en el Excel
    ['C2', 'Ferretería López', 'Calle Sol 9', 'Pinto', '922222222'], // cambió la dirección
    ['C4', 'Kiosco Luis', 'Plaza España 1', 'Leganés', ''], // nuevo
  ];
  ({ diff } = importAoa(v2, clients));
  assert.equal(diff.nuevos.length, 1);
  assert.equal(diff.nuevos[0].fields.nombre, 'Kiosco Luis');
  assert.equal(diff.iguales.length, 1, 'Pepe no cambia: su teléfono editado a mano se respeta');
  assert.equal(diff.cambiados.length, 1);
  assert.equal(diff.cambiados[0].changes[0].field, 'direccion');
  assert.equal(diff.desaparecidos.length, 1);
  assert.equal(diff.desaparecidos[0].nombre, 'Panadería Ana');

  const res = applyImport(clients, diff, { removeMissing: new Set([diff.desaparecidos[0].id]) });
  const c = res.clients;
  assert.equal(c[pepe.id].telefono, '600000000');
  assert.equal(c[pepe.id].notas.length, 1);
  assert.equal(c[lopez.id].direccion, 'Calle Sol 9');
  assert.equal(c[lopez.id].geo, 'pendiente', 'dirección cambiada: hay que volver a ubicarla');
  assert.ok(c[diff.desaparecidos[0].id].borrado);
  assert.equal(Object.values(c).filter((x) => !x.borrado).length, 3);

  // Una tercera importación igual no propone nada
  const again = importAoa(v2, c).diff;
  assert.equal(again.nuevos.length, 0);
  assert.equal(again.cambiados.length, 0);
  assert.equal(again.desaparecidos.length, 0);
});

test('reimportar sin código empareja por nombre y dirección', () => {
  let { diff } = importAoa([['Cliente', 'Domicilio', 'Localidad'], ['Bar Pepe', 'C/ Mayor, 3', 'Getafe']]);
  const clients = applyImport({}, diff).clients;
  ({ diff } = importAoa([['Cliente', 'Domicilio', 'Localidad', 'Tel'], ['Bar Pepe', 'Calle Mayor 3', 'Getafe', '916']], clients));
  assert.equal(diff.nuevos.length, 0);
  assert.equal(diff.cambiados.length, 1);
  assert.deepEqual(diff.cambiados[0].changes.map((x) => x.field).sort(), ['direccion', 'telefono']);
});

test('un cliente borrado no vuelve a aparecer al reimportar', () => {
  let { diff } = importAoa([['Nombre', 'Dirección', 'Población'], ['A', 'Calle 1', 'Getafe']]);
  let clients = applyImport({}, diff).clients;
  const id = Object.keys(clients)[0];
  clients[id] = { ...clients[id], borrado: '2026-11-21T00:00:00Z' };
  ({ diff } = importAoa([['Nombre', 'Dirección', 'Población'], ['A', 'Calle 1', 'Getafe']], clients));
  assert.equal(diff.nuevos.length, 0);
  assert.equal(diff.enPapelera.length, 1);
});

test('exportar e importar el Excel de la app conserva el emparejamiento por ID', () => {
  const c = newClient({ nombre: 'Bar Pepe', direccion: 'Calle Mayor 3', poblacion: 'Getafe' });
  c.lat = 40.3; c.lng = -3.73; c.geo = 'exacta';
  c.notas = [{ id: 'n', fecha: '2026-11-01T10:00:00Z', texto: 'Hola' }];
  const buf = exportWorkbook([c], XLSX);
  const sheets = readWorkbook(buf, XLSX);
  const a = analyzeSheet(sheets[0]);
  assert.ok(a.mapping.appId !== undefined);
  assert.ok(a.mapping.lat !== undefined && a.mapping.lng !== undefined);
  const recs = buildRecords(sheets[0], a, a.mapping);
  assert.equal(recs[0].appId, c.id);
  assert.equal(recs[0].lat, 40.3);
  const d = diffImport({ [c.id]: c }, recs);
  assert.equal(d.nuevos.length, 0);
});

test('fusionar copias suma notas y gana el cambio más reciente', () => {
  const base = newClient({ nombre: 'A', telefono: '1' }, '2026-11-01T00:00:00Z');
  const movil = { ...base, telefono: '2', modificado: '2026-11-10T00:00:00Z', notas: [{ id: 'n1', fecha: '2026-11-10T00:00:00Z', texto: 'del móvil' }] };
  const pc = { ...base, observaciones: 'del pc', modificado: '2026-11-05T00:00:00Z', notas: [{ id: 'n2', fecha: '2026-11-05T00:00:00Z', texto: 'del pc' }] };
  const otro = newClient({ nombre: 'B' });
  const { clients, stats } = mergeClients({ [base.id]: pc }, { [base.id]: movil, [otro.id]: otro });
  assert.equal(clients[base.id].telefono, '2');
  assert.equal(clients[base.id].notas.length, 2);
  assert.equal(stats.nuevos, 1);
  assert.equal(stats.actualizados, 1);
});

test('orden de ruta óptimo (exacto y heurístico)', () => {
  // Puntos en línea: 0 (salida), luego 3, 1, 4, 2 desordenados
  const xs = [0, 2, 4, 1, 3, 5, 9, 7, 6, 8, 11, 10, 13, 12, 14];
  const cost = xs.map((a) => xs.map((b) => Math.abs(a - b)));
  const visits = xs.map((_, i) => i).slice(1, 5);
  const order = solveOrder(cost, visits, null);
  assert.deepEqual(order.map((i) => xs[i]), [1, 2, 3, 4]);
  const all = xs.map((_, i) => i).slice(1);
  const big = solveOrder(cost, all, null);
  assert.equal(pathCost(cost, big, null), 14);
  // Volviendo a la salida
  const rt = solveOrder(cost, visits, 0);
  assert.equal(pathCost(cost, rt, 0), 8);
});

test('optimizeOrder funciona sin conexión (estimación en línea recta)', async () => {
  const start = [40.4168, -3.7038];
  const stops = [
    { id: 'lejos', lat: 40.2, lng: -3.7 },
    { id: 'cerca', lat: 40.38, lng: -3.7 },
    { id: 'medio', lat: 40.3, lng: -3.7 },
  ];
  const failing = async () => { throw new Error('offline'); };
  const ids = await optimizeOrder(start, stops, null, failing);
  assert.deepEqual(ids, ['cerca', 'medio', 'lejos']);
});

test('interpreta respuestas de CartoCiudad y Nominatim', () => {
  const cc = parseCartoCiudad({ type: 'portal', lat: 40.30567, lng: -3.73149, tip_via: 'CALLE', address: 'MADRID', portalNumber: 10, postalCode: '28901', muni: 'Getafe' });
  assert.equal(cc.calidad, 'exacta');
  assert.equal(cc.label, 'CALLE MADRID 10, 28901, Getafe');
  assert.equal(parseCartoCiudad({ type: 'Municipio', lat: 40.3, lng: -3.7 }).calidad, 'pueblo');
  assert.equal(parseCartoCiudad({}), null);
  const nm = parseNominatim([{ lat: '40.3', lon: '-3.7', addresstype: 'road', display_name: 'x' }]);
  assert.equal(nm.calidad, 'calle');
  assert.equal(parseNominatim([]), null);
});

test('geocodeText prefiere el resultado exacto y descarta lo de fuera de Madrid', async () => {
  const deps = {
    cartoCiudad: async () => ({ lat: 41.6, lng: -4.7, calidad: 'exacta' }), // Valladolid: fuera
    nominatim: async () => ({ lat: 40.3, lng: -3.7, calidad: 'calle' }),
  };
  const r = await geocodeText('x', deps);
  assert.equal(r.lat, 40.3);
  await assert.rejects(geocodeText('x', { cartoCiudad: async () => { throw new Error(); }, nominatim: async () => { throw new Error(); } }));
});

test('enlaces de Google Maps', () => {
  assert.equal(googleNavigateUrl([40.1, -3.2]), 'https://www.google.com/maps/dir/?api=1&destination=40.100000,-3.200000&travelmode=driving&dir_action=navigate');
  const pts = Array.from({ length: 12 }, (_, i) => [40 + i / 100, -3.7]);
  const url = new URL(googleRouteUrl(pts));
  assert.equal(url.searchParams.get('waypoints').split('|').length, 9);
  assert.equal(url.searchParams.get('destination'), '40.090000,-3.700000');
});

test('Excel definitivo: mismas columnas y orden que el Excel del padre, y lo de la app al final', async () => {
  const { sheetColumns, buildSheetRows } = await import('../js/excel.js');
  const aoa = [
    ['Zona', 'Cliente', 'Teléfono', 'Dirección', 'Población', 'Comercial'],
    ['Sur', 'Bar Pepe', '916000000', 'Calle Mayor 3', 'Getafe', 'Juan'],
  ];
  const sheets = readWorkbook(workbook(aoa), XLSX);
  const a = analyzeSheet(sheets[0]);
  const recs = buildRecords(sheets[0], a, a.mapping);
  const clients = applyImport({}, diffImport({}, recs)).clients;
  const list = Object.values(clients);
  const layout = { headers: a.headers, mapping: a.mapping };
  const cols = sheetColumns(list, layout).map((c) => c.label);
  assert.deepEqual(cols, ['Zona', 'Cliente', 'Teléfono', 'Dirección', 'Población', 'Comercial']);
  const hoja = sheetFromImport(a.headers, a.mapping, 0, [], '2026-01-01T00:00:00Z');
  const { headers, rows } = buildSheetRows(list, hoja);
  assert.deepEqual(headers.slice(-3), ['Latitud', 'Longitud', 'ID de la app']);
  assert.deepEqual(rows[0].slice(0, 6), ['Sur', 'Bar Pepe', '916000000', 'Calle Mayor 3', 'Getafe', 'Juan']);
  // Al volver a cargar ese Excel, se reconoce todo y no hay cambios
  const buf = exportWorkbook(list, XLSX, hoja);
  const s2 = readWorkbook(buf, XLSX);
  const a2 = analyzeSheet(s2[0]);
  const d2 = diffImport(clients, buildRecords(s2[0], a2, a2.mapping));
  assert.equal(d2.nuevos.length, 0);
  assert.equal(d2.cambiados.length, 0);
});

// ---------- Casos de la segunda revisión ----------
import { reviewItems } from '../js/importer.js';
import { mergeSync } from '../js/syncCore.js';
import { touch } from '../js/model.js';

function imp(aoa, clients, decide = () => undefined, t) {
  const s = readWorkbook(workbook(aoa), XLSX)[0];
  const a = analyzeSheet(s);
  const diff = diffImport(clients, buildRecords(s, a, a.mapping));
  const decisions = new Map(diff.cambiados.map((ch) => [ch.id, decide(ch) || (ch.conflicto ? 'luego' : 'excel')]));
  return { diff, res: applyImport(clients, diff, { decisions }, t) };
}
const HX = ['Código', 'Nombre', 'Teléfono', 'Dirección', 'Población'];

test('lo pendiente de revisar no se pierde si el siguiente Excel cambia otro dato', () => {
  let cl = imp([HX, ['1', 'Bar', '600000001', 'Calle A 1', 'Getafe']], {}, undefined, '2026-01-01T00:00:00.000Z').res.clients;
  const id = Object.keys(cl)[0];
  cl = imp([HX, ['1', 'Bar', '600000002', 'Calle A 1', 'Getafe']], cl, () => 'luego', '2026-02-01T00:00:00.000Z').res.clients;
  cl = imp([HX, ['1', 'Bar', '600000002', 'Calle B 2', 'Getafe']], cl, undefined, '2026-03-01T00:00:00.000Z').res.clients;
  assert.equal(cl[id].direccion, 'Calle B 2');
  assert.deepEqual(reviewItems(cl[id]).map((x) => [x.field, x.despues]), [['telefono', '600000002']]);
});

test('Por revisar se limpia si el Excel vuelve al valor de la app', () => {
  let cl = imp([HX, ['1', 'Bar', '600000001', 'Calle A 1', 'Getafe']], {}, undefined, '2026-01-01T00:00:00.000Z').res.clients;
  const id = Object.keys(cl)[0];
  cl = imp([HX, ['1', 'Bar', '600000002', 'Calle A 1', 'Getafe']], cl, () => 'luego', '2026-02-01T00:00:00.000Z').res.clients;
  cl = imp([HX, ['1', 'Bar', '600000001', 'Calle A 1', 'Getafe']], cl, undefined, '2026-03-01T00:00:00.000Z').res.clients;
  assert.equal(reviewItems(cl[id]).length, 0);
  assert.equal(cl[id].revisar, undefined);
});

test('volver a cargar el Excel que saca la app no mete las visitas como datos (las notas del móvil, con la hoja escondida, en la Tarea 4)', () => {
  let cl = imp([['Nombre', 'Teléfono', 'Población'], ['Bar', '600000001', 'Getafe']], {}, undefined, '2026-01-01T00:00:00.000Z').res.clients;
  const id = Object.keys(cl)[0];
  cl[id] = { ...cl[id], visitas: [{ id: 'v1', fecha: '2026-02-02T10:00:00.000Z' }] };
  const out = exportWorkbook(Object.values(cl), XLSX, sheetFromImport(['Nombre', 'Teléfono', 'Población'], { nombre: 0, telefono: 1, poblacion: 2 }, 0, [], 'x'));
  const s = readWorkbook(new Uint8Array(out), XLSX)[0];
  const a = analyzeSheet(s);
  const diff = diffImport(cl, buildRecords(s, a, a.mapping));
  assert.equal(diff.cambiados.length, 0);
});

test('la foto del Excel de los clientes sin cambios no vuelve atrás al unir con el otro aparato', () => {
  const HH = ['Código', 'Nombre', 'Teléfono', 'Población'];
  let pc = imp([HH, ['1', 'Bar', '600000009', 'Getafe']], {}, undefined, '2026-01-01T00:00:00.000Z').res.clients;
  const id = Object.keys(pc)[0];
  const movil = { clients: JSON.parse(JSON.stringify(pc)), purgados: {} };
  movil.clients[id].telefono = '600000001';
  touch(movil.clients[id], ['telefono'], '2026-01-05T00:00:00.000Z');
  pc = mergeSync({ clients: pc, purgados: {} }, movil).clients;
  const r = imp([HH, ['1', 'Bar', '600000001', 'Getafe']], pc, undefined, '2026-02-01T00:00:00.000Z');
  const joined = mergeSync({ clients: r.res.clients, purgados: {} }, movil).clients[id];
  assert.equal(joined.excel.fields.telefono, '600000001');
});

test('ruta de otro día sin apuntar: se pregunta solo por lo que falta', () => {
  const clients = { a: { id: 'a' }, b: { id: 'b' }, c: { id: 'c', borrado: '2026-12-01T10:00:00Z' }, d: { id: 'd' } };
  const now = new Date(2026, 11, 5, 9, 30);
  const ayer = new Date(2026, 11, 4, 8, 0).toISOString();
  const r = { stops: ['a', 'b', 'c', 'd'], visited: ['d'], usada: ayer };
  assert.deepEqual(pendingPastRoute(r, clients, now), { usada: ayer, pending: ['a', 'b'] });
  // Hoy mismo, sin usar, o todo visitado: no se pregunta
  assert.equal(pendingPastRoute({ ...r, usada: new Date(2026, 11, 5, 7).toISOString() }, clients, now), null);
  assert.equal(pendingPastRoute({ ...r, usada: null }, clients, now), null);
  assert.equal(pendingPastRoute({ ...r, visited: ['a', 'b', 'd'] }, clients, now), null);
  assert.equal(pendingPastRoute({ stops: [], usada: ayer }, clients, now), null);
});

test('cómo se nombra el día de la ruta y a qué hora se apunta la visita', () => {
  const now = new Date(2026, 11, 5, 10);
  assert.equal(dayLabel(new Date(2026, 11, 4, 21).toISOString(), now), 'ayer');
  assert.equal(dayLabel(new Date(2026, 11, 3, 9).toISOString(), now), 'el jueves');
  assert.equal(dayLabel(new Date(2026, 10, 20, 9).toISOString(), now), 'el 20 de noviembre');
  const v = new Date(visitDateFor(new Date(2026, 11, 4, 23, 50).toISOString()));
  assert.equal(dayKey(v), '2026-12-04');
  assert.equal(v.getHours(), 12);
});

function cli(id, fields, t) {
  return touch({ id, nombre: id, telefono: '', notas: [], visitas: [], creado: t, modificado: t, ...fields }, [], t);
}

test('historial: qué cambió de una versión a otra', () => {
  const t0 = '2026-12-01T10:00:00.000Z';
  const a = { clients: { bar: cli('Bar', { telefono: '600' }, t0), tienda: cli('Tienda', {}, t0), viejo: cli('Viejo', {}, t0) } };
  const b = JSON.parse(JSON.stringify(a));
  b.clients.bar.telefono = '611';
  b.clients.bar.notas = [{ id: 'n1', fecha: t0, texto: 'llamar' }];
  b.clients.tienda.borrado = t0;
  delete b.clients.viejo;
  b.clients.nuevo = cli('Nuevo', {}, t0);
  const d = diffVersions(a, b);
  const by = Object.fromEntries(d.map((x) => [x.nombre, x.partes.join(', ')]));
  assert.equal(by.Bar, 'cambió teléfono, nota nueva');
  assert.equal(by.Tienda, 'a la papelera');
  assert.equal(by.Viejo, 'borrado del todo');
  assert.equal(by.Nuevo, 'cliente nuevo');
  assert.equal(deviceOf('Datos de Mis Clientes (móvil)'), 'móvil');
});

test('historial: volver atrás gana a lo que tengan los demás aparatos y no pierde clientes', () => {
  const t0 = '2026-12-01T10:00:00.000Z';
  const t1 = '2026-12-02T10:00:00.000Z';
  const now = '2026-12-03T10:00:00.000Z';
  const old = { bar: cli('bar', { telefono: '600' }, t0) };
  const current = JSON.parse(JSON.stringify(old));
  current.bar.telefono = '699';
  touch(current.bar, ['telefono'], t1);
  current.bar.notas = [{ id: 'n1', fecha: t1, texto: 'mal puesta' }];
  current.nuevo = cli('nuevo', {}, t1);
  const r = restoreClients(current, old, now);
  assert.equal(r.bar.telefono, '600');
  assert.ok(r.bar.notas[0].borrada, 'la nota puesta después se borra');
  assert.ok(r.nuevo.borrado, 'el cliente creado después va a la papelera');
  // Otro aparato que aún tiene lo de antes de volver atrás: al unir, gana la vuelta atrás
  const { clients } = mergeClients(current, r);
  assert.equal(clients.bar.telefono, '600');
  assert.ok(clients.bar.notas.find((n) => n.id === 'n1').borrada);
  assert.ok(clients.nuevo.borrado);
  // Un cliente vaciado después vuelve
  const r2 = restoreClients({}, old, now);
  assert.equal(r2.bar.telefono, '600');
});

test('Excel del territorio: se lee tal cual, sin cambiar sus datos', () => {
  const nota = 'Primera nota que se coló en la fila de cabeceras y es larga como una frase de verdad, enviar mail: x@y.es';
  const aoa = [
    [], [],
    [null, 'Account Name', 'Primary Address Line 1', 'Primary City', 'CP', 'Phone Number', 'Reference Field 1', 'TELÉFONO', nota],
    [2, 'ACME GESTION SL', 'CALLE FALSA 1', 'Madrid', '28003', '+34910000001', '', 912345678,
      'Hablar con el encargado por las mañanas, tiene impresora vieja y quiere presupuesto de renovación'],
    [3, 'OTRA EMPRESA SA', 'CL MAYOR 7', 'GETAFE', 28901, '', '', '911 11 11 11 y 917777777',
      'Muy amable, pide siempre factura electrónica y llama él cuando necesita tóner'],
    [4, 'SIN DIRECCION SL', '', '', '', '+34920000002', '', 'NO MADRID',
      'Local cerrado en agosto, volver en septiembre para hablar con el gerente y la contable'],
    [5, 'TERCERA SL', 'AVDA SOL 3', 'LEGANES', '28911', '', '', '915555555',
      'Tienen dos máquinas en planta baja y una en la primera planta, la mejor es la nueva'],
  ];
  const { a, records } = importAoa(aoa);
  assert.equal(a.headers[8], nota); // el título se guarda tal cual
  assert.deepEqual(
    { nombre: a.mapping.nombre, direccion: a.mapping.direccion, poblacion: a.mapping.poblacion, cp: a.mapping.cp,
      telefono: a.mapping.telefono, telefono2: a.mapping.telefono2, observaciones: a.mapping.observaciones, email: a.mapping.email },
    { nombre: 1, direccion: 2, poblacion: 3, cp: 4, telefono: 7, telefono2: 5, observaciones: 8, email: undefined });
  assert.equal(records.length, 4);
  assert.equal(records[1].fields.telefono, '911 11 11 11 y 917777777'); // la celda no se toca
  assert.equal(records[1].fields.telefono2, '');
  assert.equal(records[2].fields.telefono, 'NO MADRID');
  assert.equal(records[0].extra['Columna A'], '2'); // su numeración se guarda
  assert.equal(records[0].extra['Reference Field 1'], undefined);
});

test('teléfonos: números para llamar sin cambiar lo escrito', async () => {
  const { phoneOptions, callOptions, primaryPhone, telHref } = await import('../js/model.js');
  const nums = (t) => phoneOptions(t).map((o) => o.label ? `${o.number}|${o.label}` : o.number);
  assert.deepEqual(nums('911 87 83 93 y 917580785'), ['911878393', '917580785']);
  assert.deepEqual(nums('915349285 y Roberto 687313223'), ['915349285', '687313223|Roberto']);
  assert.deepEqual(nums('915340540 es MT Global y 916028611 es Terra'), ['915340540|MT Global', '916028611|Terra']);
  assert.deepEqual(nums('610216604 Raúl (Dueño) y 917987140'), ['610216604|Raúl (Dueño)', '917987140']);
  assert.deepEqual(nums('Alberto 605165614 y Roberto 692669984'), ['605165614|Alberto', '692669984|Roberto']);
  assert.deepEqual(nums('915213198, 915220009'), ['915213198', '915220009']);
  assert.deepEqual(nums('+34910810870'), ['910810870']);
  assert.deepEqual(nums('912825353'), ['912825353']);
  for (const t of ['NO MADRID', 'BURGOS', 'NO HAY TELF', 'NO SALE', '6389625517', '9773900', '']) assert.deepEqual(nums(t), []);
  assert.equal(telHref('915349285 y Roberto 687313223'), 'tel:915349285');
  // Sin número en su columna TELÉFONO, «Llamar» usa el de la otra
  assert.equal(primaryPhone({ telefono: 'NO MADRID', telefono2: '+34914117911' }), '914117911');
  assert.equal(callOptions({ telefono: '912345678', telefono2: '+34912345678' }).length, 1);
});

test('búsqueda en el mapa: sin piso ni letra, y poblaciones abreviadas', async () => {
  const { expandAddress, expandTown, geocodeQuery } = await import('../js/model.js');
  assert.equal(expandAddress('CALLE JOSE ABASCAL, 44 - 4º '), 'Calle JOSE ABASCAL 44');
  assert.equal(expandAddress('CL GENERAL MARGALLO Nº 9 4 3º 16'), 'Calle GENERAL MARGALLO 9');
  assert.equal(expandAddress('Calle LOPEZ DE HOYOS 9 1º IZDA'), 'Calle LOPEZ DE HOYOS 9');
  assert.equal(expandAddress('CL RIOS ROSAS 44   7 B'), 'Calle RIOS ROSAS 44');
  assert.equal(expandAddress('CALLE 25 DE JULIO 3'), 'Calle 25 DE JULIO 3');
  assert.equal(expandAddress('C/ Avda de los Castillos, 1032'), 'Avenida de los Castillos 1032');
  assert.equal(expandTown('S. SEBASTIAN DE LOS REYES'), 'San SEBASTIAN DE LOS REYES');
  assert.equal(expandTown('VILLAVERDE'), 'VILLAVERDE, Madrid');
  // lo guardado no cambia: solo lo que se le pregunta al buscador
  const c = { direccion: 'CALLE JOSE ABASCAL, 44 - 4º ', cp: '28003', poblacion: 'S. Fernando de Henares' };
  assert.equal(geocodeQuery(c), 'Calle JOSE ABASCAL 44, San Fernando de Henares'); // sin código postal
  assert.equal(c.direccion, 'CALLE JOSE ABASCAL, 44 - 4º ');
});

test('búsqueda en el mapa: polígonos, paréntesis y abreviaturas al principio', async () => {
  const { expandAddress } = await import('../js/model.js');
  assert.equal(expandAddress('PZ MARQUES DE SALAMANCA 3'), 'Plaza MARQUES DE SALAMANCA 3');
  assert.equal(expandAddress('CL DEL COBALTO PL SUR 21'), 'Calle DEL COBALTO 21');
  assert.equal(expandAddress('CL DE LOS MANZANOS (PL LA HOYA) 36'), 'Calle DE LOS MANZANOS 36');
  assert.equal(expandAddress('PQ TECNOLOGICO DE MADRID CL EINSTEIN'), 'Calle EINSTEIN');
  assert.equal(expandAddress('AV DE LOS PIRINEOS 7 NV 13'), 'Avenida DE LOS PIRINEOS 7');
  assert.equal(expandAddress('PS CASTELLANA 127'), 'Paseo CASTELLANA 127');
});

test('buscar un cliente: sin portal, la calle; sin calle, el pueblo', async () => {
  const { geocodeClient } = await import('../js/geocode.js');
  const asked = [];
  const pt = (calidad, muni = '') => ({ lat: 40.4, lng: -3.7, calidad, label: '', muni });
  const deps = (answers) => ({
    cartoCiudad: async (q) => { asked.push(q); return answers[q] || null; },
    nominatim: async () => null,
  });
  assert.equal((await geocodeClient({ direccion: 'CL MAYOR 5', cp: '28013', poblacion: '' }, deps({ 'Calle MAYOR 5, Madrid': pt('exacta') }))).calidad, 'exacta');
  assert.equal(asked[0], 'Calle MAYOR 5, Madrid'); // nunca con el código postal
  asked.length = 0;
  const r = await geocodeClient({ direccion: 'CL FALSA 99', poblacion: 'GETAFE' }, deps({ 'Calle FALSA, GETAFE': pt('calle') }));
  assert.equal(r.calidad, 'calle');
  const r2 = await geocodeClient({ direccion: 'XX', poblacion: 'PINTO' }, deps({ PINTO: pt('pueblo') }));
  assert.equal(r2.calidad, 'pueblo');
  // Solo código postal de fuera de la capital: se averigua el pueblo
  const r3 = await geocodeClient({ direccion: 'CL REAL 2', cp: '28914' }, deps({ 28914: pt('pueblo', 'Leganés'), 'Calle REAL 2, Leganés': pt('exacta') }));
  assert.equal(r3.calidad, 'exacta');
});

test('buscar un cliente: se descarta otra calle parecida o la misma en otro pueblo', async () => {
  const { sameStreet, sameTown, geocodeClient } = await import('../js/geocode.js');
  assert.equal(sameStreet('Calle CAPITAN HAYA', 'CAPITAN BLANCO ARGIBAY'), false);
  assert.equal(sameStreet('Calle DE LA MALVARROSA', 'PEPE COLMENAR'), false);
  assert.equal(sameStreet('Calle CAPITAN HAYA', 'CAPITAN DE LA GANDARA'), false);
  assert.equal(sameStreet('Calle GALILEO', 'GALILEO GALILEI'), true);
  assert.equal(sameStreet('Calle MANUEL TOBAR', 'MANUEL TOVAR'), true);
  assert.equal(sameStreet('Avenida DE LOS REYES', 'REYES (DE LOS)'), true);
  assert.equal(sameStreet('Lagunadel Marquesado', 'LAGUNA DEL MARQUESADO'), true);
  assert.equal(sameStreet('Avenida Carlos Saiz', 'CARLOS SAINZ (DE)'), true);
  assert.equal(sameStreet('PZ MANUEL GOMEZMORENO', 'MANUEL GOMEZ-MORENO'), true);
  assert.equal(sameTown('San SEBASTIAN DE LOS REYES', 'San Sebastián de los Reyes'), true);
  assert.equal(sameTown('VILLAVERDE, Madrid', 'Madrid'), true);
  assert.equal(sameTown('Madrid', 'Arroyomolinos'), false);
  const pt = (calidad, street, muni) => ({ lat: 40.4, lng: -3.7, calidad, label: '', street, muni });
  const deps = (answers) => ({ cartoCiudad: async (q) => answers[q] || null, nominatim: async () => null });
  const r = await geocodeClient({ direccion: 'CL CAPITAN HAYA 9', poblacion: 'Madrid' }, deps({
    'Calle CAPITAN HAYA 9, Madrid': pt('exacta', 'CAPITAN BLANCO ARGIBAY', 'Madrid'),
    'Calle CAPITAN HAYA, Madrid': pt('calle', 'CAPITAN HAYA', 'Madrid'),
  }));
  assert.equal(r.calidad, 'calle'); // la buena, aunque sin portal
});

// ---------- Definición de la hoja ----------

const HEADERS_T = ['Columna A', 'Account Name', 'Dirección', 'CP', 'Población', 'TELÉFONO', 'Cliente nº', 'Nº', 'Nada: pero creo que es perro de presa'];
const MAP_T = { nombre: 1, direccion: 2, cp: 3, poblacion: 4, telefono: 5, codigo: 6, numero: 7, observaciones: 8 };

test('sheetFromImport: una columna por cabecera, en su orden', () => {
  const h = sheetFromImport(HEADERS_T, MAP_T, 1, [10, 20], '2026-12-12T10:00:00.000Z');
  assert.equal(h.cols.length, 8); // «Nº» va dentro de la dirección y no es columna
  assert.equal(h.cols[0].title, '');
  assert.equal(h.cols[0].id, 'Columna A');
  assert.equal(h.cols[0].key, 'extra:Columna A');
  assert.deepEqual(h.cols.slice(1, 3).map((c) => [c.id, c.key]), [['Account Name', 'nombre'], ['Dirección', 'direccion']]);
  assert.equal(h.cols[7].key, 'observaciones');
  assert.equal(notesColumn(h).title, 'Nada: pero creo que es perro de presa');
  assert.equal(h.topRows, 1);
  assert.deepEqual(h.widths, [10, 20]);
  assert.equal(h.mod, '2026-12-12T10:00:00.000Z');
});

test('hoja: renombrar, quitar y añadir columnas', () => {
  const h0 = sheetFromImport(HEADERS_T, MAP_T, 0, [], '2026-01-01T00:00:00.000Z');
  const h1 = renameColumn(h0, 'Account Name', 'Cliente', '2026-01-02T00:00:00.000Z');
  assert.equal(h1.cols[1].title, 'Cliente');
  assert.equal(h1.cols[1].id, 'Account Name');
  assert.equal(h1.cols[1].key, 'nombre');
  assert.equal(h1.mod, '2026-01-02T00:00:00.000Z');
  assert.equal(h0.cols[1].title, 'Account Name'); // no toca la anterior
  const h2 = removeColumn(h1, 'CP', '2026-01-03T00:00:00.000Z');
  assert.equal(h2.cols.length, h1.cols.length - 1);
  assert.ok(!h2.cols.some((c) => c.id === 'CP'));
  const { hoja: h3, col } = addColumn(h2, 'Zona', 'Dirección', '2026-01-04T00:00:00.000Z');
  assert.equal(col.title, 'Zona');
  assert.equal(col.key, 'extra:' + col.id);
  assert.equal(h3.cols[h3.cols.findIndex((c) => c.id === 'Dirección') + 1].id, col.id);
  const { hoja: h4 } = addColumn(h3, 'Fin', null, '2026-01-05T00:00:00.000Z');
  assert.equal(h4.cols[h4.cols.length - 1].title, 'Fin');
});

test('mergeSheet: gana la más nueva', () => {
  const a = sheetFromImport(['A'], {}, 0, [], '2026-01-01T00:00:00.000Z');
  const b = renameColumn(a, 'A', 'B', '2026-01-02T00:00:00.000Z');
  assert.equal(mergeSheet(a, b), b);
  assert.equal(mergeSheet(b, a), b);
  assert.equal(mergeSheet(null, a), a);
  assert.equal(mergeSheet(a, undefined), a);
  assert.equal(mergeSheet(null, null), null);
});

test('cellValue y cellPatch leen y escriben campos y columnas propias', () => {
  const h = sheetFromImport(HEADERS_T, MAP_T, 0, [], '2026-01-01T00:00:00.000Z');
  const c = { nombre: 'Ana', extra: { 'Columna A': 'x' } };
  assert.equal(cellValue(c, h.cols[1]), 'Ana');
  assert.equal(cellValue(c, h.cols[0]), 'x');
  assert.equal(cellValue(c, h.cols[2]), '');
  assert.deepEqual(cellPatch(c, h.cols[1], 'Bea'), { nombre: 'Bea' });
  assert.deepEqual(cellPatch(c, h.cols[0], 'y'), { extra: { 'Columna A': 'y' } });
});

test('sheetFromImport no incluye las columnas que escribió la app', () => {
  const h = sheetFromImport(['Nombre', 'Mis notas', 'Última visita', 'ID de la app'], { nombre: 0, appId: 3 }, 0, [], '2026-01-01T00:00:00.000Z');
  assert.deepEqual(h.cols.map((c) => c.id), ['Nombre']);
});

test('sheetFromMeta monta la hoja de una instalación anterior', () => {
  assert.equal(sheetFromMeta({ importHeaders: null, importMapping: null }, 'x'), null);
  assert.equal(sheetFromMeta({ importHeaders: ['A'] }, 'x'), null);
  const h = sheetFromMeta({ importHeaders: HEADERS_T, importMapping: MAP_T, lastImport: '2026-03-01T00:00:00.000Z' }, 'ahora');
  assert.equal(h.cols.length, 8);
  assert.equal(h.topRows, 0);
  assert.deepEqual(h.widths, []);
  assert.equal(h.mod, '2026-03-01T00:00:00.000Z');
  assert.equal(sheetFromMeta({ importHeaders: ['A'], importMapping: {} }, 'ahora').mod, 'ahora');
});

// ---- Notas del móvil unidas a su columna de notas ----
import { joinNotes, splitNotes } from '../js/notesColumn.js';

const nn = (id, texto, fecha, extra = {}) => ({ id, texto, fecha, ...extra });

test('joinNotes: base + nota con punto, sin fecha', () => {
  assert.equal(joinNotes('Tienen 2 Kyocera', [nn('a', 'Llamar en enero', '2026-01-01')]), 'Tienen 2 Kyocera. Llamar en enero');
});
test('joinNotes: base que ya acaba en puntuación usa espacio', () => {
  for (const e of ['.', '!', '?', '…']) assert.equal(joinNotes('Hola' + e, [nn('a', 'x', '1')]), 'Hola' + e + ' x');
});
test('joinNotes: base vacía, orden por fecha, borradas fuera y texto recortado', () => {
  const ns = [nn('b', ' segunda ', '2026-02-01'), nn('a', 'primera', '2026-01-01'), nn('c', 'no', '2026-03-01', { borrada: true })];
  assert.equal(joinNotes('', ns), 'primera. segunda');
  assert.equal(joinNotes('  ', ns), 'primera. segunda');
  assert.equal(joinNotes('Base', []), 'Base');
  assert.equal(joinNotes('Base', undefined), 'Base');
});
test('splitNotes: ida y vuelta', () => {
  const ns = [nn('a', 'Llamar en enero', '1'), nn('b', 'Ya pagó.', '2'), nn('c', 'Otra', '3')];
  for (const b of ['Tienen 2 Kyocera', '', 'Cierra en agosto?']) {
    const r = splitNotes(joinNotes(b, ns), ns);
    assert.deepEqual(r, { base: b, borrar: [] });
  }
});
test('splitNotes: nota del medio editada en la celda no se duplica', () => {
  const ns = [nn('a', 'uno', '1'), nn('b', 'dos', '2'), nn('c', 'tres', '3')];
  const r = splitNotes('Base. uno. dos cambiado. tres', ns);
  assert.equal(r.base, 'Base. uno. dos cambiado');
  assert.deepEqual(r.borrar.sort(), ['a', 'b']);
});
test('splitNotes: última nota borrada de la celda va a borrar', () => {
  const ns = [nn('a', 'uno', '1'), nn('b', 'dos', '2')];
  const r = splitNotes('Base. uno', ns);
  assert.equal(r.base, 'Base. uno'); // su texto sigue en la celda: ya es parte de la base
  assert.deepEqual(r.borrar.sort(), ['a', 'b']);
});
test('splitNotes: borradas ignoradas, sin notas, espacios finales', () => {
  assert.deepEqual(splitNotes('Base  ', []), { base: 'Base', borrar: [] });
  const ns = [nn('a', 'uno', '1'), nn('z', 'zzz', '2', { borrada: true })];
  assert.deepEqual(splitNotes('Base. uno ', ns), { base: 'Base', borrar: [] });
});
test('splitNotes con prevBase: «Foo» y «Foo.» vuelven exactos', () => {
  const ns = [nn('a', 'uno', '1'), nn('b', 'dos', '2')];
  for (const b of ['Foo', 'Foo.', 'Foo!', '']) {
    assert.deepEqual(splitNotes(joinNotes(b, ns), ns, b), { base: b, borrar: [] });
  }
  assert.equal(splitNotes(joinNotes('Foo.', ns), ns).base, 'Foo');
  assert.equal(splitNotes('Otra cosa. uno', [nn('a', 'uno', '1')], 'Foo.').base, 'Otra cosa');
});
test('splitNotes con prevBase: puntos suspensivos, dos puntos y espacio+punto vuelven exactos', () => {
  const ns = [nn('a', 'uno', '1'), nn('b', 'dos', '2')];
  for (const b of ['etc...', 'Foo..', 'x .', 'Foo', 'Foo.']) {
    assert.deepEqual(splitNotes(joinNotes(b, ns), ns, b), { base: b, borrar: [] });
    assert.deepEqual(splitNotes(joinNotes(b, ns.slice(0, 1)), ns.slice(0, 1), b), { base: b, borrar: [] });
  }
});

// ---------- Descargar el Excel con su forma ----------
const LONG = 'Nada: pero creo que es perro de presa y mejor no entrar sin avisar al dueño antes';
const TERR = [
  [], [],
  ['', 'Account Name', 'Primary Address Line 1', 'Primary City', 'CP', 'Phone Number', 'Reference Field 1', 'TELÉFONO', LONG],
  [2, 'Bar Luis', 'Calle Sol 4', 'Getafe', '28901', '916000002', '', '600000002', 'Abre tarde, llamar antes de ir porque cierra a mediodía y el dueño no siempre está'],
  [1, 'Ferretería Ana', 'Calle Luna 7', 'Leganés', '28911', '916000001', '', '', 'Cliente de toda la vida, pide siempre lo mismo cada mes y no hace falta insistir'],
  [3, 'Taller Paco', 'Av. Madrid 10', 'Fuenlabrada', '28940', '', '', '611111111', 'Mejor por la mañana, siempre pregunta por el encargado y paga al contado en el momento'],
];

function territorio() {
  const ws0 = XLSX.utils.aoa_to_sheet(TERR);
  ws0['!ref'] = 'A1:I6'; // como en su fichero: la hoja empieza en A1 con dos filas vacías
  const wb0 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb0, ws0, 'Hoja1');
  const s = readWorkbook(XLSX.write(wb0, { bookType: 'xlsx', type: 'array' }), XLSX)[0];
  const a = analyzeSheet(s);
  const clients = applyImport({}, diffImport({}, buildRecords(s, a, a.mapping)), {}).clients;
  const hoja = sheetFromImport(a.headers, a.mapping, a.headerIdx, [], '2026-12-01T00:00:00Z');
  return { s, a, clients, hoja };
}

test('el Excel descargado conserva la forma del suyo: filas de arriba, columnas, orden y celdas', () => {
  const { a, clients, hoja } = territorio();
  assert.equal(hoja.topRows, 2);
  const list = Object.values(clients);
  const buf = exportWorkbook(list, XLSX, hoja, '2026-12-02T10:00:00Z', 'Territorio');
  const wb = XLSX.read(buf, { type: 'array', cellStyles: true });
  assert.equal(wb.SheetNames[0], 'Territorio');
  const ws = wb.Sheets.Territorio;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
  assert.ok(rows[0].every((v) => v === '') && rows[1].every((v) => v === ''));
  assert.deepEqual(rows[2].slice(0, 9), ['', 'Account Name', 'Primary Address Line 1', 'Primary City', 'CP', 'Phone Number', 'Reference Field 1', 'TELÉFONO', LONG]);
  // por el número de la primera columna: 1, 2, 3
  assert.deepEqual(rows.slice(3).map((r) => r[1]), ['Ferretería Ana', 'Bar Luis', 'Taller Paco']);
  assert.deepEqual(rows.slice(3).map((r) => r[0]), [1, 2, 3]);
  assert.deepEqual(rows[4].slice(0, 9), [2, 'Bar Luis', 'Calle Sol 4', 'Getafe', '28901', '916000002', '', '600000002', 'Abre tarde, llamar antes de ir porque cierra a mediodía y el dueño no siempre está']);
  assert.equal(a.headers.length, 9);
  // lo escondido, al final
  assert.deepEqual(rows[2].slice(9), ['Latitud', 'Longitud', 'ID de la app']);
  assert.deepEqual([9, 10, 11].map((i) => !!ws['!cols'][i].hidden), [true, true, true]);
  assert.deepEqual([0, 1, 8].map((i) => !!ws['!cols'][i].hidden), [false, false, false]);
  assert.equal(ws['!autofilter'].ref, 'A3:L6');
  // no hay «Mis notas» ni «Última visita»
  assert.ok(!rows[2].some((t) => ['Mis notas', 'Última visita'].includes(t)));
});

test('la hoja _base va muy escondida con una fila por cliente', () => {
  const { clients, hoja } = territorio();
  const buf = exportWorkbook(Object.values(clients), XLSX, hoja, '2026-12-02T10:00:00Z', 'Territorio');
  const wb = XLSX.read(buf, { type: 'array' });
  const i = wb.SheetNames.indexOf('_base');
  assert.ok(i > 0);
  assert.equal(wb.Workbook.Sheets[i].Hidden, 2);
  assert.ok(!wb.Workbook.Sheets[0].Hidden);
  const base = XLSX.utils.sheet_to_json(wb.Sheets._base, { header: 1, raw: true, defval: '' });
  assert.deepEqual(base[0].slice(0, 2), ['mis-clientes-base', '2026-12-02T10:00:00Z']);
  assert.deepEqual(base[1].slice(0, 1 + hoja.cols.length), ['id', ...hoja.cols.map((c) => c.id)]);
  assert.equal(base.length, 2 + 3);
  const luis = Object.values(clients).find((c) => c.nombre === 'Bar Luis');
  const fila = base.find((r) => r[0] === luis.id);
  assert.equal(fila[1], 2);
  assert.equal(fila[2], 'Bar Luis');
});

test('una nota del móvil sale al final de su columna de notas, sin fecha; borradas no salen', () => {
  const { clients, hoja } = territorio();
  const luis = Object.values(clients).find((c) => c.nombre === 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-01T10:00:00Z', texto: 'Pedir catálogo' }, { id: 'n2', fecha: '2026-12-02T10:00:00Z', texto: 'vieja', borrada: true }];
  const taller = Object.values(clients).find((c) => c.nombre === 'Taller Paco');
  taller.borrado = '2026-12-03T00:00:00Z';
  const buf = exportWorkbook(Object.values(clients), XLSX, hoja, 'x', 'T');
  const rows = XLSX.utils.sheet_to_json(XLSX.read(buf, { type: 'array' }).Sheets.T, { header: 1, raw: true, defval: '', blankrows: true });
  assert.equal(rows.length, 3 + 2);
  const r = rows.find((x) => x[1] === 'Bar Luis');
  assert.equal(r[8], 'Abre tarde, llamar antes de ir porque cierra a mediodía y el dueño no siempre está. Pedir catálogo');
});

test('sin hoja se usan las columnas de siempre', () => {
  const c = newClient({ nombre: 'Bar Pepe', telefono: '600000000', observaciones: 'Hola' });
  const wb = XLSX.read(exportWorkbook([c], XLSX), { type: 'array' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets.Hoja1, { header: 1, raw: true, defval: '' });
  assert.ok(rows[0].includes('Nombre') && rows[0].includes('Notas'));
  assert.equal(rows[1][rows[0].indexOf('Notas')], 'Hola');
});

test('la celda de notas sin notas del móvil sale idéntica, también con espacios al final', () => {
  const { clients, hoja } = territorio();
  const ana = Object.values(clients).find((c) => c.nombre === 'Ferretería Ana');
  const orig = 'Cliente de toda la vida, pide siempre lo mismo cada mes y no hace falta insistir ';
  ana.observaciones = orig;
  const buf = exportWorkbook(Object.values(clients), XLSX, hoja, 'x', 'T');
  const rows = XLSX.utils.sheet_to_json(XLSX.read(buf, { type: 'array' }).Sheets.T, { header: 1, raw: true, defval: '', blankrows: true });
  assert.equal(rows.find((x) => x[1] === 'Ferretería Ana')[8], orig);
});

test('sin columna de notas en su Excel, las notas del móvil van en una columna «Notas»; sin notas no se añade', () => {
  const s = readWorkbook(workbook([['Nombre', 'Teléfono'], ['Bar', '600000001']]), XLSX)[0];
  const a = analyzeSheet(s);
  const clients = applyImport({}, diffImport({}, buildRecords(s, a, a.mapping)), {}).clients;
  const hoja = sheetFromImport(a.headers, a.mapping, 0, [], 'x');
  assert.equal(notesColumn(hoja), null);
  const leer = (buf) => {
    const wb = XLSX.read(buf, { type: 'array' });
    return [XLSX.utils.sheet_to_json(wb.Sheets.Hoja1, { header: 1, defval: '' }), XLSX.utils.sheet_to_json(wb.Sheets._base, { header: 1, defval: '' })];
  };
  let [rows, base] = leer(exportWorkbook(Object.values(clients), XLSX, hoja, 'x'));
  assert.deepEqual(rows[0], ['Nombre', 'Teléfono', 'Latitud', 'Longitud', 'ID de la app']);
  const c = Object.values(clients)[0];
  c.notas = [{ id: 'n', fecha: '2026-12-01T10:00:00Z', texto: 'Llamar el lunes' }];
  [rows, base] = leer(exportWorkbook(Object.values(clients), XLSX, hoja, 'x'));
  assert.deepEqual(rows[0], ['Nombre', 'Teléfono', 'Notas', 'Latitud', 'Longitud', 'ID de la app']);
  assert.equal(rows[1][2], 'Llamar el lunes');
  assert.deepEqual(base[1].slice(0, 4), ['id', 'Nombre', 'Teléfono', 'notas-app']);
  assert.equal(base[2][3], 'Llamar el lunes');
});

// ---------- Avisos (informes de errores para Samuel) ----------
import { makeAviso, mergeAvisos, MAX_AVISOS, MAX_DETALLES } from '../js/avisos.js';

test('makeAviso: campos, aparato y detalles pequeños intactos', () => {
  const a = makeAviso({ tipo: 'excel', mensaje: 'Falta la columna del nombre', detalles: { titulos: ['A', 'B'], filas: [3] } }, '2026-12-16T10:00:00.000Z', 'ordenador');
  assert.ok(a.id);
  assert.equal(a.fecha, '2026-12-16T10:00:00.000Z');
  assert.equal(a.tipo, 'excel');
  assert.equal(a.aparato, 'ordenador');
  assert.deepEqual(a.detalles, { titulos: ['A', 'B'], filas: [3] });
});

test('makeAviso: recorta detalles de más de 50 KB y sigue siendo JSON', () => {
  const a = makeAviso({ tipo: 'excel', mensaje: 'x', detalles: { filas: 'ñ'.repeat(200000) } }, '2026-12-16T10:00:00.000Z');
  assert.equal(a.detalles.recortado, true);
  assert.ok(new TextEncoder().encode(JSON.stringify(a.detalles)).length <= MAX_DETALLES);
  assert.ok(a.detalles.bytesOriginales > MAX_DETALLES);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});

test('mergeAvisos: une sin duplicar, ordena por fecha y se queda con los 50 últimos', () => {
  const mk = (i) => ({ id: 'i' + i, fecha: new Date(2026, 0, 1, 0, i).toISOString(), tipo: 't', mensaje: 'm', detalles: {}, aparato: 'móvil' });
  const a = Array.from({ length: 40 }, (_, i) => mk(i));
  const b = Array.from({ length: 40 }, (_, i) => mk(i + 20)); // 20..59, 20 repetidos
  const m = mergeAvisos(a, b);
  assert.equal(m.length, MAX_AVISOS);
  assert.equal(m[0].id, 'i10');
  assert.equal(m[49].id, 'i59');
  assert.deepEqual(mergeAvisos(m, a).map((x) => x.id), m.map((x) => x.id));
  assert.deepEqual(mergeAvisos(undefined, null), []);
});
