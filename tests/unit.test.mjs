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
import { letterOf, groupByLetter, LETRAS, groupByDay } from '../js/letters.js';
import { sheetFromImport, sheetFromMeta, addColumn, renameColumn, removeColumn, notesColumn, mergeSheet, cellValue, cellPatch, fichaExtras, notesTitleMigrated } from '../js/sheet.js';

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

  // Subir un Excel nunca borra un cliente (aunque se pida, como hacía la pantalla antigua)
  const res = applyImport(clients, diff, { removeMissing: new Set([diff.desaparecidos[0].id]) });
  const c = res.clients;
  assert.equal(c[pepe.id].telefono, '600000000');
  assert.equal(c[pepe.id].notas.length, 1);
  assert.equal(c[lopez.id].direccion, 'Calle Sol 9');
  assert.equal(c[lopez.id].geo, 'pendiente', 'dirección cambiada: hay que volver a ubicarla');
  assert.ok(!c[diff.desaparecidos[0].id].borrado);
  assert.equal(Object.values(c).filter((x) => !x.borrado).length, 4);

  // Una tercera importación igual no propone nada (el que falta sigue faltando y se queda)
  const again = importAoa(v2, c).diff;
  assert.equal(again.nuevos.length, 0);
  assert.equal(again.cambiados.length, 0);
  assert.equal(again.desaparecidos.length, 1);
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
  const { visibleSheet, buildSheetRows } = await import('../js/excel.js');
  const aoa = [
    ['Zona', 'Cliente', 'Teléfono', 'Dirección', 'Población', 'Comercial'],
    ['Sur', 'Bar Pepe', '916000000', 'Calle Mayor 3', 'Getafe', 'Juan'],
  ];
  const sheets = readWorkbook(workbook(aoa), XLSX);
  const a = analyzeSheet(sheets[0]);
  const recs = buildRecords(sheets[0], a, a.mapping);
  const clients = applyImport({}, diffImport({}, recs)).clients;
  const list = Object.values(clients);
  const hoja = sheetFromImport(a.headers, a.mapping, 0, [], '2026-01-01T00:00:00Z');
  const cols = visibleSheet(list, hoja).cols.map((c) => c.title);
  assert.deepEqual(cols, ['Zona', 'Cliente', 'Teléfono', 'Dirección', 'Población', 'Comercial']);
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

test('volver a cargar el Excel que saca la app no mete las notas ni las visitas como datos ni duplica nada', () => {
  let cl = imp([['Nombre', 'Teléfono', 'Población'], ['Bar', '600000001', 'Getafe']], {}, undefined, '2026-01-01T00:00:00.000Z').res.clients;
  const id = Object.keys(cl)[0];
  cl[id] = { ...cl[id], notas: [{ id: 'n1', fecha: '2026-02-01T10:00:00.000Z', texto: 'pedido jueves' }], visitas: [{ id: 'v1', fecha: '2026-02-02T10:00:00.000Z' }] };
  const hoja = sheetFromImport(['Nombre', 'Teléfono', 'Población'], { nombre: 0, telefono: 1, poblacion: 2 }, 0, [], 'x');
  const out = exportWorkbook(Object.values(cl), XLSX, hoja);
  // Leído sin la hoja escondida: sus filas llevan el ID de la app, así que las notas se reconocen
  const s = readWorkbook(new Uint8Array(out), XLSX)[0];
  const a = analyzeSheet(s);
  const diff = diffImport(cl, buildRecords(s, a, a.mapping));
  assert.equal(diff.cambiados.length, 0);
  // Por el camino de la subida (hoja escondida y notas separadas): nada cambia ni se duplica
  const plan = planUpload({ data: new Uint8Array(out), XLSX }, { clients: cl, hoja, now: '2026-03-01T00:00:00.000Z' });
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(plan.resumen.nuevos, 0);
  const res = applyUpload(cl, plan, '2026-03-01T00:00:00.000Z');
  assert.equal(Object.keys(res.clients).length, 1);
  assert.deepEqual(res.clients[id].notas.map((n) => [n.id, !!n.borrada]), [['n1', false]]);
  assert.equal(res.clients[id].observaciones, '');
  assert.equal(res.clients[id].visitas.length, 1);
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
  assert.equal(notesColumn(h).title, 'Observaciones', 'una frase de título pasa a «Observaciones»');
  assert.equal(notesColumn(h).id, 'Nada: pero creo que es perro de presa', 'y su id sigue siendo la cabecera de su Excel');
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
const OBSERV = 'Observaciones'; // como se llama en la app (y en el Excel descargado) su columna de notas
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
  assert.deepEqual(rows[2].slice(0, 9), ['', 'Account Name', 'Primary Address Line 1', 'Primary City', 'CP', 'Phone Number', 'Reference Field 1', 'TELÉFONO', OBSERV]);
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

// ---------- Subir un Excel, aunque sea viejo (Tarea 4) ----------
import { visibleOptionalFields } from '../js/sheet.js';
import { planUpload, applyUpload, uploadAviso, FRASE_PARADA } from '../js/uploadPlan.js';
import { decideReview } from '../js/review.js';
import { applyChanges } from '../js/importer.js';
import { groupKeys } from '../js/model.js';

const D1 = '2026-12-01T09:00:00.000Z'; // primera carga
const D2 = '2026-12-02T09:00:00.000Z'; // descarga del Excel
const D3 = '2026-12-03T09:00:00.000Z'; // cambio en la app
const D4 = '2026-12-04T09:00:00.000Z'; // subida
const D5 = '2026-12-05T09:00:00.000Z';
const D6 = '2026-12-06T09:00:00.000Z';
const D7 = '2026-12-07T09:00:00.000Z';

const planDe = (buf, st, now = D4, ctx = {}) => planUpload({ data: new Uint8Array(buf), XLSX }, { clients: st.clients, hoja: st.hoja, now, ...ctx });

function subir(buf, st, now = D4) {
  const plan = planDe(buf, st, now);
  assert.equal(plan.parar, null, JSON.stringify(plan.parar));
  const res = applyUpload(st.clients, plan, now);
  assert.equal(res.ok, true, JSON.stringify(res.parar));
  return { plan, res, st: { clients: res.clients, hoja: res.hoja || st.hoja } };
}

function libro(aoa, ref = null, name = 'Hoja1') {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (ref) ws['!ref'] = ref;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, name);
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}

const primeraCarga = (aoa, ref = null) => subir(libro(aoa, ref), { clients: {}, hoja: null }, D1).st;
const primeraTerr = () => primeraCarga(TERR, 'A1:I6');
const porNombre = (clients, n) => Object.values(clients).find((c) => c.nombre === n && !c.borrado);
const descargar = (st, t = D2) => exportWorkbook(Object.values(st.clients), XLSX, st.hoja, t, 'Territorio');

// Lo que hace la tabla al escribir en una celda: el dato y su fecha
function cambiarEnApp(c, patch, t = D3) {
  for (const [k, v] of Object.entries(patch)) {
    if (k.startsWith('extra:')) c.extra = { ...(c.extra || {}), [k.slice(6)]: v };
    else c[k] = v;
  }
  touch(c, Object.keys(patch), t);
}

// Lo que hace su padre en Excel: cambiar una celda (fila por el nombre, columna por el título)
function editarCelda(buf, titulo, nombre, valor) {
  const wb = XLSX.read(buf, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
  const hr = rows.findIndex((r) => r.includes(titulo));
  const c = rows[hr].indexOf(titulo);
  const r = rows.findIndex((x, i) => i > hr && x.includes(nombre));
  assert.ok(hr >= 0 && c >= 0 && r > hr, `celda ${titulo}/${nombre}`);
  XLSX.utils.sheet_add_aoa(ws, [[valor]], { origin: { r, c } });
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}

const NOTA_LUIS = 'Abre tarde, llamar antes de ir porque cierra a mediodía y el dueño no siempre está';

test('T4 (a): subir el Excel descargado sin tocar no cambia nada; lo cambiado después en la app se queda', () => {
  const st = primeraTerr();
  assert.equal(Object.keys(st.clients).length, 3);
  assert.ok(st.hoja && st.hoja.cols.length === 9);
  const buf = descargar(st);
  cambiarEnApp(porNombre(st.clients, 'Bar Luis'), { telefono: '699999999', 'extra:Columna A': '20' });
  const { plan, st: st2 } = subir(buf, st);
  assert.equal(plan.conBase, true);
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(plan.resumen.nuevos, 0);
  assert.equal(plan.choques.length, 0);
  assert.equal(plan.hoja, null);
  assert.deepEqual(plan.faltan, []);
  const luis = porNombre(st2.clients, 'Bar Luis');
  assert.equal(luis.telefono, '699999999');
  assert.equal(luis.extra['Columna A'], '20');
  assert.equal(uploadAviso(plan), null, 'nada que contar a Samuel');
});

test('T4 (b): lo cambiado en su Excel entra y lo cambiado en la app se queda', () => {
  const st = primeraTerr();
  let buf = descargar(st);
  buf = editarCelda(buf, 'Phone Number', 'Ferretería Ana', '916999999');
  cambiarEnApp(porNombre(st.clients, 'Ferretería Ana'), { telefono: '600000009' });
  const { plan, st: st2 } = subir(buf, st);
  assert.equal(plan.resumen.cambiados, 1);
  assert.equal(plan.choques.length, 0);
  const ana = porNombre(st2.clients, 'Ferretería Ana');
  assert.equal(ana.telefono2, '916999999');
  assert.equal(ana.telefono, '600000009');
  assert.equal(ana.revisar, undefined);
});

test('T4 (c): la misma celda cambiada en los dos sitios: entra la del Excel y queda para revisar con la antigua', () => {
  const st = primeraTerr();
  let buf = descargar(st);
  buf = editarCelda(buf, 'TELÉFONO', 'Bar Luis', '688888888');
  const id = porNombre(st.clients, 'Bar Luis').id;
  cambiarEnApp(st.clients[id], { telefono: '699999999' });
  const { plan, st: st2 } = subir(buf, st);
  assert.deepEqual(plan.choques, [{
    id, nombre: 'Bar Luis', direccion: 'Calle Sol 4', poblacion: 'Getafe',
    campo: 'telefono', columna: 'TELÉFONO', antiguo: '699999999', cambiado: D3, nuevo: '688888888',
  }]);
  const luis = st2.clients[id];
  assert.equal(luis.telefono, '688888888');
  const items = reviewItems(luis);
  assert.equal(items.length, 1);
  assert.equal(items[0].aplicado, true);
  assert.equal(items[0].nuevo, '688888888');
  assert.equal(items[0].antiguo, '699999999');
  // «Con el antiguo» devuelve lo de la app; «Con el nuevo» deja lo del Excel
  assert.deepEqual(decideReview(luis, 'mio'), { changes: [{ field: 'telefono', despues: '699999999' }], coords: null, borrarNotas: [], revisar: null });
  assert.deepEqual(decideReview(luis, 'excel'), { changes: [], coords: null, borrarNotas: [], revisar: null });
  // Solo otro dato: no se decide nada y sigue pendiente
  const otro = decideReview(luis, 'mio', ['direccion']);
  assert.deepEqual(otro.changes, []);
  assert.equal(otro.revisar.cambios.length, 1);
  // Para Samuel: los choques van al informe
  const av = uploadAviso(plan);
  assert.equal(av.detalles.choques.length, 1);
  assert.equal(av.detalles.choques[0].antiguo, '699999999');
});

test('T4 (d): su Excel de siempre (sin hoja escondida) tras cambiar una celda en la app: la de la app se queda', () => {
  const st = primeraTerr();
  cambiarEnApp(porNombre(st.clients, 'Bar Luis'), { telefono: '699999999' });
  const terr2 = TERR.map((r) => r.slice());
  terr2[4][3] = 'Leganés Centro'; // en su Excel cambió la población de Ana
  const { plan, st: st2 } = subir(libro(terr2, 'A1:I6'), st);
  assert.equal(plan.conBase, false);
  assert.equal(plan.choques.length, 0);
  assert.equal(plan.hoja, null, 'mismas columnas: la hoja no cambia');
  assert.equal(porNombre(st2.clients, 'Bar Luis').telefono, '699999999');
  assert.equal(porNombre(st2.clients, 'Ferretería Ana').poblacion, 'Leganés Centro');
});

test('T4 (e): columna renombrada en la app después de descargar: se reconoce por la hoja escondida', () => {
  const st = primeraTerr();
  const { hoja, col } = addColumn(st.hoja, 'Zona', 'Primary City', D1);
  st.hoja = hoja;
  cambiarEnApp(porNombre(st.clients, 'Bar Luis'), { ['extra:' + col.id]: 'Sur' }, D1);
  let buf = descargar(st);
  st.hoja = renameColumn(st.hoja, col.id, 'Área', D3);
  buf = editarCelda(buf, 'Zona', 'Bar Luis', 'Norte');
  buf = editarCelda(buf, 'Zona', 'Ferretería Ana', 'Este');
  const { plan, st: st2 } = subir(buf, st);
  assert.equal(plan.hoja, null, 'no aparece una columna nueva');
  assert.equal(plan.columnas.find((c) => c.titulo === 'Zona').id, col.id);
  assert.equal(porNombre(st2.clients, 'Bar Luis').extra[col.id], 'Norte');
  assert.equal(porNombre(st2.clients, 'Ferretería Ana').extra[col.id], 'Este');
  assert.ok(Object.values(st2.clients).every((c) => !('Zona' in (c.extra || {}))));
});

test('T4 (f): la nota del móvil que va en la celda de notas no se duplica ni cambia las observaciones', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-01T10:00:00.000Z', texto: 'Pedir catálogo' }];
  const buf = descargar(st);
  // Otra nota del móvil después de descargar: no está en el archivo y no se toca
  luis.notas = [...luis.notas, { id: 'n2', fecha: D3, texto: 'Volver en enero' }];
  let r = subir(buf, st);
  assert.equal(r.plan.resumen.cambiados, 0);
  let l2 = r.st.clients[luis.id];
  assert.equal(l2.observaciones, NOTA_LUIS);
  assert.deepEqual(l2.notas.map((n) => [n.id, !!n.borrada]), [['n1', false], ['n2', false]]);
  // Su padre cambia su texto en Excel y deja la nota al final: entra su texto, las notas siguen
  const editado = editarCelda(buf, OBSERV, 'Bar Luis', 'Abre tarde siempre. Pedir catálogo');
  r = subir(editado, st);
  l2 = r.st.clients[luis.id];
  assert.equal(l2.observaciones, 'Abre tarde siempre');
  assert.deepEqual(l2.notas.map((n) => [n.id, !!n.borrada]), [['n1', false], ['n2', false]]);
});

test('T4: un Excel viejo después de subir el descargado no deshace lo nuevo', () => {
  let st = primeraTerr();
  cambiarEnApp(porNombre(st.clients, 'Bar Luis'), { telefono: '699999999' });
  st = subir(descargar(st, D3), st, D4).st; // el descargado, sin tocar
  const r = subir(libro(TERR, 'A1:I6'), st, D5); // y luego su Excel de siempre
  assert.equal(r.plan.resumen.cambiados, 0);
  assert.equal(porNombre(r.st.clients, 'Bar Luis').telefono, '699999999');
});

test('T4: la posición que trae el Excel descargado no mueve al cliente', () => {
  const st = primeraTerr();
  Object.assign(porNombre(st.clients, 'Bar Luis'), { lat: 40.30, lng: -3.73, geo: 'exacta' });
  const buf = descargar(st);
  cambiarEnApp(porNombre(st.clients, 'Bar Luis'), { lat: 40.35, lng: -3.75, geo: 'manual' });
  const { st: st2 } = subir(buf, st);
  const l = porNombre(st2.clients, 'Bar Luis');
  assert.deepEqual([l.lat, l.lng, l.geo], [40.35, -3.75, 'manual']);
});

test('T4: problema de columna: no se aplica nada y queda el informe', () => {
  const st = primeraTerr();
  const casos = [
    [new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]), 'no-se-lee'],
    [libro([['Teléfono', 'Población'], ['600000001', 'Getafe']]), 'sin-nombre'],
    [libro([['Nombre', 'Teléfono']]), 'sin-filas'],
    [libro([['Nombre', 'Teléfono'], ['', '600000001'], ['', '600000002'], ['Bar', '600000003']]), 'nombres-vacios'],
  ];
  for (const [buf, motivo] of casos) {
    const plan = planDe(buf, st);
    assert.equal(plan.parar && plan.parar.motivo, motivo);
    assert.equal(plan.frase, 'No se ha podido subir el Excel. Lo dejo en pausa: avisa a Samuel.');
    const res = applyUpload(st.clients, plan, D4);
    assert.equal(res.ok, false, 'no se aplica nada');
    assert.equal(res.clients, st.clients);
    const av = uploadAviso(plan, { archivo: 'x.xlsx' });
    assert.equal(av.tipo, 'subida-parada');
    assert.equal(av.detalles.problema.motivo, motivo);
    assert.equal(av.detalles.archivo, 'x.xlsx');
    assert.deepEqual(JSON.parse(JSON.stringify(makeAviso(av, D4, 'ordenador'))).detalles.problema.motivo, motivo);
  }
  const titulos = uploadAviso(planDe(libro([['Teléfono', 'Población'], ['600000001', 'Getafe']]), st)).detalles.titulos;
  assert.deepEqual(titulos, ['Teléfono', 'Población']);
});

