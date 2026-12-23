// Arranque: carga los datos, monta el mapa y gestiona las pantallas.
import * as store from './store.js';
import { askPastRoute } from './pastRouteDialog.js';
import { state, on, activeClients } from './store.js';
import { h, icon, clear, confirmDialog, toast, openModal } from './ui.js';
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
import { trashView, unlocatedView, helpView, demoView } from './views/extraViews.js';
import { syncView, pairView, scanView } from './views/syncView.js';
import reviewView from './views/reviewView.js';
import tableView from './views/tableView.js';
import historyView from './views/historyView.js';
import { initMapControls, setMapControlsEditing } from './views/mapControls.js';
import * as sync from './sync.js';
import { faceClientId, markFace, unmarkFace } from './faceTransition.js';
import { showGreeting } from './greeting.js';
import { installFallos } from './fallos.js';
import { watchUpdates } from './update.js';
import { NOVEDADES, pendingNews, readSeen, markSeen } from './novedades.js';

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
  [/^ayuda$/, helpView],
  [/^ejemplo$/, demoView],
  [/^sincronizar$/, syncView],
  [/^revisar$/, reviewView],
  [/^tabla$/, tableView],
  [/^historial$/, historyView],
  [/^enlazar$/, pairView],
  [/^escanear$/, scanView],
];

// Móvil: abajo solo Mapa y Clientes («Añadir» es un botón flotante y los ajustes
// van con los tres puntos del buscador). Ordenador: sin pestañas, porque se ven a
// la vez la lista y el mapa; lo demás se abre en el panel con la flecha de volver.
const TABS_MOVIL = [
  { id: 'mapa', label: 'Mapa', icon: 'map', hash: '#/mapa' },
  { id: 'clientes', label: 'Clientes', icon: 'users', hash: '#/clientes' },
];

let current = null; // {view, path, cleanup, onMarker, onMapClick}
let renderedPath = null;

