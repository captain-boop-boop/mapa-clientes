// Cargar el Excel: elegir el archivo y subirlo sin preguntar nada (las columnas se reconocen
// solas). Si algo no cuadra, a su padre solo le sale una frase sencilla y queda un informe
// técnico para Samuel (store.addAviso). Lo que cambió en el Excel y también en la app se
// pregunta al final, una tarjeta por dato. Nunca se borra un cliente al subir.
import { h, icon, clear, toast, pickFile, loadXLSX } from '../ui.js';
import * as store from '../store.js';
import { state } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { planUpload, applyUpload, uploadAviso, FRASE_PARADA } from '../uploadPlan.js';
import { NOTES_APP } from '../excel.js';
import { runGeocoding } from '../geoqueue.js';
import { VERSION } from '../version.js';
import { header } from './common.js';
import { reviewBoard, clientEntries } from './reviewCards.js';

const ACCEPT = '.xlsx,.xls,.xlsm,.ods,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv';
const aparato = () => (isDesktop() ? 'ordenador' : 'móvil');
const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// «Excel cargado: 3 nuevos, 5 cambiados, 1 dato por decidir, 1 fila en pausa»
function summary(res, plan) {
  const parts = [];
  if (res.added.length) parts.push(pl(res.added.length, 'nuevo', 'nuevos'));
  if (res.updated.length) parts.push(pl(res.updated.length, 'cambiado', 'cambiados'));
  if (res.choques.length) parts.push(pl(res.choques.length, 'dato por decidir', 'datos por decidir'));
  if (plan.pausadas.length) parts.push(pl(plan.pausadas.length, 'fila en pausa', 'filas en pausa'));
  return parts.length ? 'Excel cargado: ' + parts.join(', ') : 'Excel cargado: no había cambios';
}

const fallo = (paso, e) => ({ paso, error: (e && e.stack) || String(e) });