test('T4: filas con problema: solo esas quedan en pausa, con todos sus valores, y el resto se sube', () => {
  const aoa = [
    ['Nombre', 'Dirección', 'Teléfono'],
    ['Bar Sol', 'C/ Sol 1', '600000001'],
    ['', 'C/ Luna 2', '600000002'], // sin nombre
    ['Kiosco Mar', 'C/ Mar 3', '600000003'],
    ['Kiosco Mar', 'Calle Mar 3', '600000004'], // el mismo cliente dos veces
    ['Taller Río', 'C/ Río 4', '600000005'],
  ];
  const plan = planDe(libro(aoa), { clients: {}, hoja: null }, D1);
  assert.equal(plan.parar, null);
  assert.deepEqual(plan.pausadas.map((p) => [p.fila, p.motivo]), [[3, 'sin-nombre'], [4, 'repetido'], [5, 'repetido']]);
  assert.deepEqual(plan.pausadas[0].valores, [{ letra: 'B', columna: 'Dirección', valor: 'C/ Luna 2' }, { letra: 'C', columna: 'Teléfono', valor: '600000002' }]);
  assert.deepEqual(plan.pausadas[1].con, [5]);
  assert.equal(plan.frase, '3 filas se han quedado en pausa: avisa a Samuel.');
  const res = applyUpload({}, plan, D1);
  assert.deepEqual(Object.values(res.clients).map((c) => c.nombre).sort(), ['Bar Sol', 'Taller Río']);
  const av = uploadAviso(plan);
  assert.equal(av.tipo, 'subida-filas-en-pausa');
  assert.equal(av.detalles.pausadas.length, 3);
  assert.equal(av.detalles.pausadas[2].valores[2].valor, '600000004');
  assert.deepEqual(av.detalles.columnas.map((c) => [c.letra, c.titulo, c.dato]), [['A', 'Nombre', 'nombre'], ['B', 'Dirección', 'direccion'], ['C', 'Teléfono', 'telefono']]);
  // El mismo «ID de la app» en dos filas
  const st = primeraCarga([['Nombre', 'Teléfono'], ['Bar', '600000001'], ['Tienda', '600000002']]);
  const [a, b] = Object.values(st.clients);
  const dup = planDe(libro([['Nombre', 'Teléfono', 'ID de la app'], ['Bar', '611111111', a.id], ['Tienda', '622222222', a.id], ['Tienda', '600000002', b.id]]), st);
  assert.deepEqual(dup.pausadas.map((p) => [p.fila, p.motivo]), [[2, 'repetido'], [3, 'repetido']]);
  assert.equal(dup.frase, '2 filas se han quedado en pausa: avisa a Samuel.');
  const r2 = applyUpload(st.clients, dup, D4);
  assert.equal(r2.clients[a.id].telefono, '600000001', 'la fila en pausa no se aplica');
  assert.equal(dup.faltan.length, 0, 'el cliente de una fila en pausa no falta');
});

test('T4: un cliente que falta en el Excel se queda y se apunta en el informe', () => {
  const st = primeraTerr();
  const sinTaller = TERR.filter((r) => r[1] !== 'Taller Paco');
  const { plan, st: st2 } = subir(libro(sinTaller, 'A1:I5'), st);
  const taller = porNombre(st.clients, 'Taller Paco');
  assert.deepEqual(plan.faltan, [{ id: taller.id, nombre: 'Taller Paco', direccion: 'Av. Madrid 10', poblacion: 'Fuenlabrada' }]);
  assert.equal(plan.frase, null, 'no es un error: a su padre no se le dice nada');
  assert.ok(!st2.clients[taller.id].borrado);
  const av = uploadAviso(plan);
  assert.equal(av.tipo, 'subida-informe');
  assert.deepEqual(av.detalles.faltan, { n: 1, ids: [taller.id] }); // informe de rutina: cuántos y cuáles
});

test('T4: dos columnas con el mismo título tienen ids distintos y no se pisan', () => {
  const h = sheetFromImport(['Zona', 'Nombre', 'Zona'], { nombre: 1 }, 0, [], D1);
  assert.deepEqual(h.cols.map((c) => c.title), ['Zona', 'Nombre', 'Zona']);
  assert.equal(new Set(h.cols.map((c) => c.id)).size, 3);
  const st = primeraCarga([['Zona', 'Nombre', 'Zona'], ['Norte', 'Bar', 'Sur']]);
  assert.deepEqual(st.hoja.cols.map((c) => c.title), ['Zona', 'Nombre', 'Zona']);
  const c = porNombre(st.clients, 'Bar');
  assert.deepEqual(st.hoja.cols.filter((x) => x.key.startsWith('extra:')).map((x) => cellValue(c, x)), ['Norte', 'Sur']);
  const buf = exportWorkbook(Object.values(st.clients), XLSX, st.hoja, D2);
  const rows = XLSX.utils.sheet_to_json(XLSX.read(buf, { type: 'array' }).Sheets.Hoja1, { header: 1, defval: '' });
  assert.deepEqual(rows[0].slice(0, 3), ['Zona', 'Nombre', 'Zona']);
  assert.deepEqual(rows[1].slice(0, 3), ['Norte', 'Bar', 'Sur']);
  const { plan } = subir(buf, st);
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(plan.hoja, null);
});

test('T4: la columna «Notas» que añade la app lleva solo notas del móvil, nunca observaciones', () => {
  const st = primeraCarga([['Nombre', 'Teléfono'], ['Bar', '600000001'], ['Tienda', '600000002']]);
  assert.equal(notesColumn(st.hoja), null);
  const bar = porNombre(st.clients, 'Bar');
  bar.notas = [{ id: 'n', fecha: '2026-12-01T10:00:00.000Z', texto: 'Llamar el lunes' }];
  const buf = descargar(st);
  let r = subir(buf, st);
  assert.equal(r.plan.resumen.cambiados, 0);
  assert.equal(r.plan.hoja, null, 'la columna de la app no entra en su hoja');
  assert.deepEqual(r.st.clients[bar.id].notas.map((n) => [n.texto, !!n.borrada]), [['Llamar el lunes', false]]);
  // Escribe en la celda «Notas» en Excel: queda como nota del móvil, no en observaciones
  let ed = editarCelda(buf, 'Notas', 'Bar', 'Llamar el lunes. Traer muestras');
  ed = editarCelda(ed, 'Notas', 'Tienda', 'Cierra en agosto');
  r = subir(ed, st);
  const b2 = r.st.clients[bar.id];
  const t2 = porNombre(r.st.clients, 'Tienda');
  assert.equal(b2.observaciones, '');
  assert.equal(t2.observaciones, '');
  assert.equal(joinNotes('', b2.notas), 'Llamar el lunes. Traer muestras');
  assert.equal(joinNotes('', t2.notas), 'Cierra en agosto');
  // Y vuelve a salir igual
  const again = subir(exportWorkbook(Object.values(r.st.clients), XLSX, r.st.hoja, D5), r.st, D5);
  assert.equal(again.plan.resumen.cambiados, 0);
});

test('T4: choque en la celda de notas: las notas del móvil solo se borran al elegir «Con el nuevo»', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-01T10:00:00.000Z', texto: 'Pedir catálogo' }];
  let buf = descargar(st);
  cambiarEnApp(luis, { observaciones: 'Cambiado en la app' });
  buf = editarCelda(buf, OBSERV, 'Bar Luis', 'Abre tarde. Pedir catálogo ya'); // la nota editada dentro de su texto
  const { plan, st: st2 } = subir(buf, st);
  assert.equal(plan.choques.length, 1);
  assert.equal(plan.choques[0].campo, 'observaciones');
  assert.equal(plan.choques[0].antiguo, 'Cambiado en la app');
  const l2 = st2.clients[luis.id];
  assert.equal(l2.observaciones, 'Abre tarde. Pedir catálogo ya');
  assert.equal(l2.notas[0].borrada, undefined, 'hasta decidir, la nota sigue');
  assert.deepEqual(decideReview(l2, 'excel').borrarNotas, ['n1']);
  const mio = decideReview(l2, 'mio');
  assert.deepEqual(mio.changes, [{ field: 'observaciones', despues: 'Cambiado en la app' }]);
  assert.deepEqual(mio.borrarNotas, []);
});

test('T4: su Excel de siempre con su texto de notas cambiado no borra las notas del móvil', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-02T10:00:00.000Z', texto: 'Pedir catálogo' }];
  const terr2 = TERR.map((r) => r.slice());
  terr2[3][8] = 'Abre tarde, mejor llamar'; // en su Excel no están las notas del móvil
  const { plan, st: st2 } = subir(libro(terr2, 'A1:I6'), st);
  assert.equal(plan.choques.length, 0);
  const l2 = st2.clients[luis.id];
  assert.equal(l2.observaciones, 'Abre tarde, mejor llamar');
  assert.deepEqual(l2.notas.map((n) => [n.id, !!n.borrada]), [['n1', false]]);
});

// Lo que hace su padre en Excel con columnas enteras (quitar, añadir, mover)
function rehacer(buf, fn) {
  const wb = XLSX.read(buf, { type: 'array' });
  const name = wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: true });
  wb.Sheets[name] = XLSX.utils.aoa_to_sheet(fn(rows));
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}

test('T4: quita una columna y añade otra en su sitio en Excel: nada va a parar a la columna equivocada', () => {
  const st = primeraTerr();
  const { hoja, col } = addColumn(st.hoja, 'Zona', 'Primary City', D1);
  st.hoja = hoja;
  cambiarEnApp(porNombre(st.clients, 'Bar Luis'), { ['extra:' + col.id]: 'Sur' }, D1);
  let buf = descargar(st);
  st.hoja = renameColumn(st.hoja, col.id, 'Área', D3); // renombrada en la app después de descargar
  buf = rehacer(buf, (rows) => {
    const h = rows.findIndex((r) => r.includes('ID de la app'));
    const cp = rows[h].indexOf('CP');
    const zona = rows[h].indexOf('Zona');
    return rows.map((r, i) => {
      const x = r.slice();
      if (i > h && x[1] === 'Bar Luis') x[zona] = 'Norte';
      x.splice(cp, 1, i < h ? '' : i === h ? 'Comercial' : ({ 'Bar Luis': 'Juan', 'Ferretería Ana': 'Pepa' })[x[1]] || '');
      return x;
    });
  });
  const { plan, st: st2 } = subir(buf, st);
  const luis = porNombre(st2.clients, 'Bar Luis');
  assert.equal(luis.extra[col.id], 'Norte');
  assert.equal(luis.cp, '28901', 'el código postal no se toca: su columna no viene');
  assert.equal(porNombre(st2.clients, 'Ferretería Ana').cp, '28911');
  const com = plan.columnas.find((c) => c.titulo === 'Comercial');
  assert.equal(com.nueva, true);
  assert.equal(luis.extra[com.id], 'Juan');
  assert.deepEqual(plan.hoja.cols.map((c) => c.title).filter((t) => ['Área', 'CP', 'Comercial'].includes(t)), ['Área', 'Comercial', 'CP']);
  assert.equal(plan.choques.length, 0);
});

test('T4: un cliente vaciado de la papelera no vuelve con un Excel viejo', () => {
  const st = primeraTerr();
  const buf = descargar(st);
  const taller = porNombre(st.clients, 'Taller Paco');
  delete st.clients[taller.id];
  const plan = planDe(buf, st, D4, { purgados: { [taller.id]: D3 } });
  assert.equal(plan.resumen.nuevos, 0);
  assert.deepEqual(plan.vaciados.map((v) => v.nombre), ['Taller Paco']);
  const res = applyUpload(st.clients, plan, D4);
  assert.ok(!Object.values(res.clients).some((c) => c.nombre === 'Taller Paco'));
  assert.equal(uploadAviso(plan).detalles.vaciados[0].appId, taller.id);
});

// ---------- Tarea 4, revisión 1 ----------

