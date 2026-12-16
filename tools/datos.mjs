#!/usr/bin/env node
// Herramienta para Samuel (y Claude): mirar el historial de los datos de
// «Mis Clientes» en GitHub y volver atrás, sin tener la app instalada.
//
// Necesita el código de recuperación (el que empieza por MISCLIENTES1:) en la
// variable MISCLIENTES_CODIGO, para que no quede escrito en la orden (si la llave de
// GitHub caducó, pon la nueva en MISCLIENTES_TOKEN):
//
//   export MISCLIENTES_CODIGO='MISCLIENTES1:...'
//   node tools/datos.mjs historial [cuántas]        qué cambió en cada versión
//   node tools/datos.mjs clientes [versión]         lista de clientes (de ahora o de una versión)
//   node tools/datos.mjs copia <versión> <archivo>  guarda esa versión descifrada en un archivo
//   node tools/datos.mjs avisos [n]                 los últimos informes de errores (por defecto 10)
//   node tools/datos.mjs volver <versión>           deja los datos como en esa versión (pide confirmar)
//
// <versión> es el código corto que sale en «historial» (las primeras letras bastan).
import { createInterface } from 'node:readline/promises';
import { writeFileSync } from 'node:fs';
import { githubClient, parsePairing, decryptJSON, encryptJSON, payloadOf } from '../js/syncCore.js';
import { avisoText } from '../js/avisos.js';
import { diffVersions, restoreClients, deviceText } from '../js/history.js';

const PREFIX = 'MISCLIENTES1:';

function config() {
  const raw = (process.env.MISCLIENTES_CODIGO || '').trim();
  const cfg = parsePairing(raw.startsWith(PREFIX) ? raw.slice(PREFIX.length) : raw);
  if (!cfg) {
    console.error('Falta el código de recuperación en MISCLIENTES_CODIGO (empieza por MISCLIENTES1:).');
    process.exit(2);
  }
  // Si la llave de GitHub caducó, se puede usar una nueva sin cambiar el código
  if (process.env.MISCLIENTES_TOKEN) cfg.token = process.env.MISCLIENTES_TOKEN.trim();
  return cfg;
}

const fecha = (iso) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function main() {
  const [cmd, a1, a2] = process.argv.slice(2);
  if (!cmd || !['historial', 'clientes', 'copia', 'avisos', 'volver'].includes(cmd)) {
    console.log('Órdenes: historial [n] | clientes [versión] | copia <versión> <archivo> | avisos [n] | volver <versión>');
    process.exit(cmd ? 2 : 0);
  }
  const cfg = config();
  const gh = githubClient({ token: cfg.token, repo: cfg.repo, path: cfg.path });
  const load = async (sha) => {
    const text = await gh.getAt(sha);
    if (!text) throw new Error('No encuentro esa versión.');
    return decryptJSON(text, cfg.key);
  };
  const versions = await gh.listVersions({ perPage: cmd === 'historial' ? Math.min(100, Number(a1) || 15) + 1 : 100 });
  const find = (ref) => {
    if (!ref) return versions[0];
    const v = versions.find((x) => x.sha.startsWith(ref));
    if (!v) throw new Error(`No hay ninguna versión que empiece por «${ref}» entre las 100 últimas.`);
    return v;
  };

  if (cmd === 'historial') {
    const n = Math.min(versions.length, Math.min(100, Number(a1) || 15));
    const datas = [];
    for (let i = 0; i < Math.min(versions.length, n + 1); i++) datas.push(await load(versions[i].sha));
    for (let i = 0; i < n; i++) {
      const v = versions[i];
      console.log(`\n${v.sha.slice(0, 8)}  ${fecha(v.fecha)}  ${deviceText(v.mensaje) || ''}${i === 0 ? '  (así está ahora)' : ''}`);
      if (!datas[i + 1]) { console.log('   primera versión guardada'); continue; }
      const d = diffVersions(datas[i + 1], datas[i]);
      if (!d.length) console.log('   sin cambios en los clientes');
      for (const c of d) console.log(`   ${c.nombre}: ${c.partes.join(', ')}`);
    }
    return;
  }

  if (cmd === 'avisos') {
    const cur = versions[0];
    const data = await load(cur.sha);
    const n = Math.max(1, Number(a1) || 10);
    const list = (data.avisos || []).slice(-n).reverse();
    console.log(list.length ? `Últimos ${list.length} informes (de ${(data.avisos || []).length}), el más nuevo primero:` : 'No hay ningún informe de errores.');
    for (const a of list) console.log('\n' + avisoText(a, fecha));
    return;
  }

  if (cmd === 'clientes') {
    const v = find(a1);
    const data = await load(v.sha);
    const list = Object.values(data.clients || {}).sort((x, y) => (x.nombre || '').localeCompare(y.nombre || '', 'es'));
    console.log(`Versión ${v.sha.slice(0, 8)} (${fecha(v.fecha)}): ${list.filter((c) => !c.borrado).length} clientes, ${list.filter((c) => c.borrado).length} en la papelera`);
    for (const c of list) console.log(`${c.borrado ? '[papelera] ' : ''}${c.nombre}${c.poblacion ? ', ' + c.poblacion : ''}${c.telefono ? ', ' + c.telefono : ''}`);
    return;
  }

  if (cmd === 'copia') {
    if (!a1 || !a2) throw new Error('Uso: copia <versión> <archivo>');
    const v = find(a1);
    const data = await load(v.sha);
    // Mismo formato que «Enviar copia de seguridad» de la app: se puede unir desde Ajustes
    writeFileSync(a2, JSON.stringify({ app: 'mis-clientes', version: 1, exportado: v.fecha, clients: data.clients || {} }));
    console.log(`Guardada la versión ${v.sha.slice(0, 8)} en ${a2}. Ojo: va sin cifrar.`);
    return;
  }

  if (cmd === 'volver') {
    if (!a1) throw new Error('Uso: volver <versión>');
    const v = find(a1);
    if (v === versions[0]) { console.log('Esa ya es la versión de ahora.'); return; }
    const old = await load(v.sha);
    const cur = await gh.get();
    if (cur.status !== 'ok') throw new Error('No he podido leer los datos de ahora.');
    const now = await decryptJSON(cur.text, cfg.key);
    const restored = restoreClients(now.clients || {}, old.clients || {});
    // Si la versión trae su hoja (columnas), vuelve también, con fecha de ahora para que gane
    const hoja = old.hoja ? { ...old.hoja, mod: new Date().toISOString() } : now.hoja;
    const purgados = { ...(now.purgados || {}) };
    for (const id of Object.keys(restored)) delete purgados[id];
    const d = diffVersions(now, { clients: restored });
    console.log(`Volver a como estaba el ${fecha(v.fecha)}. Cambiaría:`);
    for (const c of d) console.log(`   ${c.nombre}: ${c.partes.join(', ')}`);
    if (!d.length) { console.log('   nada: los clientes ya están así.'); return; }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ans = (await rl.question('¿Seguro? Escribe «sí» para hacerlo: ')).trim().toLowerCase();
    rl.close();
    if (ans !== 'sí' && ans !== 'si') { console.log('No he cambiado nada.'); return; }
    const text = await encryptJSON(payloadOf({ clients: restored, purgados, hoja, avisos: now.avisos }), cfg.key);
    await gh.put(text, cur.sha, `Vuelta atrás al ${v.fecha} (vuelta atrás hecha por Samuel)`);
    console.log('Hecho. Los aparatos lo recogerán la próxima vez que se sincronicen. También ha quedado en el historial.');
  }
}

main().catch((e) => { console.error('Error:', e.message || e); process.exit(1); });