export default function importView(ctx) {
  const el = h('div.view');
  const body = h('div.view-body');
  el.append(header('Cargar el Excel', { backTo: '#/mas' }), body);
  if (!isDesktop()) {
    body.append(h('div.empty', icon('file-spreadsheet'), h('h2', 'El Excel se carga desde el ordenador'),
      h('p', 'En el móvil se consultan los clientes. Para cargar o actualizar el Excel, abre Mis Clientes en el ordenador.')));
    return { el, layout: 'panel' };
  }

  let board = null; // las tarjetas de «¿Con cuál me quedo?», si las hay
  ctx.subscribe((reason) => { if (reason === 'clients' && board) board.render(); });

  function show(...nodes) {
    clear(body);
    body.append(...nodes.filter(Boolean));
    const panel = document.getElementById('panel');
    if (panel) panel.scrollTop = 0;
  }

  async function choose() {
    const file = await pickFile(ACCEPT);
    if (!file) return;
    board = null;
    show(h('p.reading', 'Leyendo el archivo…'));
    const extra = { archivo: file.name, version: VERSION };
    let plan = null;
    let res = null;
    let fase = 'leer';
    try {
      const XLSX = await loadXLSX();
      const data = new Uint8Array(await file.arrayBuffer());
      // Desde aquí, sin esperas: nada de la sincronización se cuela entre preparar y aplicar
      fase = 'preparar';
      plan = planUpload({ data, XLSX }, {
        clients: state.clients, hoja: state.hoja, sheetName: state.meta.importSheet,
        purgados: state.purgados, now: new Date().toISOString(),
      });
      if (plan.parar) { stopped(plan, extra); return; }
      fase = 'aplicar';
      res = applyUpload(state.clients, plan);
      if (!res.ok) { stopped(plan, extra); return; }
      fase = 'guardar';
      store.replaceClients(res.clients);
    } catch (e) {
      // Si los clientes llegaron a guardarse, la subida está hecha (y el fallo va al informe)
      if (res && res.ok && state.clients === res.clients) { saved(plan, res, extra, [fallo('guardar', e)]); return; }
      failed(e, { extra, plan, fase });
      return;
    }
    saved(plan, res, extra, []);
  }

  // Los clientes ya están guardados: su padre ve la subida hecha (con sus filas en pausa y sus
  // preguntas, como siempre). Lo que falle desde aquí solo va al informe para Samuel.
  function saved(plan, res, extra, fallos) {
    const report = (list) => {
      try {
        store.addAviso({
          tipo: 'subida-fallo-despues',
          mensaje: 'Subida hecha (los clientes están guardados), pero ha fallado: ' + list.map((f) => f.paso).join(', '),
          detalles: { ...extra, aplicado: true, fallos: list, resumen: plan.resumen, pausadas: plan.pausadas, choques: plan.choques },
        }, aparato());
      } catch (e) { console.error(e); }
    };
    const paso = (nombre, fn) => {
      try { fn(); } catch (e) { console.error(e); fallos.push(fallo(nombre, e)); }
    };
    paso('hoja', () => { if (res.hoja) store.setSheet(res.hoja); });
    paso('datos de la subida', () => {
      store.setMeta('importSheet', plan.hojaExcel);
      store.setMeta('lastImport', plan.now);
      // La tabla de ahora todavía se monta con los títulos de su propio Excel
      if (!plan.conBase) {
        const mapping = {};
        plan.columnas.forEach((c, i) => {
          if (c.dato && !c.dato.startsWith('extra:') && c.dato !== NOTES_APP && mapping[c.dato] === undefined) mapping[c.dato] = i;
        });
        store.setMeta('importHeaders', plan.titulos);
        store.setMeta('importMapping', mapping);
      }
    });
    paso('informe', () => { const av = uploadAviso(plan, extra); if (av) store.addAviso(av, aparato()); });
    paso('no borrar los datos', () => { store.askPersistence(); });
    paso('ubicar', () => { runGeocoding().catch((e) => { console.error(e); report([fallo('ubicar', e)]); }); });
    paso('pantalla', () => finish(plan, res));
    // La pantalla normal no ha podido salir: una sencilla, sin tarjetas (lo pendiente está en «Por revisar»)
    if (fallos.some((f) => f.paso === 'pantalla')) paso('pantalla sencilla', () => renderSaved(plan, res));
    if (fallos.length) report(fallos);
  }

  // Problema de columna: no se ha aplicado nada
  function stopped(plan, extra) {
    try { store.addAviso(uploadAviso(plan, extra), aparato()); } catch (e) { console.error(e); }
    renderStopped(plan.frase || FRASE_PARADA);
  }

  // Un fallo que nadie esperaba antes de guardar los clientes: lo mismo que un problema de
  // columna (no se ha subido nada), con la pila en el informe
  function failed(e, { extra, plan, fase }) {
    console.error(e);
    const msg = (e && e.message) || String(e);
    try {
      store.addAviso({
        tipo: 'subida-parada',
        mensaje: 'No se ha subido nada: fallo inesperado en la pantalla de subir: ' + msg,
        detalles: {
          ...extra, fase, aplicado: false, error: (e && e.stack) || msg,
          problema: plan ? plan.parar : null, resumen: plan ? plan.resumen : null,
          pausadas: plan ? plan.pausadas : null, choques: plan ? plan.choques : null,
        },
      }, aparato());
    } catch (e2) { console.error(e2); }
    renderStopped(FRASE_PARADA);
  }

  function finish(plan, res) {
    const resumen = summary(res, plan);
    if (!plan.frase && !res.choques.length) {
      toast(resumen);
      navigate('#/mapa', { replace: true });
      return;
    }
    renderResult(plan, res, resumen);
  }

  function done() {
    const n = board ? board.pending() : 0;
    if (n) toast(`${n === 1 ? 'Lo que falta por decidir queda' : `Los ${n} datos que faltan por decidir quedan`} en «Por revisar».`);
    navigate('#/mapa', { replace: true });
  }

  // ---------- Pantallas ----------

  function renderStart() {
    const first = !Object.keys(state.clients).length;
    show(h('section',
      h('p', first
        ? 'Elige el archivo Excel con tus clientes. La app busca sola qué columna es el nombre, la dirección, el teléfono… y coloca a cada cliente en el mapa.'
        : 'Elige el Excel actualizado. La app lo compara con lo que ya tienes y pone al día lo que ha cambiado. No se borra ningún cliente, y tus notas y visitas no se tocan.'),
      h('button.btn.btn-primary.btn-block.big', { onclick: choose }, icon('file-spreadsheet'), 'Elegir el archivo Excel'),
      h('p.hint', { style: { marginTop: '0.75rem' } }, 'Vale cualquier Excel (.xlsx, .xls) o .csv. Si te lo han mandado por WhatsApp o correo, búscalo en Descargas.')));
  }

  function renderStopped(frase) {
    board = null;
    show(
      h('div.upload-alert.stop', { role: 'alert' }, icon('triangle-alert'), h('div', h('p.frase', frase))),
      h('div.stack',
        h('button.btn.btn-primary.btn-block.big', { type: 'button', onclick: () => navigate('#/mapa', { replace: true }) }, 'Entendido'),
        h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: choose }, icon('file-spreadsheet'), 'Elegir otro archivo')));
  }

  function renderSaved(plan, res) {
    board = null;
    show(
      plan.frase ? h('div.upload-alert.pause', { role: 'alert' }, icon('triangle-alert'), h('div', h('p.frase', plan.frase))) : null,
      h('p.upload-summary', icon('circle-check'), h('span', summary(res, plan) + '.')),
      res.choques.length ? h('p.hint', 'Lo que hay que decidir está en «Por revisar».') : null,
      h('div.stack', h('button.btn.btn-primary.btn-block.big', { type: 'button', onclick: () => navigate('#/mapa', { replace: true }) }, icon('check'), 'Entendido')));
  }

  function renderResult(plan, res, resumen) {
    const nodes = [];
    if (plan.frase) nodes.push(h('div.upload-alert.pause', { role: 'alert' }, icon('triangle-alert'), h('div', h('p.frase', plan.frase))));
    nodes.push(h('p.upload-summary', icon('circle-check'), h('span', resumen + '.')));
    if (res.choques.length) {
      const n = res.choques.length;
      board = reviewBoard(
        () => res.choques.map((x) => clientEntries(state.clients[x.id]).find((e) => e.key === x.id + '|' + x.campo)).filter(Boolean),
        { subida: true });
      nodes.push(
        h('h2.conflicts-title', '¿Con cuál me quedo?'),
        h('p.hint', `${n === 1 ? 'Este dato ha cambiado' : `Estos ${n} datos han cambiado`} en el Excel y también en la app. De momento he puesto lo del Excel. Lo que no decidas ahora queda en «Por revisar».`),
        board.el);
    }
    nodes.push(h('div.stack', h('button.btn.btn-primary.btn-block.big', { type: 'button', onclick: done }, icon('check'), res.choques.length ? 'Terminar' : 'Entendido')));
    show(...nodes);
  }

  renderStart();
  return { el, layout: 'panel' };
}