// Lo que hace store.resolveReview, sin guardar
function resolver(c, choice, fields = null, t = D5) {
  const d = decideReview(c, choice, fields);
  const touched = ['revisar'];
  Object.assign(c, applyChanges(c, d.changes, d.coords, touched));
  if (d.revisar) c.revisar = d.revisar; else delete c.revisar;
  touch(c, touched, t);
}

test('T4 revisión: subir otra vez el mismo descargado no deshace lo cambiado después en la app', () => {
  let st = primeraTerr();
  const buf = editarCelda(descargar(st, D2), 'TELÉFONO', 'Bar Luis', '688888888');
  let r = subir(buf, st, D3);
  assert.equal(r.plan.choques.length, 0);
  st = r.st;
  const id = porNombre(st.clients, 'Bar Luis').id;
  assert.equal(st.clients[id].telefono, '688888888');
  cambiarEnApp(st.clients[id], { telefono: '677777777' }, D4); // el móvil lo corrige
  r = subir(editarCelda(buf, 'CP', 'Taller Paco', '28941'), st, D5); // el mismo archivo, con otro cambio
  assert.equal(r.plan.choques.length, 0);
  assert.equal(r.st.clients[id].telefono, '677777777');
  assert.equal(porNombre(r.st.clients, 'Taller Paco').cp, '28941', 'lo nuevo del archivo sí entra');
  // Choque, «Con el antiguo» y el mismo archivo otra vez: no vuelve a pisarlo
  st = primeraTerr();
  const buf2 = editarCelda(descargar(st, D2), 'TELÉFONO', 'Bar Luis', '688888888');
  const id2 = porNombre(st.clients, 'Bar Luis').id;
  cambiarEnApp(st.clients[id2], { telefono: '699999999' }, D3);
  st = subir(buf2, st, D4).st;
  resolver(st.clients[id2], 'mio', ['telefono'], D5);
  assert.equal(st.clients[id2].telefono, '699999999');
  r = subir(buf2, st, D6);
  assert.equal(r.plan.choques.length, 0);
  assert.equal(r.st.clients[id2].telefono, '699999999');
  // Pero si lo descarga de nuevo y vuelve a escribir aquel valor, eso sí es un cambio suyo
  const buf3 = editarCelda(descargar(r.st, D6), 'TELÉFONO', 'Bar Luis', '688888888');
  r = subir(buf3, r.st, D7);
  assert.equal(r.st.clients[id2].telefono, '688888888');
  assert.equal(r.plan.choques.length, 0);
});

test('T4 revisión: lo último que trajo una subida se une al juntar aparatos, sin ir con la foto de su Excel', () => {
  assert.ok(!groupKeys('excel').includes('subido'), 'dato a dato, no con c.excel (ver sync.test)');
  let st = primeraTerr();
  const id = porNombre(st.clients, 'Bar Luis').id;
  const otro = JSON.parse(JSON.stringify(st.clients));
  st = subir(editarCelda(descargar(st, D2), 'TELÉFONO', 'Bar Luis', '688888888'), st, D3).st;
  assert.equal(st.clients[id].subido.telefono.v, '688888888');
  const { clients } = mergeClients(otro, st.clients);
  assert.equal(clients[id].subido.telefono.v, '688888888');
  assert.equal(mergeClients(st.clients, otro).clients[id].subido.telefono.v, '688888888');
});

test('T4 revisión: una nota del móvil escrita sin conexión antes de descargar no se duplica en su texto', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-01T12:00:00.000Z', texto: 'Pedir catálogo' }];
  const buf = descargar(st);
  // llega después de descargar, pero con una fecha anterior a n1
  luis.notas = [{ id: 'n0', fecha: '2026-12-01T11:00:00.000Z', texto: 'Cerrado por obras' }, ...luis.notas];
  const { plan, st: st2 } = subir(editarCelda(buf, OBSERV, 'Bar Luis', 'Abre tarde siempre. Pedir catálogo'), st);
  assert.equal(plan.choques.length, 0);
  const l = st2.clients[luis.id];
  assert.equal(l.observaciones, 'Abre tarde siempre');
  assert.deepEqual(l.notas.map((n) => [n.id, !!n.borrada]), [['n0', false], ['n1', false]]);
  assert.equal(joinNotes(l.observaciones, l.notas), 'Abre tarde siempre. Cerrado por obras. Pedir catálogo');
});

test('T4 revisión: otro choque en el mismo dato conserva lo que se escribió a mano en la app', () => {
  let st = primeraTerr();
  const buf = editarCelda(descargar(st), 'TELÉFONO', 'Bar Luis', '688888888');
  const id = porNombre(st.clients, 'Bar Luis').id;
  cambiarEnApp(st.clients[id], { telefono: '699999999' }, D3);
  st = subir(buf, st, D4).st; // choque sin decidir: antiguo 699…, entra 688…
  const t2 = TERR.map((r) => r.slice());
  t2[3][7] = '677777777'; // y luego su Excel de siempre con otro teléfono
  let r = subir(libro(t2, 'A1:I6'), st, D5);
  assert.equal(r.st.clients[id].telefono, '677777777');
  assert.deepEqual(r.plan.choques.map((x) => [x.antiguo, x.cambiado, x.nuevo]), [['699999999', D3, '677777777']]);
  assert.deepEqual(reviewItems(r.st.clients[id]).map((x) => [x.antiguo, x.nuevo, x.cambiado]), [['699999999', '677777777', D3]]);
  // Un Excel descargado después, con el teléfono cambiado otra vez: sigue la pregunta por lo de la app
  r = subir(editarCelda(descargar(r.st, D5), 'TELÉFONO', 'Bar Luis', '655555555'), r.st, D6);
  assert.equal(r.st.clients[id].telefono, '655555555');
  assert.deepEqual(reviewItems(r.st.clients[id]).map((x) => [x.antiguo, x.nuevo]), [['699999999', '655555555']]);
  assert.deepEqual(r.plan.choques.map((x) => x.antiguo), ['699999999']);
});

test('T4 revisión: una fila que ya no es la de su ID de la app queda en pausa; muchas paran la subida', () => {
  const st = primeraTerr();
  const luisId = porNombre(st.clients, 'Bar Luis').id;
  // Pega otro cliente encima de la fila de Luis (el ID escondido sigue siendo el de Luis)
  const pegado = rehacer(descargar(st), (rows) => rows.map((r) => (r[1] === 'Bar Luis' ? [r[0], 'Kiosco Pepe', 'Calle Nueva 1', ...r.slice(3)] : r)));
  const plan = planDe(pegado, st);
  assert.equal(plan.parar, null);
  assert.deepEqual(plan.pausadas.map((p) => [p.motivo, p.appId]), [['no-coincide', luisId]]);
  assert.equal(plan.frase, '1 fila se ha quedado en pausa: avisa a Samuel.');
  assert.equal(plan.faltan.length, 0);
  const res = applyUpload(st.clients, plan, D4);
  assert.equal(res.clients[luisId].nombre, 'Bar Luis');
  assert.equal(res.clients[luisId].direccion, 'Calle Sol 4');
  // Ordena solo las columnas que ve (las escondidas con el ID no se mueven): todas cambiarían de cliente
  const ordenado = rehacer(descargar(st), (rows) => {
    const h = rows.findIndex((r) => r.includes('ID de la app'));
    const vis = rows[h].indexOf('Latitud');
    const body = rows.slice(h + 1);
    const sorted = body.map((r) => r.slice(0, vis)).sort((a, b) => String(b[1]).localeCompare(String(a[1])));
    return [...rows.slice(0, h + 1), ...body.map((r, i) => [...sorted[i], ...r.slice(vis)])];
  });
  const p2 = planDe(ordenado, st);
  assert.equal(p2.parar && p2.parar.motivo, 'filas-movidas');
  assert.equal(p2.frase, FRASE_PARADA);
  assert.equal(applyUpload(st.clients, p2, D4).ok, false);
  assert.equal(uploadAviso(p2).detalles.pausadas.length, 3);
  assert.equal(p2.resumen.pausadas, 3, 'el resumen cuenta las filas que se listan');
});

test('T4 revisión: planUpload y applyUpload no lanzan: lo inesperado para la subida y queda en el informe', () => {
  const st = primeraTerr();
  const plan = planDe(libro(TERR, 'A1:I6'), { clients: st.clients, hoja: { mod: 'x' } });
  assert.equal(plan.parar.motivo, 'error');
  assert.match(plan.parar.texto, /\bat\b/, 'con la pila para Claude');
  assert.equal(plan.frase, FRASE_PARADA);
  assert.equal(plan.diff, null);
  assert.equal(uploadAviso(plan).tipo, 'subida-parada');
  const ok = planDe(libro(TERR, 'A1:I6'), st);
  const roto = { ...ok, diff: { ...ok.diff, nuevos: null } };
  const res = applyUpload(st.clients, roto, D4);
  assert.equal(res.ok, false);
  assert.equal(res.clients, st.clients, 'los clientes, como estaban');
  assert.equal(res.parar.motivo, 'error');
  assert.equal(uploadAviso(roto).tipo, 'subida-parada');
});

// ---------- Tarea 4, revisión 2 ----------

test('T4 revisión 2: una nota escrita después de descargar cuyo texto es el final de otra no da un choque falso', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-01T12:00:00.000Z', texto: 'No está' }];
  const buf = descargar(st, D2);
  luis.notas = [...luis.notas, { id: 'n2', fecha: D3, texto: 'está' }];
  const { plan, st: st2 } = subir(editarCelda(buf, OBSERV, 'Bar Luis', 'Abre tarde siempre. No está'), st, D4);
  assert.equal(plan.choques.length, 0);
  const l = st2.clients[luis.id];
  assert.equal(l.observaciones, 'Abre tarde siempre');
  assert.deepEqual(l.notas.map((n) => [n.id, !!n.borrada]), [['n1', false], ['n2', false]]);
  assert.equal(joinNotes(l.observaciones, l.notas), 'Abre tarde siempre. No está. está');
});

test('T4 revisión 2: con dos notas iguales se borra la que iba en el Excel descargado, nunca la escrita después', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-01T12:00:00.000Z', texto: 'Pagado' }];
  const buf = descargar(st, D2);
  luis.notas = [...luis.notas, { id: 'n2', fecha: D3, texto: 'Pagado' }];
  const { plan, st: st2 } = subir(editarCelda(buf, OBSERV, 'Bar Luis', luis.observaciones), st, D4); // quita «Pagado»
  assert.equal(plan.choques.length, 0);
  assert.deepEqual(st2.clients[luis.id].notas.map((n) => [n.id, !!n.borrada]), [['n1', true], ['n2', false]]);
});

test('T4 revisión 2: su Excel de siempre: una frase suya igual que una nota del móvil más nueva se queda en su texto', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: D2, texto: 'Llamar antes' }, { id: 'n2', fecha: D3, texto: 'Pagado' }];
  const t2 = TERR.map((r) => r.slice());
  t2[3][8] = NOTA_LUIS + '. Pagado';
  const { plan, st: st2 } = subir(libro(t2, 'A1:I6'), st, D4);
  assert.equal(plan.resumen.cambiados, 1);
  const l = st2.clients[luis.id];
  assert.equal(l.observaciones, NOTA_LUIS + '. Pagado');
  assert.deepEqual(l.notas.map((n) => [n.id, !!n.borrada]), [['n1', false], ['n2', false]]);
});

test('T4 revisión 2: notas con textos repetidos antes y después de descargar: solo se tocan las que iban en el Excel', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-01T10:00:00.000Z', texto: 'ok' }, { id: 'n2', fecha: '2026-12-01T11:00:00.000Z', texto: 'Ok.' }];
  const buf = descargar(st, D2);
  luis.notas = [...luis.notas, { id: 'n3', fecha: D3, texto: 'ok' }, { id: 'n4', fecha: '2026-12-03T10:00:00.000Z', texto: 'Ok.' }];
  // sin tocar: nada cambia
  assert.equal(subir(buf, st, D4).plan.resumen.cambiados, 0);
  // quita la última nota de la celda
  const { st: st2 } = subir(editarCelda(buf, OBSERV, 'Bar Luis', NOTA_LUIS + '. ok'), st, D4);
  const l = st2.clients[luis.id];
  assert.deepEqual(l.notas.map((n) => [n.id, !!n.borrada]), [['n1', true], ['n2', true], ['n3', false], ['n4', false]]);
  assert.equal(l.observaciones, NOTA_LUIS + '. ok', 'el texto de n1 sigue en su celda');
});

// ---------- Tarea 4, revisión 3 ----------

test('T4 revisión 3: volver atrás en el historial y subir otra vez el mismo Excel vuelve a traer lo suyo', () => {
  const st1 = primeraTerr();
  const snap1 = JSON.parse(JSON.stringify(st1.clients));
  const anaId = porNombre(st1.clients, 'Ferretería Ana').id;
  delete snap1[anaId].subido; // una versión de antes de que existiera `subido`
  const t2 = TERR.map((r) => r.slice());
  t2[3][7] = '699999999'; // en su Excel, otro teléfono para Luis
  const up2 = subir(libro(t2, 'A1:I6'), st1, D2);
  const id = porNombre(up2.st.clients, 'Bar Luis').id;
  assert.equal(up2.st.clients[id].telefono, '699999999');
  const restored = restoreClients(up2.st.clients, snap1, D3);
  assert.equal(restored[id].telefono, '600000002');
  assert.deepEqual(restored[id].subido.telefono, { v: '600000002', t: D3 });
  assert.deepEqual(restored[anaId].subido.telefono, { v: null, t: D3 }, 'lo que no estaba queda vacío, no se quita');
  // El otro aparato aún tiene lo de antes de volver atrás: gana la vuelta atrás
  const m = mergeClients(up2.st.clients, restored).clients[id];
  assert.equal(m.telefono, '600000002');
  assert.equal(m.subido.telefono.v, '600000002');
  // Su padre sube otra vez el mismo Excel: vuelve a entrar su teléfono
  const up3 = subir(libro(t2, 'A1:I6'), { clients: restored, hoja: up2.st.hoja }, D4);
  assert.equal(up3.plan.resumen.cambiados, 1);
  assert.equal(up3.st.clients[id].telefono, '699999999');
});

