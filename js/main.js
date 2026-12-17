// Arranque: carga los datos, monta el mapa y gestiona las pantallas.
import * as store from './store.js';
import { askPastRoute } from './pastRouteDialog.js';
import { state, on, activeClients } from './store.js';
import { h, icon, clear, confirmDialog, toast } from './ui.js';
import { mergeSync, stableStringify, payloadOf } from './syncCore.js';
import * as mapMod from './map.js';
import { navigate, recomputeRoute, routeInfo, routeStops, routeEnds, isWide } from './app.js';
import { runGeocoding, pendingCount } from './geoqueue.js';
import { mapIds, leaveMap } from './selection.js';

import mapView from './views/mapView.js';
import listView from './views/listView.js';
import clientView from './views/clientView.js';
import editView from './views/editView.js';
import routeView from './views/routeView.js';
import pickStopsView from './views/pickStopsView.js';
import moreView from './views/moreView.js';
import importView from './views/importView.js';
import { trashView, unlocatedView, homeView, helpView, demoView } from './views/extraViews.js';
import { syncView, pairView, scanView } from './views/syncView.js';
import reviewView from './views/reviewView.js';
import tableView from './views/tableView.js';
import offlineView from './views/offlineView.js';
import historyView from './views/historyView.js';
import * as sync from './sync.js';

const ROUTES = [
  [/^$/, mapView],
  [/^mapa$/, mapView],
  [/^clientes$/, listView],
  [/^cliente\/([^/]+)$/, clientView],
  [/^cliente\/([^/]+)\/editar$/, editView],
  [/^nuevo$/, editView],
  [/^ruta$/, routeView],
  [/^ruta\/elegir$/, pickStopsView],
  [/^mas$/, moreView],
  [/^importar$/, importView],
  [/^papelera$/, trashView],
  [/^sin-ubicar$/, unlocatedView],
  [/^casa$/, homeView],
  [/^ayuda$/, helpView],
  [/^ejemplo$/, demoView],
  [/^sincronizar$/, syncView],
  [/^revisar$/, reviewView],
  [/^tabla$/, tableView],
  [/^mapa-guardado$/, offlineView],
  [/^historial$/, historyView],
  [/^enlazar$/, pairView],
  [/^escanear$/, scanView],
];

// Móvil: Mapa, el + en el centro y Clientes. Ordenador: Clientes, Ruta y Más.
const TABS_MOVIL = [
  { id: 'mapa', label: 'Mapa', icon: 'map', hash: '#/mapa' },
  { id: 'nuevo', label: 'Añadir', icon: 'plus', hash: '#/nuevo', central: true },
  { id: 'clientes', label: 'Clientes', icon: 'users', hash: '#/clientes' },
];
const TABS_PC = [
  { id: 'clientes', label: 'Clientes', icon: 'users', hash: '#/clientes' },
  { id: 'ruta', label: 'Ruta', icon: 'route', hash: '#/ruta' },
  { id: 'mas', label: 'Más', icon: 'ellipsis', hash: '#/mas', iconOnly: true },
];

let current = null; // {view, path, cleanup, onMarker, onMapClick}
let renderedPath = null;

