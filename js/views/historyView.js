// Historial de cambios: las versiones que cada aparato ha ido guardando en el
// repositorio privado de GitHub (cifradas). Se ve qué cambió en cada una. En el
// ordenador se puede volver a cualquiera (volver atrás también queda guardado);
// en el móvil solo se mira, porque volver atrás cambia los datos de todos los aparatos.
import { h, icon, clear, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { state } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { header } from './common.js';
import * as sync from '../sync.js';
import { diffVersions, restoreClients, deviceText } from '../history.js';

const PAGE = 20;
const dayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });

function dayTitle(iso) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Hoy';
  if (d.toDateString() === y.toDateString()) return 'Ayer';
  const t = dayFmt.format(d).replace(',', '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function whenText(iso) {
  const title = dayTitle(iso);
  const day = title === 'Hoy' ? 'hoy' : title === 'Ayer' ? 'ayer' : 'el ' + title.toLowerCase();
  return `${day} a las ${timeFmt.format(new Date(iso))}`;
}

export default function historyView() {
  const el = h('div.view');
  const body = h('div.view-body');
  el.append(header('Historial de cambios', { back: true, backTo: '#/mas' }), body);

  let versions = [];   // [{ sha, fecha, mensaje, data, cambios }]
  let page = 0;
  let more = true;
  let loading = false;
  let error = null;
  let alive = true;

  async function loadData(list) {
    // De tres en tres para no hacer esperar ni saturar
    let i = 0;
    const worker = async () => {
      while (i < list.length && alive) {
        const v = list[i++];
        if (v.data === undefined) {
          try { v.data = await sync.loadVersion(v.sha); } catch (e) { v.data = null; v.error = e.message; }
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  async function loadPage() {
    if (loading || !more) return;
    loading = true; error = null; render();
    try {
      page += 1;
      const list = await sync.listVersions({ perPage: PAGE, page });
      if (list.length < PAGE) more = false;
      const fresh = list.filter((x) => !versions.some((v) => v.sha === x.sha));
      versions = versions.concat(fresh);
      await loadData(versions);
      for (let k = 0; k < versions.length; k++) {
        const v = versions[k];
        const older = versions[k + 1];
        if (v.data && older && older.data) v.cambios = diffVersions(older.data, v.data);
        else if (v.data && !older && !more) v.cambios = null; // la primera de todas
      }
    } catch (e) {
      error = e.message || 'No se ha podido leer el historial.';
      page -= 1;
    }
    loading = false;
    if (alive) render();
  }

  async function restore(v) {
    if (!isDesktop()) return; // en el móvil no se vuelve atrás
    const when = whenText(v.fecha);
    const ok = await confirmDialog({
      title: `¿Volver a como estaba ${when}?`,
      text: 'Lo que se cambió después se deshace, en todos los aparatos. Los clientes creados después van a la papelera. Esta vuelta atrás también queda en el historial, así que se puede deshacer.',
      ok: 'Sí, volver atrás', cancel: 'No, dejarlo como está', danger: true,
    });
    if (!ok) return;
    toast('Volviendo atrás…');
    try {
      await sync.syncNow(); // lo pendiente de subir queda guardado antes de deshacerlo
      const data = v.data || await sync.loadVersion(v.sha);
      if (!data) throw new Error('No encuentro esa versión.');
      store.replaceClients(restoreClients(state.clients, data.clients || {}), data.hoja || null);
      await sync.syncNow();
      toast(`Hecho: los clientes están como ${when}.`, { duration: 6000 });
      versions = []; page = 0; more = true;
      loadPage();
    } catch (e) {
      toast('No se ha podido volver atrás: ' + (e.message || 'error'));
    }
  }

  function changeList(v) {
    if (v.error) return h('p.hint', 'No se ha podido leer esta versión.');
    if (v.cambios === undefined) return v.data ? null : h('p.hint', 'Cargando…');
    if (v.cambios === null) {
      const n = Object.values((v.data && v.data.clients) || {}).filter((c) => !c.borrado).length;
      return h('p.hint', `Primera versión guardada, con ${n} clientes.`);
    }
    if (!v.cambios.length) return h('p.hint', 'Sin cambios en los clientes.');
    const ul = h('ul.hist-changes');
    const show = (arr) => arr.forEach((c) => ul.append(h('li', h('b', c.nombre), ': ' + c.partes.join(', '))));
    show(v.cambios.slice(0, 4));
    if (v.cambios.length > 4) {
      const rest = v.cambios.slice(4);
      const btn = h('button.link-btn', { type: 'button', onclick: () => { btn.remove(); show(rest); } }, `y ${rest.length} más`);
      ul.append(h('li', btn));
    }
    return ul;
  }

  function render() {
    clear(body);
    if (!sync.isLinked()) {
      body.append(h('section.empty',
        icon('history'),
        h('h2', 'Sin historial todavía'),
        h('p', 'El historial se guarda en tu GitHub cuando la sincronización está activada: cada cambio queda guardado y se puede volver atrás.'),
        h('button.btn.btn-primary', { onclick: () => navigate('#/sincronizar') }, icon('link'), 'Activar la sincronización')));
      return;
    }
    body.append(isDesktop()
      ? h('p.hint', 'Cada vez que un aparato guarda cambios queda aquí una versión, cifrada en tu repositorio privado de GitHub. Puedes ver qué cambió y volver a cualquier versión.')
      : h('p.hint', 'Cada vez que un aparato guarda cambios queda aquí una versión, cifrada en tu repositorio privado de GitHub. Puedes ver qué cambió en cada una.'));
    // En el móvil solo se mira, como «Por revisar»
    if (!isDesktop()) body.append(h('p.decide-pc', icon('laptop'), h('span', 'Volver atrás se hace en el ordenador.')));
    if (!versions.length && loading) { body.append(h('p.hint', 'Cargando versiones…')); return; }
    if (error && !versions.length) {
      body.append(h('p.hint', error), h('button.btn', { onclick: () => loadPage() }, icon('refresh-cw'), 'Reintentar'));
      return;
    }
    if (!versions.length) { body.append(h('p.hint', 'Todavía no hay ninguna versión guardada.')); return; }

    let lastDay = null;
    let list = null;
    versions.forEach((v, idx) => {
      const day = dayTitle(v.fecha);
      if (day !== lastDay) {
        lastDay = day;
        body.append(h('h2.section-title.hist-day', day));
        list = h('ol.hist-list');
        body.append(list);
      }
      const dev = deviceText(v.mensaje);
      list.append(h('li.hist-item' + (idx === 0 ? '.now' : ''),
        h('div.hist-head',
          h('span.hist-time', timeFmt.format(new Date(v.fecha))),
          h('span.hist-dev', dev),
          idx === 0 ? h('span.tag', 'Así está ahora') : null),
        changeList(v),
        isDesktop() && idx !== 0 && v.data ? h('button.btn.btn-small', { type: 'button', onclick: () => restore(v) }, icon('rotate-ccw'), 'Volver a como estaba aquí') : null));
    });
    if (loading) body.append(h('p.hint', 'Cargando…'));
    else if (error) body.append(h('p.hint', error));
    else if (more) body.append(h('button.btn.btn-block', { onclick: () => loadPage() }, icon('clock'), 'Ver versiones más antiguas'));
  }

  render();
  // Primero se sube lo pendiente, para que «Así está ahora» sea de verdad lo de ahora
  if (sync.isLinked()) { loading = true; render(); sync.syncNow().catch(() => {}).finally(() => { loading = false; loadPage(); }); }
  return { el, layout: 'panel', cleanup: () => { alive = false; } };
}