test('T4 revisión 3: su frase igual que una nota del móvil escrita después de descargar es suya', () => {
  for (const [nombre, edit, obs] of [
    ['S1a añade texto', (o) => o + ' Mañana llamar.', 'Abre tarde. Pagado Mañana llamar.'],
    ['S1b quita su «Pagado»', (o) => o.replace(/\. Pagado$/, ''), 'Abre tarde'],
  ]) {
    const st = primeraTerr();
    const luis = porNombre(st.clients, 'Bar Luis');
    cambiarEnApp(luis, { observaciones: 'Abre tarde. Pagado' }, '2026-12-01T12:00:00.000Z');
    const buf = descargar(st, D2); // su celda: «Abre tarde. Pagado», sin notas del móvil
    luis.notas = [{ id: 'n1', fecha: D3, texto: 'Pagado' }]; // escrita después de descargar
    const { plan, st: st2 } = subir(editarCelda(buf, OBSERV, 'Bar Luis', edit('Abre tarde. Pagado')), st, D4);
    const l = st2.clients[luis.id];
    assert.equal(plan.choques.length, 0, nombre);
    assert.equal(l.observaciones, obs, nombre);
    assert.deepEqual(l.notas.map((n) => [n.id, !!n.borrada]), [['n1', false]], nombre);
  }
});

test('T4 revisión 3: notas escritas después de descargar no se toman por la nota que iba en la celda', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: '2026-12-01T12:00:00.000Z', texto: 'Pedido. Pagado' }];
  const buf = descargar(st, D2);
  luis.notas = [...luis.notas, { id: 'n2', fecha: D3, texto: 'Pedido' }, { id: 'n3', fecha: '2026-12-03T10:00:00.000Z', texto: 'Pagado' }];
  const obs = luis.observaciones;
  // edita la nota que iba en la celda: «Pedido. Pagado» -> «Pedido»
  const { plan, st: st2 } = subir(editarCelda(buf, OBSERV, 'Bar Luis', obs + '. Pedido'), st, D4);
  const l = st2.clients[luis.id];
  assert.equal(plan.choques.length, 0);
  assert.equal(l.observaciones, obs + '. Pedido');
  assert.deepEqual(l.notas.map((n) => [n.id, !!n.borrada]), [['n1', true], ['n2', false], ['n3', false]]);
});

test('T4 revisión 3: el Excel de la app sin su hoja escondida no copia notas del móvil en su texto', () => {
  const sinBase = (buf) => {
    const wb = XLSX.read(buf, { type: 'array' });
    const wb2 = XLSX.utils.book_new();
    for (const n of wb.SheetNames) if (n !== '_base') XLSX.utils.book_append_sheet(wb2, wb.Sheets[n], n);
    return XLSX.write(wb2, { bookType: 'xlsx', type: 'array' });
  };
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  luis.notas = [{ id: 'n1', fecha: D2, texto: 'Pedido el jueves' }];
  let r = subir(sinBase(descargar(st, D3)), st, D4);
  assert.equal(r.plan.conBase, false);
  assert.equal(r.plan.resumen.cambiados, 0);
  assert.equal(r.st.clients[luis.id].observaciones, NOTA_LUIS);
  assert.deepEqual(r.st.clients[luis.id].notas.map((n) => [n.id, !!n.borrada]), [['n1', false]]);
  // y con su texto cambiado en la app: tampoco un choque falso
  const st3 = primeraTerr();
  const l3 = porNombre(st3.clients, 'Bar Luis');
  l3.notas = [{ id: 'n1', fecha: D2, texto: 'Pedido el jueves' }];
  cambiarEnApp(l3, { observaciones: 'Abre tarde' }, D2);
  r = subir(sinBase(descargar(st3, D3)), st3, D4);
  assert.equal(r.plan.choques.length, 0);
  assert.equal(r.st.clients[l3.id].observaciones, 'Abre tarde');
});

import { after } from '../js/model.js';

// Un aparato con la hora adelantada una hora respecto al otro
const ADELANTADO = '2026-12-02T10:00:00.000Z';
const ATRASADO = '2026-12-02T09:30:00.000Z'; // media hora después en tiempo real

test('T4 revisión 4: volver atrás en el historial con la hora atrasada: lo subido también vuelve al unir', () => {
  const st1 = primeraTerr();
  const snap1 = JSON.parse(JSON.stringify(st1.clients));
  const t2 = TERR.map((r) => r.slice());
  t2[3][7] = '699999999';
  const up2 = subir(libro(t2, 'A1:I6'), st1, ADELANTADO); // el ordenador, con la hora adelantada
  const id = porNombre(up2.st.clients, 'Bar Luis').id;
  const restored = restoreClients(up2.st.clients, snap1, ATRASADO); // el móvil vuelve atrás
  assert.equal(restored[id].telefono, '600000002');
  assert.deepEqual(restored[id].subido.telefono, { v: '600000002', t: after(ADELANTADO) });
  for (const m of [mergeClients(restored, up2.st.clients).clients, mergeClients(up2.st.clients, restored).clients]) {
    assert.equal(m[id].telefono, '600000002');
    assert.equal(m[id].subido.telefono.v, '600000002');
  }
  // Su padre sube otra vez el mismo Excel: vuelve a entrar su teléfono
  const m = mergeClients(restored, up2.st.clients).clients;
  const up3 = subir(libro(t2, 'A1:I6'), { clients: m, hoja: up2.st.hoja }, D4);
  assert.equal(up3.plan.resumen.cambiados, 1);
  assert.equal(up3.st.clients[id].telefono, '699999999');
});

test('T4 revisión 4: subir con la hora atrasada: lo subido gana al unir y subir otra vez el mismo archivo no pisa lo de después', () => {
  const st1 = primeraTerr();
  const t2 = TERR.map((r) => r.slice());
  t2[3][7] = '699999999';
  const up2 = subir(libro(t2, 'A1:I6'), st1, ADELANTADO); // el ordenador, con la hora adelantada
  const id = porNombre(up2.st.clients, 'Bar Luis').id;
  // En el móvil: descarga el Excel de la app, cambia el teléfono en él y lo sube
  const f = editarCelda(descargar(up2.st, '2026-12-02T09:10:00.000Z'), 'TELÉFONO', 'Bar Luis', '677777777');
  const up3 = subir(f, up2.st, ATRASADO);
  assert.equal(up3.st.clients[id].telefono, '677777777');
  assert.deepEqual(up3.st.clients[id].subido.telefono, { v: '677777777', t: after(ADELANTADO) });
  const m = mergeClients(up3.st.clients, up2.st.clients).clients;
  for (const x of [m, mergeClients(up2.st.clients, up3.st.clients).clients]) {
    assert.equal(x[id].telefono, '677777777');
    assert.equal(x[id].subido.telefono.v, '677777777');
  }
  // Luego se cambia el teléfono en la app y su padre sube otra vez el mismo archivo
  cambiarEnApp(m[id], { telefono: '655555555' }, D3);
  const up4 = subir(f, { clients: m, hoja: up3.st.hoja }, D4);
  assert.equal(up4.plan.resumen.cambiados, 0);
  assert.equal(up4.plan.choques.length, 0);
  assert.equal(up4.st.clients[id].telefono, '655555555');
});

test('T4 revisión 4: volver atrás con la hora atrasada: las notas recuperadas no se vuelven a borrar al unir', () => {
  const c = newClient({ nombre: 'Bar' }, '2026-12-01T00:00:00.000Z');
  const nota = (id, extra = {}) => ({ id, fecha: '2026-12-01T08:00:00.000Z', texto: 'nota ' + id, ...extra });
  const old = { [c.id]: { ...structuredClone(c), notas: [nota('a'), nota('b', { borrada: '2026-12-01T08:30:00.000Z' })] } };
  // En el ordenador (hora adelantada): borra a, recupera b, escribe y recupera v
  const pc = {
    [c.id]: {
      ...structuredClone(c),
      notas: [nota('a', { borrada: ADELANTADO }), nota('b', { restaurada: ADELANTADO }), nota('v', { restaurada: ADELANTADO })],
    },
  };
  // El móvil vuelve a `old`: a vuelve, b y v se borran
  const r = restoreClients(pc, old, ATRASADO);
  const vivas = (cl) => cl[c.id].notas.filter((n) => !n.borrada).map((n) => n.id);
  assert.deepEqual(vivas(r), ['a']);
  assert.equal(r[c.id].notas.find((n) => n.id === 'a').restaurada, after(ADELANTADO));
  assert.deepEqual(vivas(mergeClients(r, pc).clients), ['a']);
  assert.deepEqual(vivas(mergeClients(pc, r).clients), ['a']);
});

test('T4b: Por revisar: la posición en el mapa se decide aparte de los datos (fields con «coords»)', () => {
  // Lo aplazado con la pantalla de antes: un teléfono sin aplicar y una posición nueva
  const c = {
    ...newClient({ nombre: 'Bar', telefono: '600000001' }, '2026-12-01T00:00:00.000Z'),
    revisar: { fecha: '2026-12-02T00:00:00.000Z', cambios: [{ field: 'telefono', label: 'Teléfono', despues: '600000002' }], coords: { lat: 40.3, lng: -3.7 } },
  };
  // Solo la posición, con lo del Excel: se mueve y el teléfono sigue pendiente
  const pos = decideReview(c, 'excel', ['coords']);
  assert.deepEqual(pos.changes, []);
  assert.deepEqual(pos.coords, { lat: 40.3, lng: -3.7 });
  assert.equal(pos.revisar.coords, null);
  assert.equal(pos.revisar.cambios.length, 1);
  // Solo la posición, con lo de la app: no se mueve y deja de estar pendiente
  const mia = decideReview(c, 'mio', ['coords']);
  assert.equal(mia.coords, null);
  assert.equal(mia.revisar.coords, null);
  assert.equal(mia.revisar.cambios.length, 1);
  // Solo el teléfono: la posición sigue pendiente (como antes)
  const tel = decideReview(c, 'excel', ['telefono']);
  assert.deepEqual(tel.changes, [{ field: 'telefono', despues: '600000002' }]);
  assert.equal(tel.coords, null);
  assert.deepEqual(tel.revisar.coords, { lat: 40.3, lng: -3.7 });
  assert.equal(tel.revisar.cambios.length, 0);
  // Todo (sin fields): como antes
  const todo = decideReview(c, 'excel');
  assert.deepEqual(todo.coords, { lat: 40.3, lng: -3.7 });
  assert.equal(todo.revisar, null);
});

// store.js en Node: sin BroadcastChannel (dejaría el proceso abierto) y sin IndexedDB (load falla,
// así que no se guarda nada)
async function storeForTests() {
  delete globalThis.BroadcastChannel;
  const quiet = console.error;
  console.error = () => {};
  try {
    const store = await import('../js/store.js');
    await store.load();
    return store;
  } finally {
    console.error = quiet;
  }
}

test('T4b revisión: deshacer una decisión solo devuelve ese dato; las demás del mismo cliente siguen decididas', async () => {
  const store = await storeForTests();
  const D = '2026-12-10T10:00:00.000Z';
  const c = {
    ...newClient({ nombre: 'Bar', telefono: '688888888', observaciones: 'Abre tarde' }, '2026-12-01T00:00:00.000Z'),
    extra: { Zona: 'Norte', Ruta: 'R2' },
    notas: [{ id: 'n1', fecha: '2026-12-05T00:00:00.000Z', texto: 'Pedir catálogo' }],
    revisar: {
      fecha: D,
      cambios: [
        { field: 'telefono', label: 'TELÉFONO', despues: '688888888', antes: '699999999', aplicado: true, cambiado: D },
        { field: 'extra:Zona', label: 'Zona', despues: 'Norte', antes: 'Sur', aplicado: true, cambiado: D },
        { field: 'extra:Ruta', label: 'Ruta', despues: 'R2', antes: 'R1', aplicado: true, cambiado: D },
        { field: 'observaciones', label: 'OBS', despues: 'Abre tarde', antes: 'Abre pronto', aplicado: true, cambiado: D, notas: ['n1'] },
      ],
      coords: null,
    },
  };
  store.state.clients = { [c.id]: c };
  const pend = () => reviewItems(store.state.clients[c.id]).map((x) => x.field).sort();
  const vivas = () => store.state.clients[c.id].notas.filter((n) => !n.borrada).map((n) => n.id);
  // A: Zona con el antiguo; B: Ruta con el antiguo; C: teléfono con el nuevo; D: notas con el nuevo
  const undoA = store.resolveReview(c.id, 'mio', ['extra:Zona']);
  const undoB = store.resolveReview(c.id, 'mio', ['extra:Ruta']);
  store.resolveReview(c.id, 'excel', ['telefono']);
  const undoD = store.resolveReview(c.id, 'excel', ['observaciones']);
  let x = store.state.clients[c.id];
  assert.deepEqual(x.extra, { Zona: 'Sur', Ruta: 'R1' });
  assert.deepEqual(vivas(), []);
  assert.equal(x.revisar, undefined);
  // Deshacer A: solo vuelve la Zona (con lo del Excel) y su pregunta; B, C y D siguen decididos
  store.undoReview(undoA);
  x = store.state.clients[c.id];
  assert.deepEqual(x.extra, { Zona: 'Norte', Ruta: 'R1' });
  assert.equal(x.telefono, '688888888');
  assert.deepEqual(pend(), ['extra:Zona']);
  const a = reviewItems(x).find((i) => i.field === 'extra:Zona');
  assert.equal(a.antiguo, 'Sur');
  assert.equal(a.nuevo, 'Norte');
  assert.deepEqual(vivas(), []);
  // Deshacer D: vuelve la nota borrada y su pregunta; A sigue pendiente, B decidido
  store.undoReview(undoD);
  x = store.state.clients[c.id];
  assert.deepEqual(vivas(), ['n1']);
  assert.deepEqual(pend(), ['extra:Zona', 'observaciones']);
  assert.equal(x.extra.Ruta, 'R1');
  // Deshacer B: la Ruta vuelve a lo del Excel y a preguntar
  store.undoReview(undoB);
  x = store.state.clients[c.id];
  assert.deepEqual(x.extra, { Zona: 'Norte', Ruta: 'R2' });
  assert.deepEqual(pend(), ['extra:Ruta', 'extra:Zona', 'observaciones']);
  assert.equal(x.telefono, '688888888');
  // Cada deshacer lleva su fecha, para que llegue al otro aparato
  assert.ok(x.mod['extra:Ruta'] >= x.mod['extra:Zona']);
  assert.ok(x.mod.revisar);
});

test('T4b revisión: deshacer no pisa un cambio hecho después en ese dato si la decisión no lo tocó', async () => {
  const store = await storeForTests();
  const D = '2026-12-10T10:00:00.000Z';
  const c = {
    ...newClient({ nombre: 'Bar', telefono: '688888888' }, '2026-12-01T00:00:00.000Z'),
    revisar: { fecha: D, cambios: [{ field: 'telefono', label: 'TELÉFONO', despues: '688888888', antes: '699999999', aplicado: true, cambiado: D }], coords: null },
  };
  store.state.clients = { [c.id]: c };
  // «Con el nuevo» no cambia el teléfono (ya estaba lo del Excel); luego se corrige a mano
  const undo = store.resolveReview(c.id, 'excel', ['telefono']);
  store.updateClient(c.id, { telefono: '677777777' });
  store.undoReview(undo);
  const x = store.state.clients[c.id];
  assert.equal(x.telefono, '677777777');
  // La pregunta vuelve, pero con lo de ahora ya no hace falta (la app ya no tiene lo del Excel)
  assert.deepEqual(reviewItems(x), []);
});