function parseHash() {
  const raw = decodeURIComponent((location.hash || '').replace(/^#\/?/, ''));
  const [path, query] = raw.split('?');
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  return { path, params };
}

function tabFor(path) {
  const wide = isWide();
  if (path === 'nuevo') return wide ? 'clientes' : 'nuevo';
  if (path.startsWith('ruta')) return wide ? 'ruta' : 'mapa';
  if (path.startsWith('cliente') || path === 'clientes' || path === 'sin-ubicar' || path === 'revisar' || path === 'tabla') return 'clientes';
  if (['mas', 'importar', 'papelera', 'casa', 'ayuda', 'enlazar', 'sincronizar', 'escanear', 'mapa-guardado'].includes(path)) return wide ? 'mas' : null;
  return wide ? 'clientes' : 'mapa';
}

let lastActiveTab = null;
function renderTabs(active) {
  const nav = document.getElementById('tabs');
  clear(nav);
  const n = state.route.stops.length;
  const tabs = isWide() ? TABS_PC : TABS_MOVIL;
  nav.className = isWide() ? 'pc' : 'movil';
  // El + solo sobresale en Mapa y Clientes; en las demás pantallas va más bajo para no tapar botones
  nav.dataset.raised = active === 'mapa' || active === 'clientes' ? 'si' : 'no';
  // La pastilla de la pestaña activa solo se anima cuando cambia de pestaña
  nav.dataset.changed = active !== lastActiveTab ? 'si' : 'no';
  lastActiveTab = active;
  for (const t of tabs) {
    if (t.central) {
      nav.appendChild(h('div.tab-central',
        h('button.tab-add', { type: 'button', 'aria-label': 'Añadir cliente', onclick: () => navigate(t.hash) }, icon('plus')),
        h('span', t.label)));
      continue;
    }
    // «Más» va solo con los tres puntos: su nombre lo leen el lector de pantalla y el ratón
    nav.appendChild(h('button.tab' + (t.iconOnly ? '.icon-only' : ''), {
      type: 'button',
      dataset: { tab: t.id },
      'aria-current': t.id === active ? 'page' : null,
      'aria-label': t.iconOnly ? t.label : null,
      title: t.iconOnly ? t.label : null,
      onclick: () => navigate(t.hash, { replace: t.id === active }),
    }, icon(t.icon), t.iconOnly ? null : t.label, t.id === 'ruta' && n ? h('span.badge', String(n)) : null));
  }
}

// En el móvil se quita la barra de abajo al crear o editar un cliente (para no salir
// sin querer) y durante la ruta guiada (para que se vea el botón «Ya lo he visitado»)
function updateTabsVisibility(path) {
  const off = !isWide() && (path === 'nuevo' || /\/editar$/.test(path) || (path === 'ruta' && state.route.started && state.route.stops.length > 0));
  document.documentElement.dataset.tabs = off ? 'off' : 'on';
}

function setLayout(layout) {
  const prev = document.body.className;
  const next = 'layout-' + layout;
  if (prev !== next) {
    document.body.className = next;
    requestAnimationFrame(() => mapMod.refresh());
    setTimeout(() => mapMod.refresh(), 250);
  }
}

let leaving = false;
function route(force = false) {
  if (leaving) return; // esperando la respuesta a «¿Guardar los cambios?»
  const { path, params } = parseHash();
  if (!force && path === renderedPath && current) return;
  // La pantalla que se deja puede pedir algo antes (p. ej. guardar cambios sin guardar)
  if (current && current.beforeLeave && path !== renderedPath) {
    const guard = current.beforeLeave;
    current.beforeLeave = null;
    leaving = true;
    Promise.resolve().then(guard).catch((e) => console.error(e)).finally(() => {
      leaving = false;
      // Espera a que se cierre del todo el aviso (que usa el historial) antes de seguir
      setTimeout(() => route(true), 0);
    });
    return;
  }
  let view = null;
  let match = null;
  for (const [re, v] of ROUTES) {
    match = path.match(re);
    if (match) { view = v; break; }
  }
  if (!view) { navigate('#/mapa', { replace: true }); return; }
  // En pantalla ancha el mapa siempre se ve: la pestaña Mapa muestra la lista (salvo «Ver en el
  // mapa» desde la tabla, que enseña el mapa entero con los clientes elegidos)
  if (view === mapView && isWide() && !params.tabla) view = listView;

  // Hacia dónde se va (más adentro, atrás o a otra pestaña), para la transición
  const depth = (history.state && history.state.depth) || 0;
  const dir = !current ? null : depth > lastDepth ? 'forward' : depth < lastDepth ? 'back' : 'fade';
  lastDepth = depth;
  renderedPath = path;
  const swap = () => mountView(view, path, params, match);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (dir && document.startViewTransition && !reduced && !document.querySelector('#modal-root .modal-back')) {
    document.documentElement.dataset.nav = dir;
    try {
      const t = document.startViewTransition(swap);
      // Si se pulsa rápido, una transición corta a la anterior: no es un error (la pantalla se monta igual)
      const quiet = () => {};
      t.ready.catch(quiet); t.finished.catch(quiet); t.updateCallbackDone.catch((e) => console.error(e));
      return;
    } catch (e) { /* sin transición */ }
  }
  swap();
}

let lastDepth = (history.state && history.state.depth) || 0;

// Monta una pantalla (dentro de la transición, si la hay)
function mountView(view, path, params, match) {
  if (current && current.cleanup) { try { current.cleanup(); } catch (e) { console.error(e); } }
  mapMod.stopPick();
  mapMod.setHighlight(null);
  clear(document.getElementById('map-overlay'));
  const panel = document.getElementById('panel');
  clear(panel);
  panel.scrollTop = 0;

  // El mapa enseña solo los elegidos en la tabla mientras se está en ese mapa o en sus fichas
  if (mapIds() && !(path === 'mapa' && params.tabla) && !/^cliente\/[^/]+$/.test(path)) leaveMap();
  if (focusKey() !== shownFocus) { refreshMarkers(); drawRouteLayer(); }

  const ctx = { params, match, path, subscriptions: [] };
  ctx.subscribe = (fn) => { ctx.subscriptions.push(on(fn)); };
  const res = view(ctx) || {};
  current = {
    path,
    cleanup: () => { ctx.subscriptions.forEach((off) => off()); res.cleanup && res.cleanup(); },
    onMarker: res.onMarker || null,
    onMapClick: res.onMapClick || null,
    beforeLeave: res.beforeLeave || null,
  };
  // En el móvil, al crear o editar un cliente se quita la barra de abajo para no salir sin querer
  updateTabsVisibility(path);
  if (res.el) panel.appendChild(res.el);
  if (res.overlay) document.getElementById('map-overlay').appendChild(res.overlay);
  setLayout(res.layout || 'panel');
  renderTabs(tabFor(path));
  if (res.afterMount) requestAnimationFrame(() => res.afterMount());
}

// ---------- Mapa ----------

let markersTimer = null;
let shownFocus = '';
const focusKey = () => (mapIds() || []).join(',');
function refreshMarkers() {
  clearTimeout(markersTimer);
  shownFocus = focusKey();
  markersTimer = setTimeout(() => {
    // Desde la tabla: solo los elegidos, sin la ruta
    const only = mapIds() && new Set(mapIds());
    if (only) { mapMod.renderClients(activeClients().filter((c) => only.has(c.id))); return; }
    const hidden = new Set(state.route.stops);
    // Con el ojo cerrado se quitan también los que se han visitado hoy (los verdes)
    if (state.settings.ocultarVisitados) for (const c of activeClients()) if (mapMod.isVisitedPin(c)) hidden.add(c.id);
    mapMod.renderClients(activeClients(), hidden);
  }, 60);
}

function drawRouteLayer() {
  if (mapIds()) { mapMod.clearRoute(); return; }
  const stops = routeStops();
  const r = state.route;
  const items = stops.map((c, i) => ({
    id: c.id, lat: c.lat, lng: c.lng, nombre: c.nombre,
    visited: r.visited.includes(c.id),
    current: r.started && i === r.current,
  }));
  if (!items.length) { mapMod.clearRoute(); return; }
  mapMod.drawRoute(routeInfo.route, items, { start: routeInfo.start, end: routeInfo.end });
}

let routeTimer = null;
function scheduleRoute() {
  clearTimeout(routeTimer);
  routeTimer = setTimeout(() => recomputeRoute(), 300);
}

// ---------- Arranque ----------

async function start() {
  await store.load();
  await sync.init({ device: isWide() ? 'ordenador' : 'móvil' });
  if (store.saveProblem.readFailed) {
    setTimeout(() => toast('No se han podido leer los datos guardados. Cierra la app del todo y vuelve a abrirla. Mientras, no se guardará nada para no estropearlos.'), 1500);
  }
  // La app abierta dos veces (instalada y en una pestaña): se unen los datos
  store.onOtherWindowSaved((saved) => {
    const current = { clients: state.clients, purgados: state.purgados || {}, hoja: state.hoja || null, avisos: state.avisos || [] };
    const m = mergeSync(current, { clients: saved.clients || {}, purgados: saved.purgados || {}, hoja: saved.hoja || null, avisos: saved.avisos || [] });
    if (stableStringify(payloadOf(m)) !== stableStringify(payloadOf(current))) store.applySynced(m.clients, m.purgados, m.hoja, m.avisos);
  });
  // Pide que el navegador no borre nunca los datos aunque falte espacio
  store.askPersistence();
  document.documentElement.dataset.font = state.settings.font;

  mapMod.initMap(document.getElementById('map'), {
    onSelect: (id) => {
      if (current && current.onMarker) current.onMarker(id);
      else navigate('#/cliente/' + id);
    },
    onClick: (latlng) => { if (current && current.onMapClick) current.onMapClick(latlng); },
    // Dejar el dedo pulsado solo sirve en pantallas que colocan un punto (no crea clientes:
    // los clientes nuevos se añaden siempre con el botón +)
    onLongPress: (latlng) => {
      if (current && current.onMapClick && current.path !== 'mapa' && current.path !== '') current.onMapClick(latlng);
    },
  });

  let shownHideVisited = !!state.settings.ocultarVisitados;
  on((reason) => {
    if (['clients', 'geo', 'geo-progress', 'route'].includes(reason)) refreshMarkers();
    // Un ajuste cualquiera no redibuja los pines: solo el ojo de «ocultar visitados»
    if (reason === 'settings' && !!state.settings.ocultarVisitados !== shownHideVisited) { shownHideVisited = !!state.settings.ocultarVisitados; refreshMarkers(); }
    if (['clients', 'route', 'settings', 'geo'].includes(reason)) scheduleRoute();
    if (reason === 'route-geo' || reason === 'route') drawRouteLayer();
    if (reason === 'route' || reason === 'clients') { renderTabs(tabFor(parseHash().path)); updateTabsVisibility(parseHash().path); }
    if (reason === 'save-error') toast('No se ha podido guardar en este aparato (puede que falte espacio). Se vuelve a intentar solo; no cierres la app todavía.');
    if (reason === 'save-ok') toast('Guardado de nuevo correctamente.');
    if (reason === 'settings') {
      document.documentElement.dataset.font = state.settings.font;
    }
  });

  // Recalcula la ruta si me muevo bastante (solo cuando salgo de donde estoy)
  mapMod.onMe(() => { if (state.route.stops.length && state.settings.routeStart === 'ubicacion') scheduleRoute(); });

  if (!history.state || history.state.depth === undefined) {
    history.replaceState({ depth: 0 }, '', location.hash || '#/mapa');
  }
  window.addEventListener('popstate', () => route());
  window.addEventListener('hashchange', () => route());
  window.addEventListener('app:route', () => route());
  let wasWide = isWide();
  window.addEventListener('resize', () => {
    if (isWide() !== wasWide) {
      wasWide = isWide();
      // Si se está escribiendo (Editar contacto), no se redibuja: se perdería lo escrito
      if (current && current.beforeLeave) { renderTabs(tabFor(parseHash().path)); updateTabsVisibility(parseHash().path); }
      else route(true);
    }
    mapMod.refresh();
  });

  refreshMarkers();
  scheduleRoute();
  route(true);

  // Ubicación del usuario: solo en el móvil (Android preguntará la primera vez)
  if (!isWide()) mapMod.startLocating();

  // Antes de llamar o abrir WhatsApp se pregunta, para no hacerlo sin querer
  // Un toque de vibración muy corto al pulsar los botones principales (como el teclado de Android)
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.btn-primary, .btn-green, .tab-add, .btn-danger');
    if (t && navigator.vibrate && !t.disabled) { try { navigator.vibrate(12); } catch (err) { /* nada */ } }
  }, true);

  document.addEventListener('click', async (e) => {
    const a = e.target.closest && e.target.closest('a[href^="tel:"], a[href^="https://wa.me/"]');
    if (!a) return;
    e.preventDefault();
    const nombre = a.dataset.nombre || 'este cliente';
    const wa = a.href.startsWith('https://wa.me/');
    const ok = await confirmDialog({
      title: wa ? `¿Abrir WhatsApp con ${nombre}?` : `¿Llamar a ${nombre}?`,
      text: a.dataset.numero || '',
      ok: wa ? 'Sí, abrir WhatsApp' : 'Sí, llamar',
      cancel: 'No, cancelar',
    });
    if (!ok) return;
    if (wa) window.open(a.href, '_blank', 'noopener');
    else location.href = a.href;
  });

  if (pendingCount() && navigator.onLine !== false) runGeocoding();

  greetWhenReady();
  // ¿Quedó sin apuntar la ruta de ayer? Se pregunta después del saludo, y al volver a la app otro día
  whenSplashGone(() => setTimeout(askPastRoute, 2600));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !document.getElementById('splash')) setTimeout(askPastRoute, 600); });

  // Cambios a medio escribir de la última vez (la app se cerró sin guardar)
  store.kvGet('borrador').then((d) => {
    if (!d || !d.key || Date.now() - Date.parse(d.fecha) > 14 * 86400000) return;
    if (d.key !== 'nuevo' && !state.clients[d.key]) return;
    const path = d.key === 'nuevo' ? 'nuevo' : `cliente/${d.key}/editar`;
    if (parseHash().path === path) return;
    setTimeout(() => toast(d.key === 'nuevo' ? 'Dejaste un cliente nuevo a medio escribir.' : `Dejaste cambios sin guardar en ${d.nombre || 'un cliente'}.`, {
      action: 'Seguir', onAction: () => navigate('#/' + path),
    }), 1200);
  }).catch(() => {});

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();

// Para pruebas desde la consola
window.__app = { store, state, navigate, routeEnds, sync };


// Saludo al abrir la app, cuando termina la bienvenida: «Buenos días, Fernandito»
function whenSplashGone(fn) {
  const started = Date.now();
  const wait = () => {
    if (document.getElementById('splash') && Date.now() - started < 9000) { setTimeout(wait, 150); return; }
    fn();
  };
  wait();
}

function greetWhenReady() {
  const started = Date.now();
  const wait = () => {
    if (document.getElementById('splash') && Date.now() - started < 9000) { setTimeout(wait, 150); return; }
    const name = String(state.settings.saludo ?? '').trim();
    const hour = new Date().getHours();
    const hello = hour >= 6 && hour < 14 ? 'Buenos días' : hour >= 14 && hour < 21 ? 'Buenas tardes' : 'Buenas noches';
    const el = h('div.greeting', { role: 'status' },
      h('img', { src: 'img/papa.webp', alt: '', width: 40, height: 47 }),
      h('span', name ? `${hello}, ${name}` : hello));
    el.addEventListener('click', () => el.remove());
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4600);
  };
  wait();
}