function parseHash() {
  const raw = decodeURIComponent((location.hash || '').replace(/^#\/?/, ''));
  const [path, query] = raw.split('?');
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  return { path, params };
}

// Pestaña de abajo (móvil) que se enciende en cada pantalla; null, ninguna. «Ver en el mapa»
// desde la tabla sigue en Clientes (se vuelve a la tabla con su barra de arriba).
function tabFor(path, params = {}) {
  if (path === 'mapa' && params.tabla) return 'clientes';
  if (path.startsWith('cliente') || path === 'clientes' || path === 'sin-ubicar' || path === 'revisar' || path === 'tabla') return 'clientes';
  if (path === '' || path === 'mapa' || path.startsWith('ruta')) return 'mapa';
  return null;
}

const isEditing = (path) => path === 'nuevo' || /\/editar$/.test(path);

let lastActiveTab = null;
function renderTabs(active) {
  const nav = document.getElementById('tabs');
  clear(nav);
  // En el ordenador no hay pestañas
  if (isWide()) { nav.className = 'pc'; nav.hidden = true; lastActiveTab = null; return; }
  nav.hidden = false;
  nav.className = 'movil';
  // La pastilla de la pestaña activa solo se anima cuando cambia de pestaña
  nav.dataset.changed = active !== lastActiveTab ? 'si' : 'no';
  lastActiveTab = active;
  for (const t of TABS_MOVIL) {
    nav.appendChild(h('button.tab', {
      type: 'button',
      dataset: { tab: t.id },
      'aria-current': t.id === active ? 'page' : null,
      onclick: () => navigate(t.hash, { replace: t.id === active }),
    }, icon(t.icon), t.label));
  }
}

// En el móvil se quita la barra de abajo al crear o editar un cliente (para no salir
// sin querer) y durante la ruta guiada (para que se vea el botón «Ya lo he visitado»).
// «Añadir» tampoco sale al crear o editar (en el móvil va dentro del mapa y de la
// lista, así que ahí ya no está; en el ordenador se esconde el de encima del mapa).
function updateChrome(path) {
  const off = !isWide() && (isEditing(path) || (path === 'ruta' && state.route.started && state.route.stops.length > 0));
  document.documentElement.dataset.tabs = off ? 'off' : 'on';
  setMapControlsEditing(isEditing(path));
  renderTabs(tabFor(path, parseHash().params));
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
  // En pantalla ancha el mapa siempre se ve: #/mapa muestra la lista (salvo «Ver en el
  // mapa» desde la tabla, que enseña el mapa entero con los clientes elegidos)
  if (view === mapView && isWide() && !params.tabla) view = listView;

  // Hacia dónde se va (más adentro, atrás o a otra pestaña), para la transición
  const depth = (history.state && history.state.depth) || 0;
  const dir = !current ? null : depth > lastDepth ? 'forward' : depth < lastDepth ? 'back' : 'fade';
  lastDepth = depth;
  const prevPath = renderedPath;
  renderedPath = path;
  const swap = () => mountView(view, path, params, match);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (dir && document.startViewTransition && !reduced && !document.querySelector('#modal-root .modal-back')) {
    document.documentElement.dataset.nav = dir;
    // La cara del cliente viaja entre su fila (o su tarjeta del mapa) y su ficha
    const faceId = faceClientId(prevPath, path);
    const oldFace = markFace(faceId);
    let newFace = null;
    try {
      const t = document.startViewTransition(() => {
        unmarkFace(oldFace);
        swap();
        if (oldFace) newFace = markFace(faceId);
      });
      // Si se pulsa rápido, una transición corta a la anterior: no es un error (la pantalla se monta igual)
      const quiet = () => {};
      t.ready.catch(quiet); t.updateCallbackDone.catch((e) => console.error(e));
      t.finished.catch(quiet).then(() => unmarkFace(newFace));
      return;
    } catch (e) { unmarkFace(oldFace); /* sin transición */ }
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
  if (res.el) panel.appendChild(res.el);
  if (res.overlay) document.getElementById('map-overlay').appendChild(res.overlay);
  setLayout(res.layout || 'panel');
  // Barra de abajo (móvil) y «Añadir» de encima del mapa (ordenador)
  updateChrome(path);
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

// ---------- Tema ----------

// Claro u oscuro (Ajustes, «Tema»): <html data-tema="claro"> y el color de la barra del sistema.
// Deja una copia en localStorage para que js/tema.js lo ponga antes de pintar al abrir.
const TEMA_KEY = 'mis-clientes-tema';
function applyTema() {
  const claro = state.settings.tema === 'claro';
  const root = document.documentElement;
  if (claro) root.dataset.tema = 'claro';
  else delete root.dataset.tema;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = claro ? '#FFFFFF' : '#0F1A24';
  try { localStorage.setItem(TEMA_KEY, claro ? 'claro' : 'oscuro'); } catch (e) { /* sin localStorage: vale con el ajuste */ }
}

// ---------- Arranque ----------

async function start() {
  await store.load();
  // Lo que falle sin esperarlo queda apuntado para Samuel (fallos.js)
  installFallos(store.addAviso, () => (isWide() ? 'ordenador' : 'móvil'));
  await sync.init({ device: isWide() ? 'ordenador' : 'móvil' });
  // Instalaciones de antes: la columna de notas con una frase por título pasa a «Observaciones» (una vez)
  store.migrateNotesTitleOnce().catch(() => {});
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
  // (sin poder leer los datos, el ajuste es el de fábrica: se deja el que puso js/tema.js)
  if (!store.saveProblem.readFailed) applyTema();

  // Botones de encima del mapa del ordenador («Añadir»), fuera de las pantallas
  initMapControls(document.getElementById('map-wrap'));

  mapMod.initMap(document.getElementById('map'), {
    onSelect: (id) => {
      if (current && current.onMarker) current.onMarker(id);
      else navigate('#/cliente/' + id);
    },
    onClick: (latlng) => { if (current && current.onMapClick) current.onMapClick(latlng); },
    // Dejar el dedo pulsado solo sirve en pantallas que colocan un punto (no crea clientes:
    // los clientes nuevos se añaden siempre con el botón «Añadir»)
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
    if (reason === 'route') updateChrome(parseHash().path);
    if (reason === 'save-error') toast('No se ha podido guardar en este aparato (puede que falte espacio). Se vuelve a intentar solo; no cierres la app todavía.');
    if (reason === 'save-ok') toast('Guardado de nuevo correctamente.');
    if (reason === 'settings') {
      document.documentElement.dataset.font = state.settings.font;
      applyTema();
    }
  });

  // Recalcula la ruta cuando llega mi posición o me muevo bastante
  mapMod.onMe(() => { if (state.route.stops.length) scheduleRoute(); });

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
      if (current && current.beforeLeave) updateChrome(parseHash().path);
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
    const t = e.target.closest && e.target.closest('.btn-primary, .btn-green, .fab-add, .btn-danger');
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
  // Novedades de la última actualización, después del saludo (solo en el móvil y una vez)
  whenSplashGone(() => setTimeout(() => showNews(), 5200));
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
    watchUpdates();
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

// «Novedades»: una tarjeta corta con lo que ha cambiado (novedades.js). Si hay otra tarjeta
// abierta (la ruta de ayer, por ejemplo) o está haciendo algo, espera.
function showNews(tries = 0) {
  if (isWide()) return;
  const seen = readSeen();
  const news = pendingNews(seen, Object.keys(state.clients || {}).length > 0);
  if (!news.length) { if (!seen) markSeen(); return; }
  // Nunca en medio de algo: solo en el mapa o en la lista, sin escribir y sin la tarjeta de un cliente
  const { path } = parseHash();
  const busy = !['', 'mapa', 'clientes'].includes(path) || document.visibilityState !== 'visible'
    || document.querySelector('#modal-root .modal-back, .sheet') || (document.activeElement && document.activeElement.matches('input, textarea'));
  if (busy) { if (tries < 60) setTimeout(() => showNews(tries + 1), 2000); return; }
  markSeen(NOVEDADES);
  openModal((close) => h('div.news',
    h('h2', 'Novedades'),
    h('ul.news-list', ...news.flatMap((n) => n.puntos).map((p) => h('li', p))),
    h('button.btn.btn-block.btn-primary', { type: 'button', onclick: close }, 'Entendido')));
}

function greetWhenReady() {
  whenSplashGone(() => showGreeting(String(state.settings.saludo ?? '').trim()));
}