test('T4b revisión: deshacer la posición del Excel la devuelve a la de antes y vuelve a preguntar', async () => {
  const store = await storeForTests();
  const c = {
    ...newClient({ nombre: 'Bar', telefono: '600000001' }, '2026-12-01T00:00:00.000Z'),
    lat: 40.1, lng: -3.1, geo: 'exacta',
    revisar: { fecha: '2026-12-02T00:00:00.000Z', cambios: [{ field: 'telefono', label: 'Teléfono', despues: '600000002' }], coords: { lat: 40.3, lng: -3.7 } },
  };
  store.state.clients = { [c.id]: c };
  const undoPos = store.resolveReview(c.id, 'excel', ['coords']);
  store.resolveReview(c.id, 'excel', ['telefono']);
  let x = store.state.clients[c.id];
  assert.deepEqual([x.lat, x.lng, x.telefono], [40.3, -3.7, '600000002']);
  assert.equal(x.revisar, undefined);
  store.undoReview(undoPos);
  x = store.state.clients[c.id];
  assert.deepEqual([x.lat, x.lng, x.geo], [40.1, -3.1, 'exacta']);
  assert.deepEqual(x.revisar.coords, { lat: 40.3, lng: -3.7 });
  assert.equal(x.telefono, '600000002'); // el teléfono sigue decidido
  assert.deepEqual(reviewItems(x), []);
});

// ---------- La tabla del ordenador (Tarea 5) ----------
import { filterOptions, sortByText, passesFilters, matchesSearch, searchTerms, valueKey, EMPTY_LABEL } from '../js/tableData.js';
import { selection, headState, showOnMap, mapIds, leaveMap } from '../js/selection.js';
import { visibleSheet } from '../js/excel.js';
import { cellText, sameEdit } from '../js/tableData.js';

test('tabla: pasar por una celda sin escribir no cambia nada (tampoco sus saltos de línea)', () => {
  assert.equal(sameEdit('600\n(solo mañanas)', '600\n(solo mañanas)'), true);
  assert.equal(sameEdit('600(solo mañanas)', '600\n(solo mañanas)'), true); // una caja de una línea quita los saltos
  assert.equal(sameEdit('600(solo mañanas)', '600\r\n(solo mañanas)'), true);
  assert.equal(sameEdit('600 (solo mañanas)', '600\n(solo mañanas)'), false);
  assert.equal(sameEdit('', 'algo'), false);
  assert.equal(sameEdit('Bar', 'Bar '), false); // lo escrito cuenta tal cual
});

test('tabla: lo que enseña cada celda (notas del móvil detrás de su texto, sin fecha)', () => {
  const hoja = sheetFromImport(['Cliente', 'Zona', 'Notas largas'], { nombre: 0, observaciones: 2 }, 0, [], 'x');
  const c = { ...newClient({ nombre: 'Bar', observaciones: 'Abre tarde' }), extra: { Zona: 'Sur' },
    notas: [{ id: 'n', fecha: '2026-01-01', texto: 'Quiere catálogo' }, { id: 'b', fecha: '2026-01-02', texto: 'Borrada', borrada: '2026-01-03' }] };
  const notesCol = notesColumn(hoja);
  assert.deepEqual(hoja.cols.map((col) => cellText(c, col, notesCol)), ['Bar', 'Sur', 'Abre tarde. Quiere catálogo']);
  assert.equal(cellText(c, { id: 'notas-app', title: 'Notas', key: 'notas-app' }, null), 'Quiere catálogo');
  assert.equal(cellText({ ...c, extra: {} }, hoja.cols[1], notesCol), '');
});

test('tabla: valores del filtro como el autofiltro de Excel, con «(Vacías)» al final', () => {
  const opts = filterOptions(['Getafe', 'GETAFE', ' Getafe ', 'Leganés', 'Ávila', 'Ñoño', 'Nava', '', '  ', 'Zamora', '10', '2']);
  assert.deepEqual(opts.map((o) => o.label), ['2', '10', 'Ávila', 'Getafe', 'Leganés', 'Nava', 'Ñoño', 'Zamora', EMPTY_LABEL]);
  assert.equal(EMPTY_LABEL, '(Vacías)');
  const g = opts.find((o) => o.label === 'Getafe');
  assert.equal(g.count, 3); // mayúsculas y espacios de más cuentan como el mismo valor
  assert.equal(g.key, valueKey('GETAFE'));
  assert.equal(opts[opts.length - 1].count, 2);
  assert.equal(opts[opts.length - 1].key, '');
  assert.deepEqual(filterOptions(['a', 'b']).map((o) => o.label), ['a', 'b']); // sin vacías, sin «(Vacías)»
});

test('tabla: ordenar en español (Á con la A, Ñ tras la N, 2 antes que 10) y las vacías siempre al final', () => {
  const rows = ['Óptica', '', 'Bar', 'Ñandú', 'Nube', 'ávila', 'Zapatería', '10', '2'].map((t, i) => ({ t, i }));
  const asc = sortByText(rows, (r) => r.t, 1).map((r) => r.t);
  assert.deepEqual(asc, ['2', '10', 'ávila', 'Bar', 'Nube', 'Ñandú', 'Óptica', 'Zapatería', '']);
  const desc = sortByText(rows, (r) => r.t, -1).map((r) => r.t);
  assert.deepEqual(desc, ['Zapatería', 'Óptica', 'Ñandú', 'Nube', 'Bar', 'ávila', '10', '2', '']);
  // Iguales: se quedan en el orden en que estaban
  const same = sortByText([{ t: 'a', i: 1 }, { t: 'A', i: 2 }, { t: 'á', i: 3 }], (r) => r.t, 1).map((r) => r.i);
  assert.deepEqual(same, [1, 2, 3]);
});

test('tabla: filtros por columna y búsqueda sin tildes', () => {
  const row = { pob: 'GETAFE', tel: '' };
  const textOf = (col) => row[col];
  assert.equal(passesFilters(textOf, {}), true);
  assert.equal(passesFilters(textOf, { pob: new Set(['leganés']) }), true);
  assert.equal(passesFilters(textOf, { pob: new Set(['getafe']) }), false);
  assert.equal(passesFilters(textOf, { tel: new Set(['']) }), false); // «(Vacías)» desmarcada
  assert.equal(passesFilters(textOf, { pob: new Set(['getafe']) }, 'pob'), true); // sin contar su propio filtro
  assert.equal(matchesSearch(['Óptica Ávila', 'Alcalá'], searchTerms('optica alcala')), true);
  assert.equal(matchesSearch(['Óptica Ávila', 'Alcalá'], searchTerms('optica getafe')), false);
  assert.equal(matchesSearch(['x'], searchTerms('  ')), true);
});

test('tabla: selección de filas compartida con el mapa', () => {
  selection.clear();
  selection.set('a', true);
  selection.setMany(['b', 'c'], true);
  selection.set('c', false);
  assert.deepEqual(selection.ids().sort(), ['a', 'b']);
  assert.equal(selection.size(), 2);
  assert.equal(headState(['a', 'b']), 'all');
  assert.equal(headState(['a', 'b', 'x']), 'some');
  assert.equal(headState(['x']), 'none');
  assert.equal(headState([]), 'none');
  selection.keepOnly((id) => id !== 'b'); // borrado o en la papelera
  assert.deepEqual(selection.ids(), ['a']);
  showOnMap(['a', 'z']);
  assert.deepEqual(mapIds(), ['a', 'z']);
  leaveMap();
  assert.equal(mapIds(), null);
  assert.deepEqual(selection.ids(), ['a']); // salir del mapa no toca la selección
  showOnMap([]);
  assert.equal(mapIds(), null);
  selection.clear();
  assert.equal(selection.size(), 0);
});

test('hoja: añadir y quitar columnas mantiene los anchos de cada columna en su sitio', () => {
  const h0 = sheetFromImport(['A', 'B', 'C'], {}, 0, [{ wch: 5 }, { wch: 20 }, { wch: 40 }], '2026-01-01T00:00:00.000Z');
  const { hoja: h1 } = addColumn(h0, 'Zona', 'A', '2026-01-02T00:00:00.000Z');
  assert.deepEqual(h1.cols.map((c) => c.title), ['A', 'Zona', 'B', 'C']);
  assert.deepEqual(h1.widths, [{ wch: 5 }, null, { wch: 20 }, { wch: 40 }]);
  const h2 = removeColumn(h1, 'B', '2026-01-03T00:00:00.000Z');
  assert.deepEqual(h2.widths, [{ wch: 5 }, null, { wch: 40 }]);
  const { hoja: h3 } = addColumn(sheetFromImport(['A'], {}, 0, [], 'x'), 'Fin', null, 'y');
  assert.deepEqual(h3.widths, []); // sin anchos guardados, nada que mover
});

test('tabla: la hoja que se ve (la de siempre si no hay, y «Notas» si su Excel no tiene columna de notas)', () => {
  const c = { ...newClient({ nombre: 'Bar' }), notas: [{ id: 'n', fecha: '2026-01-01', texto: 'Hola' }] };
  const def = visibleSheet([c], null);
  assert.ok(def.cols.some((col) => col.key === 'nombre'));
  assert.ok(def.cols.some((col) => col.key === 'observaciones'));
  const sinNotas = sheetFromImport(['Cliente'], { nombre: 0 }, 0, [], 'x');
  assert.deepEqual(visibleSheet([c], sinNotas).cols.map((col) => col.key), ['nombre', 'notas-app']);
  assert.deepEqual(visibleSheet([{ ...c, notas: [] }], sinNotas).cols.map((col) => col.key), ['nombre']);
  assert.equal(visibleSheet([c], sinNotas).cols.length, 2);
  assert.equal(sinNotas.cols.length, 1); // no toca la guardada
});

test('tabla (store): escribir en una celda', async () => {
  const store = await storeForTests();
  const hoja = sheetFromImport(['Cliente', 'Tel', 'Zona', 'Notas largas'], { nombre: 0, telefono: 1, observaciones: 3 }, 0, [], '2026-01-01T00:00:00.000Z');
  store.state.hoja = hoja;
  const c = { ...newClient({ nombre: 'Bar Luis', telefono: '600', observaciones: 'Abre tarde.' }, '2026-01-01T00:00:00.000Z'),
    notas: [{ id: 'n1', fecha: '2026-01-02T00:00:00.000Z', texto: 'Quiere catálogo' }, { id: 'n2', fecha: '2026-01-03T00:00:00.000Z', texto: 'Paga a 30 días' }] };
  store.state.clients = { [c.id]: c };
  const col = (t) => hoja.cols.find((x) => x.title === t);
  // Nombre vacío: no se guarda
  assert.deepEqual(store.setCell(c.id, col('Cliente'), '   '), { ok: false, motivo: 'nombre' });
  assert.equal(store.state.clients[c.id].nombre, 'Bar Luis');
  // Otra columna: se guarda tal cual y con su fecha
  assert.deepEqual(store.setCell(c.id, col('Tel'), '916 00 00 00 y 600'), { ok: true });
  assert.equal(store.state.clients[c.id].telefono, '916 00 00 00 y 600');
  assert.ok(store.state.clients[c.id].mod.telefono > '2026-01-01T00:00:00.000Z');
  // Columna propia
  store.setCell(c.id, col('Zona'), 'Sur');
  assert.equal(store.state.clients[c.id].extra.Zona, 'Sur');
  assert.ok(store.state.clients[c.id].mod['extra:Zona']);
  // Vaciar otra celda la deja vacía
  store.setCell(c.id, col('Zona'), '');
  assert.equal(store.state.clients[c.id].extra.Zona || '', '');
  // Celda de notas: su texto y detrás las notas del móvil; lo que ya no es nota pasa a su texto
  const notas = col('Notas largas');
  const before = JSON.stringify(store.state.clients[c.id]);
  assert.equal(joinNotes(c.observaciones, c.notas), 'Abre tarde. Quiere catálogo. Paga a 30 días');
  assert.deepEqual(store.setCell(c.id, notas, 'Abre tarde. Quiere catálogo. Paga a 30 días'), { ok: true });
  assert.equal(JSON.stringify(store.state.clients[c.id]), before, 'sin cambios no se toca nada');
  // Escribir delante de las notas: las dos siguen siendo notas
  store.setCell(c.id, notas, 'Abre tarde. Cierra en agosto. Quiere catálogo. Paga a 30 días');
  let x = store.state.clients[c.id];
  assert.equal(x.observaciones, 'Abre tarde. Cierra en agosto');
  assert.deepEqual(x.notas.filter((n) => !n.borrada).map((n) => n.id), ['n1', 'n2']);
  // Cambiar una nota: pasa a ser su texto (sin duplicarse) y lo que se ve es lo escrito
  store.setCell(c.id, notas, 'Abre tarde. Quiere catálogo grande. Paga a 30 días');
  x = store.state.clients[c.id];
  assert.equal(x.observaciones, 'Abre tarde. Quiere catálogo grande');
  assert.deepEqual(x.notas.filter((n) => !n.borrada).map((n) => n.id), ['n2']);
  assert.equal(joinNotes(x.observaciones, x.notas), 'Abre tarde. Quiere catálogo grande. Paga a 30 días');
  // Su texto con punto final se conserva tal cual (prevBase)
  store.setCell(c.id, notas, 'Nuevo texto.');
  x = store.state.clients[c.id];
  assert.equal(x.observaciones, 'Nuevo texto.');
  assert.deepEqual(x.notas.filter((n) => !n.borrada).map((n) => n.id), []);
  assert.deepEqual(store.setCell('no-existe', notas, 'x'), { ok: false });
});

test('tabla (store): columnas nuevas, renombrar y quitar (con lo escrito en ellas)', async () => {
  const store = await storeForTests();
  const a = newClient({ nombre: 'Bar' }, '2026-01-01T00:00:00.000Z');
  const b = newClient({ nombre: 'Taller' }, '2026-01-01T00:00:00.000Z');
  store.state.clients = { [a.id]: a, [b.id]: b };
  store.state.hoja = null;
  // Sin hoja (nunca se cargó un Excel): se monta con las columnas de siempre
  const zona = store.addSheetColumn('Zona', 'poblacion');
  const titles = store.state.hoja.cols.map((c) => c.title);
  assert.equal(titles[titles.indexOf('Población') + 1], 'Zona');
  assert.ok(store.state.hoja.mod);
  const mod1 = store.state.hoja.mod;
  store.setCell(a.id, zona, 'Sur');
  store.renameSheetColumn(zona.id, 'Área');
  const col = store.state.hoja.cols.find((c) => c.id === zona.id);
  assert.equal(col.title, 'Área');
  assert.equal(col.key, zona.key);
  assert.ok(store.state.hoja.mod >= mod1);
  assert.equal(store.state.clients[a.id].extra[zona.id], 'Sur');
  // Quitarla: fuera de la hoja y fuera de cada cliente, con fecha para que se sincronice
  store.removeSheetColumn(zona.id);
  assert.ok(!store.state.hoja.cols.some((c) => c.id === zona.id));
  assert.equal(zona.id in store.state.clients[a.id].extra, false);
  assert.ok(store.state.clients[a.id].mod['extra:' + zona.id]);
  assert.equal(store.state.clients[b.id].mod, undefined); // el que no tenía nada no cambia
  // Quitar una columna de un dato (teléfono) no borra el dato: sigue en la ficha
  store.setCell(a.id, store.state.hoja.cols.find((c) => c.key === 'telefono'), '600');
  store.removeSheetColumn(store.state.hoja.cols.find((c) => c.key === 'telefono').id);
  assert.equal(store.state.clients[a.id].telefono, '600');
});

test('tabla (store): añadir un cliente vacío', async () => {
  const store = await storeForTests();
  store.state.clients = {};
  const id = store.addEmptyClient();
  const c = store.state.clients[id];
  assert.equal(c.nombre, 'Cliente nuevo');
  assert.equal(c.origen, 'manual');
  assert.equal(c.geo, 'fallo'); // sin dirección todavía: no se busca en el mapa
  assert.ok(!c.borrado);
});

test('ficha: columnas propias con el título actual de la hoja y en su orden', () => {
  const hoja = { cols: [
    { id: 'Columna A', title: '', key: 'extra:Columna A' },
    { id: 'Nombre', title: 'Cliente', key: 'nombre' },
    { id: 'z', title: 'Área', key: 'extra:z' },
    { id: 'Columna C', title: '', key: 'extra:Columna C' },
    { id: 'y', title: 'Vacía', key: 'extra:y' },
  ] };
  const c = { extra: { z: 'Sur', 'Columna A': '12', 'Columna C': 'texto', y: '', quitada: 'x' } };
  assert.deepEqual(fichaExtras(c, hoja), [['#', '12'], ['Área', 'Sur'], ['#', 'texto']]);
  assert.equal(fichaExtras(c, null), null);
});

// ---------- Lista: cabeceras por letra ----------

test('letras: la letra de cada cliente (sin tildes, Ñ aparte, números y símbolos en Otros)', () => {
  assert.equal(letterOf('Ácaro Limpiezas'), 'A');
  assert.equal(letterOf('abogados'), 'A');
  assert.equal(letterOf('  Él y Ella'), 'E');
  assert.equal(letterOf('3GH Instalaciones'), 'Otros');
  assert.equal(letterOf('(Bar) La Esquina'), 'Otros');
  assert.equal(letterOf('«Kiosco»'), 'Otros');
  assert.equal(letterOf('Ñu Distribuciones'), 'Ñ');
  assert.equal(letterOf('ñandú'), 'Ñ');
  assert.equal(letterOf('Nuria'), 'N');
  assert.equal(letterOf('Çava'), 'C');
  assert.equal(letterOf('Über'), 'U');
  assert.equal(letterOf(''), 'Otros');
  assert.equal(letterOf(null), 'Otros');
  assert.equal(letterOf(undefined), 'Otros');
  assert.equal(letterOf(2024), 'Otros');
});

test('letras: agrupar con «Otros» primero, Ñ tras N y cada grupo de la A a la Z', () => {
  const cs = ['Zapatería Luz', 'Ñu Distribuciones', '3GH Instalaciones', 'Ácaro Limpiezas', 'Nuria Peluquería', 'abeto Muebles', '24 Horas Kiosco', 'Óptica Sol', 'Bar Pepe']
    .map((nombre, i) => ({ id: 'c' + i, nombre }));
  const g = groupByLetter(cs);
  assert.deepEqual(g.map((x) => x.letra), ['Otros', 'A', 'B', 'N', 'Ñ', 'O', 'Z']);
  assert.deepEqual(g[0].clientes.map((c) => c.nombre), ['24 Horas Kiosco', '3GH Instalaciones']);
  assert.deepEqual(g[1].clientes.map((c) => c.nombre), ['abeto Muebles', 'Ácaro Limpiezas']);
  assert.equal(g.reduce((n, x) => n + x.clientes.length, 0), cs.length); // no se pierde ninguno
  assert.deepEqual(groupByLetter([]), []);
  // Sin «Otros» si nadie empieza por número o símbolo
  assert.equal(groupByLetter([{ nombre: 'Bar' }, { nombre: 'Asador' }])[0].letra, 'A');
  // El orden de las letras: Otros, A…N, Ñ, O…Z
  assert.equal(LETRAS[0], 'Otros');
  assert.equal(LETRAS.indexOf('Ñ'), LETRAS.indexOf('N') + 1);
  assert.equal(LETRAS.length, 28);
});

test('papelera: por día de borrado, el más reciente arriba, «Hoy», «Ayer», fecha y «Antes»', () => {
  const now = new Date(2026, 11, 18, 10, 30); // 18 de diciembre de 2026, hora local
  const at = (y, m, d, hh = 12, mm = 0) => new Date(y, m, d, hh, mm).toISOString();
  const cs = [
    { id: 'a', nombre: 'Ayer Tarde', borrado: at(2026, 11, 17, 19) },
    { id: 'b', nombre: 'Hoy Pronto', borrado: at(2026, 11, 18, 8) },
    { id: 'c', nombre: 'Sin Fecha', borrado: true },
    { id: 'd', nombre: 'Hoy Ahora', borrado: at(2026, 11, 18, 10, 15) },
    { id: 'e', nombre: 'Día Quince', borrado: at(2026, 11, 15) },
    { id: 'f', nombre: 'Año Pasado', borrado: at(2025, 2, 3) },
    { id: 'g', nombre: 'Ayer Mañana', borrado: at(2026, 11, 17, 9) },
    { id: 'h', nombre: 'Reloj Adelantado', borrado: at(2026, 11, 19, 9) }, // de un aparato con la hora adelantada
    { id: 'i', nombre: 'Basura', borrado: 'no es una fecha' },
  ];
  const g = groupByDay(cs, now);
  assert.deepEqual(g.map((x) => x.dia), ['Hoy', 'Ayer', '15 de diciembre', '3 de marzo de 2025', 'Antes']);
  assert.deepEqual(g[0].clientes.map((c) => c.id), ['h', 'd', 'b']);
  assert.deepEqual(g[1].clientes.map((c) => c.id), ['a', 'g']);
  assert.deepEqual(g[4].clientes.map((c) => c.nombre), ['Basura', 'Sin Fecha']);
  assert.equal(g.reduce((n, x) => n + x.clientes.length, 0), cs.length); // no se pierde ninguno
  assert.deepEqual(groupByDay([], now), []);
  // Sin «Antes» si todos tienen fecha
  assert.deepEqual(groupByDay([cs[0]], now).map((x) => x.dia), ['Ayer']);
});

// ---------- Revisión final de la tabla: arreglos ----------
import { readFileSync } from 'node:fs';
import { defaultSheet } from '../js/excel.js';
import { restoredSheet } from '../js/history.js';
import { MAX_RUTINA, MAX_DETALLES_RUTINA } from '../js/avisos.js';
import { saveOnLeave } from '../js/views/tableCells.js';
import { planTiles, LIMIT_TILES, LIMIT_BYTES, FONTS, RANGES, PLAN_ZOOMS, planVersion, isMapComplete, isOnMobileData, mapSaveState, mapStatusText, mapRowText, savedDateText, savedAfterPass, MAX_AGE_DAYS } from '../js/tilePlan.js';

// Su Excel con anchos de columna, como el de verdad
const ANCHOS = [4, 34, 30, 14, 8, 14, 12, 16, 60];
function libroConAnchos(aoa, ref) {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (ref) ws['!ref'] = ref;
  ws['!cols'] = ANCHOS.map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}
function filasDe(buf) {
  const wb = XLSX.read(buf, { type: 'array', cellStyles: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return { ws, rows: XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true }) };
}
const TITULOS_TERR = ['', 'Account Name', 'Primary Address Line 1', 'Primary City', 'CP', 'Phone Number', 'Reference Field 1', 'TELÉFONO', OBSERV];

test('I-1: instalación anterior (hoja de la última carga): al subir su Excel, el descargado sale con sus filas de arriba y sus anchos', () => {
  // Lo que tiene una instalación que cargó su Excel antes de que existiera la hoja
  const { clients } = primeraTerr();
  const a = analyzeSheet(readWorkbook(libro(TERR, 'A1:I6'), XLSX)[0]);
  const hoja = sheetFromMeta({ importHeaders: a.headers, importMapping: a.mapping, lastImport: D1 }, D1);
  assert.equal(hoja.origen, 'meta');
  assert.equal(hoja.topRows, 0);
  const { plan, st } = subir(libroConAnchos(TERR, 'A1:I6'), { clients, hoja });
  assert.ok(plan.hoja, 'la hoja toma la forma de su Excel');
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(st.hoja.topRows, 2);
  assert.equal(st.hoja.origen, undefined, 'ya tiene la forma de su Excel');
  assert.ok(st.hoja.mod > hoja.mod);
  const { ws, rows } = filasDe(descargar(st));
  assert.ok(rows[0].every((v) => v === '') && rows[1].every((v) => v === ''));
  assert.deepEqual(rows[2].slice(0, 9), TITULOS_TERR, 'la fila de títulos en la 3');
  assert.deepEqual(ws['!cols'].slice(0, 9).map((c) => c.wch), ANCHOS, 'con sus anchos');
  // El mismo archivo otra vez: nada que cambiar
  assert.equal(subir(libroConAnchos(TERR, 'A1:I6'), st, D5).plan.hoja, null);
});

test('I-1: hoja de siempre (columnas tocadas antes de cargar su Excel): su Excel pone sus títulos y su orden; la columna de la app se queda en su sitio', () => {
  const { clients } = primeraTerr();
  const hoja = defaultSheet(Object.values(clients));
  assert.equal(hoja.origen, 'defecto');
  const { hoja: conZona, col } = addColumn(hoja, 'Zona', 'poblacion', D2);
  assert.equal(conZona.origen, 'defecto');
  cambiarEnApp(porNombre(clients, 'Bar Luis'), { ['extra:' + col.id]: 'Sur' }, D2);
  const { plan, st } = subir(libroConAnchos(TERR, 'A1:I6'), { clients, hoja: conZona });
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(st.hoja.origen, undefined);
  assert.equal(st.hoja.topRows, 2);
  // Sus columnas con sus títulos y en su orden; «Zona» detrás de la población, como estaba.
  // «Código», «Persona de contacto» y «Correo» no están en su Excel ni tienen nada: fuera.
  assert.deepEqual(st.hoja.cols.map((c) => c.title), [...TITULOS_TERR.slice(0, 4), 'Zona', ...TITULOS_TERR.slice(4)]);
  assert.deepEqual(st.hoja.widths.map((w) => w && w.wch), [...ANCHOS.slice(0, 4), null, ...ANCHOS.slice(4)]);
  const { rows } = filasDe(descargar(st));
  assert.deepEqual(rows[2].slice(0, 10), st.hoja.cols.map((c) => c.title));
  assert.equal(rows.find((r) => r[1] === 'Bar Luis')[4], 'Sur', 'lo escrito en la columna de la app sigue ahí');
});

test('I-1: hoja que ya tiene la forma de su Excel: su Excel trae las filas de arriba y los anchos, sin deshacer un título cambiado en la app', () => {
  const st0 = primeraTerr(); // su Excel sin anchos
  const ciudad = st0.hoja.cols.find((c) => c.title === 'Primary City');
  const hoja = renameColumn(st0.hoja, ciudad.id, 'Ciudad', D2);
  const terr = [[], ...TERR]; // ahora con tres filas encima de los títulos
  const { plan, st } = subir(libroConAnchos(terr, 'A1:I7'), { clients: st0.clients, hoja });
  assert.ok(plan.hoja);
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(st.hoja.topRows, 3);
  assert.deepEqual(st.hoja.cols.map((c) => c.title), hoja.cols.map((c) => c.title), 'el título de la app se queda');
  assert.deepEqual(st.hoja.widths.map((w) => w && w.wch), ANCHOS);
  assert.ok(st.hoja.mod > hoja.mod);
  // El Excel que saca la app (con su hoja escondida) no cambia la forma
  assert.equal(subir(descargar(st, D5), st, D6).plan.hoja, null);
});

test('M-4: la hoja después de subir va detrás de la guardada aunque esa venga de un reloj adelantado', () => {
  const st = primeraTerr();
  st.hoja = { ...st.hoja, mod: '2027-01-01T00:00:00.000Z' };
  const terr = TERR.map((r, i) => (i === 2 ? [...r, 'Zona'] : i > 2 ? [...r, 'Norte'] : r));
  const { plan } = subir(libro(terr, 'A1:J6'), st);
  assert.ok(plan.hoja.cols.some((c) => c.title === 'Zona'));
  assert.ok(plan.hoja.mod > st.hoja.mod, 'gana al unir con la de antes');
  // `datos volver`: la hoja de esa versión vuelve detrás de la de ahora
  const ahora = { cols: [], mod: '2027-01-01T00:00:00.000Z' };
  const vuelta = restoredSheet({ cols: [{ id: 'a', title: 'A', key: 'extra:a' }], mod: D1 }, ahora, D4);
  assert.deepEqual(vuelta.cols, [{ id: 'a', title: 'A', key: 'extra:a' }]);
  assert.ok(vuelta.mod > ahora.mod);
  assert.equal(restoredSheet({ cols: [], mod: D1 }, { cols: [], mod: D1 }, D4).mod, D4);
  assert.equal(restoredSheet(null, ahora, D4), ahora, 'una versión sin hoja deja la de ahora');
});

test('I-2: renombrar una columna en la app y subir su Excel viejo no la duplica', () => {
  const terr = TERR.map((r, i) => (i < 3 ? r : r.map((v, j) => (j === 6 ? ['Norte', 'Sur', 'Este'][i - 3] : v))));
  const st0 = primeraCarga(terr, 'A1:I6');
  const col = st0.hoja.cols.find((c) => c.title === 'Reference Field 1');
  const st = { clients: st0.clients, hoja: renameColumn(st0.hoja, col.id, 'Zona', D2) };
  const { plan, st: st2 } = subir(libro(terr, 'A1:I6'), st);
  assert.equal(plan.hoja, null, 'no sale otra columna');
  assert.equal(plan.resumen.cambiados, 0, 'ningún cliente cambiado');
  assert.equal(plan.columnas.find((c) => c.titulo === 'Reference Field 1').id, col.id);
  // Lo que cambie luego en esa columna de su Excel entra en la columna renombrada
  const terr2 = terr.map((r) => r.slice());
  terr2[3][6] = 'Oeste';
  const r2 = subir(libro(terr2, 'A1:I6'), st2, D5);
  assert.equal(r2.plan.hoja, null);
  assert.equal(r2.plan.resumen.cambiados, 1);
  assert.equal(porNombre(r2.st.clients, 'Bar Luis').extra[col.id], 'Oeste');
});

test('I-3: volver atrás en el historial devuelve todas las columnas propias cambiadas, sea cual sea el orden de sus textos', () => {
  const old = { bar: { ...cli('bar', {}, D1), extra: { Zona: 'Norte', Ruta: 'Z' } } };
  const current = JSON.parse(JSON.stringify(old));
  cambiarEnApp(current.bar, { 'extra:Zona': 'Sur', 'extra:Ruta': 'A' }, D2); // desde la tabla
  const r = restoreClients(current, old, D3);
  assert.deepEqual(r.bar.extra, { Zona: 'Norte', Ruta: 'Z' });
  // Al unir con el otro aparato, que aún tiene lo de antes de volver atrás, gana la vuelta atrás
  assert.deepEqual(mergeClients(current, r).clients.bar.extra, { Zona: 'Norte', Ruta: 'Z' });
  assert.deepEqual(mergeClients(r, current).clients.bar.extra, { Zona: 'Norte', Ruta: 'Z' });
  // Una columna que no existía entonces se vacía también en el otro aparato
  const conNueva = JSON.parse(JSON.stringify(current));
  cambiarEnApp(conNueva.bar, { 'extra:Nueva': 'x' }, D2);
  const r2 = restoreClients(conNueva, old, D3);
  assert.deepEqual(mergeClients(conNueva, r2).clients.bar.extra, { Zona: 'Norte', Ruta: 'Z' });
});

test('M-3: la copia de seguridad lleva la hoja; al unirla vuelven sus columnas y una copia antigua sin hoja se sigue uniendo', async () => {
  const store = await storeForTests();
  const c = newClient({ nombre: 'Bar' }, D1);
  const hoja = sheetFromImport(['Cliente', 'Zona'], { nombre: 0 }, 2, [{ wch: 30 }, { wch: 12 }], D2);
  store.state.clients = { [c.id]: c };
  store.state.hoja = hoja;
  const copia = JSON.parse(JSON.stringify(store.backupData()));
  assert.deepEqual(copia.hoja, hoja);
  // Otro aparato sin sincronizar: con la copia salen sus columnas
  store.state.clients = {};
  store.state.hoja = null;
  let stats = store.mergeBackup(copia);
  assert.equal(stats.nuevos, 1);
  assert.equal(store.state.clients[c.id].nombre, 'Bar');
  assert.deepEqual(store.state.hoja, hoja);
  // Una hoja más nueva aquí no se pisa con la de la copia
  const nueva = renameColumn(hoja, 'Zona', 'Área', D4);
  store.state.hoja = nueva;
  store.mergeBackup(copia);
  assert.equal(store.state.hoja, nueva);
  // Copia de antes (sin hoja): se unen los clientes y la hoja se queda
  const otro = newClient({ nombre: 'Taller' }, D1);
  stats = store.mergeBackup({ app: 'mis-clientes', version: 1, clients: { [otro.id]: otro } });
  assert.equal(stats.nuevos, 1);
  assert.ok(store.state.clients[otro.id] && store.state.clients[c.id]);
  assert.equal(store.state.hoja, nueva);
});

test('M-6: al cerrar la pestaña o esconder la ventana se guarda lo escrito en la celda abierta', () => {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const log = [];
  let open = true;
  const editor = { editing: () => open, close: (keep) => { log.push('cerrar:' + keep); open = false; } };
  const stop = saveOnLeave(editor, () => log.push('guardar'), win, doc);
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(log, [], 'visible: nada');
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(log, ['cerrar:true', 'guardar']);
  open = true;
  win.dispatchEvent(new Event('pagehide'));
  assert.deepEqual(log, ['cerrar:true', 'guardar', 'cerrar:true', 'guardar']);
  win.dispatchEvent(new Event('pagehide'));
  assert.equal(log.length, 4, 'sin celda abierta no hace nada');
  // Al salir de la tabla se quitan
  open = true;
  stop();
  win.dispatchEvent(new Event('pagehide'));
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(log.length, 4);
});

test('M-7: los textos no prometen lo que la app ya no hace', () => {
  const leer = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  assert.ok(!leer('js/views/moreView.js').includes('notas, visitas y posiciones'));
  assert.ok(!leer('js/views/importView.js').includes('tus notas y visitas no se tocan'));
  assert.ok(!leer('README.md').includes('más notas, última visita y posición'));
});

test('M-8: los informes de subidas normales son pequeños y no echan a los de errores', () => {
  const st = primeraTerr();
  const taller = porNombre(st.clients, 'Taller Paco');
  const sinTaller = TERR.filter((r) => r[1] !== 'Taller Paco');
  // Subida normal: de los que faltan, solo cuántos y sus ids
  const av = uploadAviso(subir(libro(sinTaller, 'A1:I5'), st).plan);
  assert.equal(av.tipo, 'subida-informe');
  assert.deepEqual(av.detalles.faltan, { n: 1, ids: [taller.id] });
  // Con filas en pausa el informe sigue con todo
  const conPausa = [...sinTaller, [9, '', 'Calle Nueva 9', 'Getafe', '28901', '', '', '', '']];
  const plan = planDe(libro(conPausa, 'A1:I6'), st);
  const av2 = uploadAviso(plan);
  assert.equal(av2.tipo, 'subida-filas-en-pausa');
  assert.equal(av2.detalles.faltan[0].nombre, 'Taller Paco');
  assert.ok(av2.detalles.pausadas[0].valores.some((v) => v.valor === 'Calle Nueva 9'));
  // Tope más bajo para los informes normales que para los de errores
  const bytes = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
  const grande = { filas: 'x'.repeat(30000) };
  assert.ok(MAX_DETALLES_RUTINA < MAX_DETALLES);
  assert.ok(bytes(makeAviso({ tipo: 'subida-informe', mensaje: 'x', detalles: grande }, D4).detalles) <= MAX_DETALLES_RUTINA);
  assert.deepEqual(makeAviso({ tipo: 'subida-filas-en-pausa', mensaje: 'x', detalles: grande }, D4).detalles, grande);
  // 5 errores y luego 60 subidas normales: los errores siguen ahí
  const mk = (i, tipo) => ({ id: tipo + i, fecha: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), tipo, mensaje: 'm', detalles: {}, aparato: 'ordenador' });
  const errores = Array.from({ length: 5 }, (_, i) => mk(i, 'subida-parada'));
  let lista = errores;
  for (let i = 10; i < 70; i++) lista = mergeAvisos(lista, [mk(i, 'subida-informe')]);
  assert.deepEqual(lista.filter((x) => x.tipo === 'subida-parada').map((x) => x.id), errores.map((x) => x.id));
  assert.equal(lista.filter((x) => x.tipo === 'subida-informe').length, MAX_RUTINA);
  assert.equal(lista[lista.length - 1].id, 'subida-informe69', 'los normales que quedan son los últimos');
  assert.deepEqual(mergeAvisos(lista, errores).map((x) => x.id), lista.map((x) => x.id), 'unir otra vez no cambia nada');
});

test('M-10: el mapa sin conexión de toda la Comunidad cabe en una sola descarga dentro de las normas de OpenFreeMap', () => {
  // https://openfreemap.org/tos/: como mucho 3.000 trozos y 50 MB por descarga
  assert.equal(LIMIT_TILES, 3000);
  assert.equal(LIMIT_BYTES, 50 * 1024 * 1024);
  assert.equal(PLAN_ZOOMS, '6-13');
  const plan = planTiles();
  assert.equal(plan.length, 1952);
  assert.ok(plan.length + FONTS.length * RANGES.length <= LIMIT_TILES, 'con las letras del mapa, también');
  // De lejos a cerca: si se llega al límite de tamaño, lo que queda es lo del zoom más cercano
  const zs = plan.map((t) => Number(t.split('/')[0]));
  assert.ok(zs.every((z, i) => i === 0 || z >= zs[i - 1]), 'ordenados por zoom');
  assert.equal(zs[0], 6);
  assert.equal(zs[zs.length - 1], 13);
  assert.equal(new Set(plan).size, plan.length, 'sin repetir');
});

test('su Excel tal cual viene (la hoja dice que empieza en A3): las dos filas vacías de arriba vuelven al descargarlo', () => {
  // Por la carga de verdad: subir su Excel con el rango como en su archivo
  const st = primeraCarga(TERR, 'A3:I6');
  assert.equal(st.hoja.topRows, 2);
  const { rows } = filasDe(descargar(st));
  assert.ok(rows[0].every((v) => v === '') && rows[1].every((v) => v === ''), 'las dos filas vacías de arriba');
  assert.deepEqual(rows[2].slice(0, 9), TITULOS_TERR);
  // Los anchos: los que tiene el suyo se copian; donde el suyo no tiene, el de siempre de Excel
  const ws0 = XLSX.utils.aoa_to_sheet(TERR);
  ws0['!ref'] = 'A3:I6';
  ws0['!cols'] = [undefined, { wch: 34 }, { wch: 30 }];
  const wb0 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb0, ws0, 'Hoja1');
  const s = readWorkbook(XLSX.write(wb0, { bookType: 'xlsx', type: 'array' }), XLSX)[0];
  const a = analyzeSheet(s);
  assert.equal(a.headerIdx, 2);
  assert.equal(a.headers[1], 'Account Name', 'la columna A sigue siendo la A');
  const clients = applyImport({}, diffImport({}, buildRecords(s, a, a.mapping)), {}).clients;
  const hoja = sheetFromImport(a.headers, a.mapping, a.headerIdx, s.widths, D1);
  const ws = XLSX.read(exportWorkbook(Object.values(clients), XLSX, hoja, D2, 'Hoja1'), { type: 'array', cellStyles: true }).Sheets.Hoja1;
  const cols = ws['!cols'] || [];
  assert.ok(!(cols[0] && (cols[0].wch || cols[0].width)), 'la A sin ancho, como en el suyo');
  assert.equal(Math.round(cols[1].wch), 34);
  assert.equal(Math.round(cols[2].wch), 30);
  assert.ok(!(cols[3] && (cols[3].wch || cols[3].width)));
});

test('mapa sin internet: nunca se guarda solo, solo al pulsar; con datos del móvil se pregunta', () => {
  assert.equal(isOnMobileData(null), false, 'el navegador no lo dice (iPhone, Firefox)');
  assert.equal(isOnMobileData({}), false);
  assert.equal(isOnMobileData({ type: 'wifi', saveData: false }), false);
  assert.equal(isOnMobileData({ type: 'cellular' }), true, 'datos del móvil');
  assert.equal(isOnMobileData({ type: 'wifi', saveData: true }), true, 'ahorro de datos');
  // Ya no hay nada que decida guardar solo
  const plan = readFileSync(new URL('../js/tilePlan.js', import.meta.url), 'utf8');
  assert.ok(!/autoSaveDecision|shouldAutoSave/.test(plan));
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.ok(!/autoSave|saveMap|mapSave/.test(main), 'main.js no lanza ninguna descarga del mapa');
  const ms = readFileSync(new URL('../js/mapSave.js', import.meta.url), 'utf8');
  assert.ok(!/addEventListener\('online'|requestIdleCallback|setTimeout\(/.test(ms), 'ni al volver la conexión ni al rato de abrir');
});

const HOY = new Date('2026-12-21T12:00:00Z');
const hace = (dias) => new Date(HOY.getTime() - dias * 86400000).toISOString();

test('mapa sin internet: qué dice Ajustes (la línea y el botón)', () => {
  const plan = planVersion();
  const txt = (saved, extra = {}) => [mapStatusText({ saved, plan, now: HOY, ...extra }), mapRowText({ saved, plan, now: HOY })];
  assert.deepEqual(txt(null), ['Mapa sin internet: sin guardar', 'Guardar el mapa sin internet']);
  assert.deepEqual(txt(null, { busy: true, pct: 40 })[0], 'Mapa sin internet: guardándose, 40 %');
  const entero = { plan, completo: true, pendientes: 0, guardado: '2026-12-21T09:00:00Z', fecha: '2026-12-21T09:00:00Z' };
  assert.deepEqual(txt(entero), ['Mapa sin internet: guardado el 21 de diciembre', 'Guardar el mapa sin internet']);
  // A medias (llegó al límite, se cortó la conexión o se cerró la app): se sigue al volver a pulsar
  assert.deepEqual(txt({ plan, completo: false, pendientes: 300 }), ['Mapa sin internet: sin guardar', 'Seguir guardando el mapa sin internet']);
  // Con más de 90 días conviene actualizarlo
  const viejo = { ...entero, guardado: hace(MAX_AGE_DAYS + 1), fecha: hace(MAX_AGE_DAYS + 1) };
  assert.equal(mapSaveState({ saved: viejo, plan, now: HOY }).kind, 'old');
  assert.deepEqual(txt(viejo), ['Mapa sin internet: guardado el 21 de septiembre (conviene actualizarlo)', 'Actualizar el mapa sin internet']);
  assert.equal(mapSaveState({ saved: { ...entero, guardado: hace(MAX_AGE_DAYS - 1) }, plan, now: HOY }).kind, 'saved', 'con 89 días aún no');
  // Actualizándolo, a medias: lo de antes sigue ahí
  assert.deepEqual(txt({ ...viejo, completo: false, desde: hace(1) }), ['Mapa sin internet: guardado el 21 de septiembre (conviene actualizarlo)', 'Seguir guardando el mapa sin internet']);
  // Lo guardado con otro plan (hasta el zoom 14, o el de la versión con botón por clientes) no cuenta
  assert.deepEqual(txt({ plan: 'z6-14|otro|9000|1', completo: true, fecha: hace(2) }), ['Mapa sin internet: sin guardar', 'Guardar el mapa sin internet']);
  assert.deepEqual(txt({ completo: true, fecha: hace(2) }), ['Mapa sin internet: sin guardar', 'Guardar el mapa sin internet']);
  // Guardado por una versión anterior de este plan sin «guardado»: vale su fecha
  assert.equal(mapStatusText({ saved: { plan, completo: true, fecha: '2026-12-01T10:00:00Z' }, plan, now: HOY }), 'Mapa sin internet: guardado el 1 de diciembre');
  assert.equal(savedDateText('2025-11-03T12:00:00Z', HOY), '3 de noviembre de 2025', 'con el año si no es este');
});

test('mapa sin internet: cuándo cuenta como guardado', () => {
  assert.equal(isMapComplete({ pendientes: 0, total: 1961 }), true);
  assert.equal(isMapComplete({ pendientes: 15, total: 1961 }), true, 'unos pocos fallos de red');
  assert.equal(isMapComplete({ pendientes: 21, total: 1961 }), false, 'más del 1 %');
  assert.equal(isMapComplete({ pendientes: 900, total: 1961, stoppedBySize: true }), false, 'llegó a los 50 MB: a medias, se sigue con otra pulsación');
  assert.equal(isMapComplete({ pendientes: 0, total: 1961, cancelado: true }), false, 'parado');
});

test('mapa sin internet: lo que se guarda al acabar cada descarga', () => {
  const plan = planVersion();
  const base = { plan, total: 1961, bytes: 1000 };
  // Primera vez, entera
  const a = savedAfterPass({ ...base, prev: null, now: '2026-12-21T10:00:00.000Z', pendientes: 0 });
  assert.equal(a.completo, true);
  assert.equal(a.guardado, '2026-12-21T10:00:00.000Z');
  assert.equal(a.desde, null);
  // Se cortó a medias y luego se siguió: guardado al acabar
  const b = savedAfterPass({ ...base, prev: null, now: '2026-12-21T10:00:00.000Z', pendientes: 900, cancelado: true });
  assert.equal(b.completo, false);
  assert.equal(b.guardado, null);
  assert.equal(savedAfterPass({ ...base, prev: b, now: '2026-12-22T10:00:00.000Z', pendientes: 0 }).guardado, '2026-12-22T10:00:00.000Z');
  // Volver a pulsar con uno entero solo completa huecos: sigue siendo del día que se guardó
  assert.equal(savedAfterPass({ ...base, prev: a, now: '2027-01-10T10:00:00.000Z', pendientes: 0 }).guardado, a.guardado);
  // Actualizar uno viejo: a medias se queda la fecha de antes y de cuándo empezó; al acabar, la nueva
  const viejo = { ...a, guardado: '2026-08-01T10:00:00.000Z' };
  const c = savedAfterPass({ ...base, prev: viejo, now: '2026-12-21T10:00:00.000Z', desde: '2026-12-21T09:59:00.000Z', pendientes: 1200, cancelado: true });
  assert.deepEqual([c.completo, c.guardado, c.desde], [false, '2026-08-01T10:00:00.000Z', '2026-12-21T09:59:00.000Z']);
  const d = savedAfterPass({ ...base, prev: c, now: '2026-12-21T11:00:00.000Z', desde: c.desde, pendientes: 0 });
  assert.deepEqual([d.completo, d.guardado, d.desde], [true, '2026-12-21T11:00:00.000Z', null]);
  // Lo de otro plan no cuenta
  assert.equal(savedAfterPass({ ...base, prev: { ...viejo, plan: 'z6-14|x' }, now: '2026-12-21T10:00:00.000Z', pendientes: 0 }).guardado, '2026-12-21T10:00:00.000Z');
});

// ---------- Su Excel, sus nombres (Tarea 6) ----------

test('T6: primera carga de su Excel: la columna de notas se llama «Observaciones» y su id es la cabecera', () => {
  const st = primeraTerr();
  const notas = notesColumn(st.hoja);
  assert.equal(notas.title, 'Observaciones');
  assert.equal(notas.id, LONG);
  assert.equal(st.hoja.cols[0].title, '', 'la columna sin título sigue sin título en la hoja');
});

test('T6: subir su Excel antiguo después: sin columna repetida ni cambios falsos', () => {
  const st = primeraTerr();
  const { plan, st: st2 } = subir(libro(TERR, 'A1:I6'), st, D5);
  assert.equal(plan.hoja, null, 'la hoja no cambia');
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(plan.resumen.nuevos, 0);
  assert.equal(plan.choques.length, 0);
  assert.equal(st2.hoja.cols.length, st.hoja.cols.length);
  assert.equal(st2.hoja.cols.filter((c) => c.key === 'observaciones').length, 1);
});

test('T6: hoja de una instalación anterior (meta) se rehace con «Observaciones» y su Excel antiguo se reconoce por el id', () => {
  const { clients } = primeraTerr();
  const a = analyzeSheet(readWorkbook(libro(TERR, 'A1:I6'), XLSX)[0]);
  const hoja = sheetFromMeta({ importHeaders: a.headers, importMapping: a.mapping, lastImport: D1 }, D1);
  const { plan, st } = subir(libroConAnchos(TERR, 'A1:I6'), { clients, hoja });
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(notesColumn(st.hoja).title, 'Observaciones');
  assert.equal(notesColumn(st.hoja).id, LONG);
  assert.equal(st.hoja.cols.filter((c) => c.key === 'observaciones').length, 1);
  assert.equal(subir(libroConAnchos(TERR, 'A1:I6'), st, D5).plan.hoja, null);
});

test('T6: un título normal de notas o una columna que él renombró en la app no se tocan', () => {
  for (const t of ['Notas', 'Observaciones', 'Comentarios']) {
    const h = sheetFromImport(['Nombre', t], { nombre: 0, observaciones: 1 }, 0, [], D1);
    assert.equal(notesColumn(h).title, t);
  }
  const st = primeraTerr();
  const hoja = renameColumn(st.hoja, LONG, 'Mis cosas', D3);
  const { plan, st: st2 } = subir(libro(TERR, 'A1:I6'), { clients: st.clients, hoja }, D5);
  assert.equal(plan.hoja, null);
  assert.equal(notesColumn(st2.hoja).title, 'Mis cosas');
});

// Su instalación de ahora: la hoja se montó cuando la columna de notas aún se llamaba como la frase
function hojaAntigua(st) {
  return { ...st.hoja, cols: st.hoja.cols.map((c) => (c.key === 'observaciones' ? { ...c, title: c.id } : c)) };
}

test('T6: arreglo al arrancar: en una instalación de antes la columna de notas pasa a «Observaciones» y su Excel se sigue reconociendo', () => {
  const st = primeraTerr();
  const vieja = hojaAntigua(st);
  assert.equal(notesColumn(vieja).title, LONG, 'como la tiene ahora');
  const hoja = notesTitleMigrated(vieja, D3);
  assert.equal(notesColumn(hoja).title, 'Observaciones');
  assert.equal(notesColumn(hoja).id, LONG, 'el id sigue siendo su cabecera');
  assert.deepEqual(hoja.cols.filter((c) => c.key !== 'observaciones'), vieja.cols.filter((c) => c.key !== 'observaciones'), 'las demás columnas, igual');
  assert.deepEqual([hoja.topRows, hoja.widths], [vieja.topRows, vieja.widths]);
  // Gana a la de antes al unir, pero no a un cambio de columnas posterior del otro aparato
  assert.ok(hoja.mod > vieja.mod);
  assert.equal(mergeSheet(vieja, hoja), hoja);
  const otro = renameColumn(vieja, 'Account Name', 'Cliente', D2); // el ordenador, después, sin el arreglo todavía
  assert.equal(mergeSheet(hoja, otro), otro, 'lo cambiado después en el otro aparato no se pierde');
  assert.deepEqual(notesTitleMigrated(otro, D4).cols.map((c) => c.title), [...otro.cols.map((c) => (c.key === 'observaciones' ? 'Observaciones' : c.title))], 'y el otro aparato hace el mismo arreglo');
  // Es igual en todos los aparatos, y otra vez no cambia nada
  assert.deepEqual(notesTitleMigrated(vieja, D5), hoja, 'el mismo arreglo en el móvil y en el ordenador');
  assert.equal(notesTitleMigrated(hoja, D4), hoja, 'una segunda vez no cambia nada');
  // Su Excel de siempre se reconoce por el id: sin columna repetida ni cambios falsos
  const { plan, st: st2 } = subir(libro(TERR, 'A1:I6'), { clients: st.clients, hoja }, D5);
  assert.equal(plan.hoja, null, 'la hoja no cambia');
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(plan.resumen.nuevos, 0);
  assert.equal(st2.hoja.cols.filter((c) => c.key === 'observaciones').length, 1);
  assert.equal(notesColumn(st2.hoja).title, 'Observaciones');
});

test('T6: el arreglo al arrancar no toca una columna que él renombró ni un título normal', () => {
  const st = primeraTerr();
  const suya = renameColumn(hojaAntigua(st), LONG, 'Mis cosas', D3);
  assert.equal(notesTitleMigrated(suya, D4), suya, 'renombrada por él (título distinto del id)');
  for (const t of ['Notas', 'Observaciones', 'Comentarios']) {
    const h = sheetFromImport(['Nombre', t], { nombre: 0, observaciones: 1 }, 0, [], D1);
    assert.equal(notesTitleMigrated(h, D4), h, t);
  }
  // Una frase en otra columna que no es la de notas tampoco
  const otra = sheetFromImport(['Nombre', LONG], { nombre: 0 }, 0, [], D1);
  assert.equal(notesTitleMigrated(otra, D4), otra);
  assert.equal(notesTitleMigrated(null, D4), null, 'sin hoja');
});

test('T6: el Excel descargado tiene «Observaciones» y la columna sin título vacía; subirlo no cambia nada', () => {
  const st = primeraTerr();
  const buf = descargar(st);
  const { rows } = filasDe(buf);
  assert.equal(rows[2][8], 'Observaciones');
  assert.equal(rows[2][0], '', 'sin título, como en el suyo');
  const { plan } = subir(buf, st, D5);
  assert.equal(plan.hoja, null);
  assert.equal(plan.resumen.cambiados, 0);
  assert.equal(plan.resumen.nuevos, 0);
});

test('T6: «#» es el nombre de la columna sin título en la ficha', () => {
  const st = primeraTerr();
  const luis = porNombre(st.clients, 'Bar Luis');
  assert.equal(fichaExtras(luis, st.hoja).find(([, v]) => v === '2')[0], '#');
});

test('T6: las columnas escondidas del Excel descargado salen sin ancho', () => {
  const st = primeraTerr();
  const buf = descargar(st);
  const n = st.hoja.cols.length;
  assert.deepEqual(filasDe(buf).rows[2].slice(n), ['Latitud', 'Longitud', 'ID de la app']);
  // Releído: tres columnas escondidas y sin ancho
  const cols = XLSX.read(buf, { type: 'array', cellStyles: true }).Sheets.Territorio['!cols'];
  assert.equal(cols.length, n + 3);
  for (const c of cols.slice(n)) assert.ok(c.hidden && !c.wch && !c.width, JSON.stringify(c));
  // Y el archivo dice lo mismo: hidden y width="0" en esas tres
  const xml = new TextDecoder().decode(XLSX.read(buf, { type: 'array', bookFiles: true }).files['xl/worksheets/sheet1.xml'].content);
  const ocultas = xml.match(/<col [^>]*>/g).filter((t) => /hidden="(1|true)"/.test(t));
  assert.equal(ocultas.length, 3);
  for (const t of ocultas) assert.match(t, /width="0"/);
});

test('T6: formulario de contacto: Persona de contacto, Correo y Código solo con columna o con dato', () => {
  const st = primeraTerr();
  assert.deepEqual(visibleOptionalFields(st.hoja, { nombre: 'x' }), [], 'su hoja no los tiene');
  assert.deepEqual(visibleOptionalFields(st.hoja, { email: 'a@b.es', contacto: '  ' }), ['email'], 'el cliente ya tiene un correo');
  assert.deepEqual(visibleOptionalFields(null, null), []);
  const h2 = sheetFromImport(['Nombre', 'Correo'], { nombre: 0, email: 1 }, 0, [], D1);
  assert.deepEqual(visibleOptionalFields(h2, { nombre: 'x' }), ['email']);
});

test('el saludo cambia con la hora del día', async () => {
  const { helloFor } = await import('../js/greeting.js');
  assert.equal(helloFor(5), 'Buenas noches');
  assert.equal(helloFor(6), 'Buenos días');
  assert.equal(helloFor(13), 'Buenos días');
  assert.equal(helloFor(14), 'Buenas tardes');
  assert.equal(helloFor(20), 'Buenas tardes');
  assert.equal(helloFor(21), 'Buenas noches');
  assert.equal(helloFor(0), 'Buenas noches');
});

test('los pasos para activar la ubicación dependen del móvil', async () => {
  const { locationSteps } = await import('../js/views/locationHelp.js');
  const base = { ios: false, android: false, app: false, host: 'ejemplo.github.io' };
  assert.match(locationSteps('denied', { ...base, ios: true }).join(' '), /Sitios web de Safari/);
  assert.match(locationSteps('denied', { ...base, android: true }).join(' '), /izquierda de la dirección/);
  assert.match(locationSteps('denied', { ...base, android: true, app: true }).join(' '), /Configuración de sitios.*ejemplo\.github\.io/);
  assert.match(locationSteps('unavailable', { ...base, android: true }).join(' '), /Toca «Ubicación»/);
  for (const o of [{ ios: true }, { android: true }, { android: true, app: true }]) assert.equal(locationSteps('denied', { ...base, ...o }).length, 3);
});

test('novedades: solo las nuevas, y en un móvil recién estrenado ninguna', async () => {
  const { pendingNews } = await import('../js/novedades.js');
  const list = [{ id: '2027-02-01', puntos: ['b'] }, { id: '2026-12-23', puntos: ['a'] }];
  assert.deepEqual(pendingNews('', false, list), []);
  assert.deepEqual(pendingNews('', true, list).map((n) => n.id), ['2027-02-01', '2026-12-23']);
  assert.deepEqual(pendingNews('2026-12-23', true, list).map((n) => n.id), ['2027-02-01']);
  assert.deepEqual(pendingNews('2027-02-01', true, list), []);
});

test('los fallos inesperados se apuntan como aviso con la versión', async () => {
  const { falloInfo } = await import('../js/fallos.js');
  const av = falloInfo('x is undefined', new TypeError('x is undefined'), 'error', { pantalla: '#/mapa' });
  assert.equal(av.tipo, 'fallo');
  assert.equal(av.mensaje, 'x is undefined');
  assert.ok(av.detalles.version && av.detalles.stack.includes('TypeError'));
  const { RUTINA } = await import('../js/avisos.js');
  assert.ok(RUTINA.includes('fallo'));
});
