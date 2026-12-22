// Pestaña Mapa (móvil): buscador, botones flotantes y tarjeta del cliente.
import { avatarEl } from '../avatar.js';
import { h, icon, clear, toast } from '../ui.js';
import { state, activeClients, getClient, inRoute, addToRoute, removeFromRoute, setSetting } from '../store.js';
import { navigate, goBack, isWide, isDesktop } from '../app.js';
import { mapIds } from '../selection.js';
import * as mapMod from '../map.js';
import { me } from '../map.js';
import { geo } from '../geoqueue.js';
import { norm, addressLine, hasLocation, formatDistance, formatDriveTime, lastVisit, formatRelative } from '../model.js';
import { googleNavigateUrl } from '../routing.js';
import { distanceTo, emptyClients, isApprox, dotClass, settingsButton, addButton, routeChip, eyeButton, phoneActions } from './common.js';
import { fitPlaceholder } from './fitPlaceholder.js';
import { dragToClose } from './sheetDrag.js';
import { showLocationHelp, isIOS } from './locationHelp.js';

let fittedOnce = false;

export function searchClients(q, limit = 8) {
  const terms = norm(q).split(' ').filter(Boolean);
  if (!terms.length) return [];
  const out = [];
  for (const c of activeClients()) {
    const hay = norm([c.nombre, c.poblacion, c.contacto, c.direccion, c.codigo].join(' '));
    if (terms.every((t) => hay.includes(t))) out.push(c);
  }
  out.sort((a, b) => {
    const an = norm(a.nombre).startsWith(terms[0]) ? 0 : 1;
    const bn = norm(b.nombre).startsWith(terms[0]) ? 0 : 1;
    return an - bn || distanceTo(a) - distanceTo(b) || a.nombre.localeCompare(b.nombre, 'es');
  });
  return out.slice(0, limit);
}

// «Ver en el mapa» desde la tabla: solo esos clientes y una barra arriba para volver a la tabla
function fromTableBar(ids) {
  const list = ids.map(getClient).filter((c) => c && !c.borrado);
  const away = list.filter((c) => !hasLocation(c)).length;
  return h('div.map-tabla-bar', { role: 'status' },
    icon('file-spreadsheet'),
    h('div.txt',
      h('b', list.length === 1 ? 'Viendo 1 cliente de la tabla' : `Viendo ${list.length} clientes de la tabla`),
      away ? h('span', away === 1 ? '1 no sale porque está sin ubicar' : `${away} no salen porque están sin ubicar`) : null),
    h('button.btn', { type: 'button', onclick: () => goBack('#/tabla') }, icon('arrow-left'), 'Volver a la tabla'));
}

export default function mapView(ctx) {
  const overlay = h('div.map-ui');
  let selectedId = null;
  const tableIds = ctx.params.tabla ? mapIds() : null;
  // Al recargar la página se pierde la selección: de vuelta a la tabla
  if (ctx.params.tabla && !tableIds) { navigate('#/tabla', { replace: true }); return { layout: 'mapa-tabla' }; }

  // ----- Buscador -----
  const results = h('div.search-results', { hidden: true });
  const input = h('input', { type: 'search', 'aria-label': 'Buscar cliente', enterkeyhint: 'search', autocomplete: 'off' });
  // En el móvil estrecho no cabe entero: entonces solo «Buscar cliente»
  const offFit = fitPlaceholder(input, ['Buscar cliente o pueblo', 'Buscar cliente']);
  const clearBtn = h('button.btn.btn-icon.small.btn-ghost', { type: 'button', 'aria-label': 'Borrar búsqueda', hidden: true, onclick: () => { input.value = ''; showResults(); input.focus(); } }, icon('x'));
  function showResults() {
    const q = input.value.trim();
    clearBtn.hidden = !q;
    clear(results);
    if (!q) { results.hidden = true; return; }
    const found = searchClients(q);
    if (!found.length) {
      results.appendChild(h('div', { style: { padding: '0.9rem 1rem' } }, 'No hay ningún cliente con ese nombre.'));
    }
    for (const c of found) {
      results.appendChild(h('button', { type: 'button', onclick: () => { input.value = ''; showResults(); input.blur(); select(c.id); } },
        h('div', h('b', c.nombre)),
        h('div.sub', ...[c.poblacion, Number.isFinite(distanceTo(c)) ? h('span.nw', 'a ' + formatDistance(distanceTo(c))) : ''].filter(Boolean).flatMap((x, i) => (i ? [', ', x] : [x])))));
    }
    results.hidden = false;
  }
  input.addEventListener('input', showResults);
  // Fila del buscador: la barra y, fuera de ella, el ojo (en el móvil) y los tres puntos de Ajustes
  const eyeBtn = eyeButton(ctx.subscribe);
  const search = h('div.map-search',
    h('div.search-row', h('div.search', icon('search'), input, clearBtn), isDesktop() ? null : eyeBtn, settingsButton()),
    results);

  // ----- Botones sobre el mapa: la ruta -----
  const chips = h('div.map-chips', routeChip(ctx.subscribe));

  // ----- Avisos pasajeros: ubicando clientes y sin conexión -----
  // (los que no se han podido ubicar están en Clientes, «Sin ubicar»)
  const banner = h('div');
  function renderBanner() {
    clear(banner);
    if (geo.running) {
      const pct = geo.total ? Math.round((geo.done / geo.total) * 100) : 0;
      banner.appendChild(h('div.map-banner', icon('map-pin'),
        h('div', { style: { flex: 1 } },
          h('div', `Ubicando clientes en el mapa: ${geo.done} de ${geo.total}`),
          h('div.progress', h('div', { style: { width: pct + '%' } })))));
      return;
    }
    if (geo.offline) {
      banner.appendChild(h('div.map-banner', icon('triangle-alert'), h('div', { style: { flex: 1 } }, 'Sin conexión: algunos clientes se ubicarán en el mapa cuando vuelva internet.')));
    }
  }

  // ----- Botones flotantes: «Dónde estoy» encima de «Añadir» -----
  const locateBtn = h('button.fab.round', { type: 'button', 'aria-label': 'Dónde estoy', title: 'Dónde estoy', onclick: centerOnMe }, icon('locate-fixed'));
  const fabs = h('div.fab-col', locateBtn, addButton());

  let looking = false;
  async function centerOnMe() {
    if (me.pos) { mapMod.focusPoint(me.pos[0], me.pos[1], 15); return; }
    if (looking) return;  // ya se está buscando: un segundo toque no abre otra tarjeta
    looking = true;
    try {
      // Si el móvil ya ha dicho que no, se explica cómo activarla sin hacer esperar
      if (await mapMod.locationDenied()) { askLocation('denied'); return; }
      if (me.error === 'denied') mapMod.restartLocating();  // un «no» de antes puede haber cambiado
      toast('Buscando tu posición…');
      const p = await mapMod.getMyPosition(15000);
      if (!locateBtn.isConnected) return;  // ya se ha ido del mapa
      if (p) mapMod.focusPoint(p[0], p[1], 15);
      else if (me.error === 'denied' || me.error === 'unavailable') askLocation(me.error);
      else toast('No se ha podido saber dónde estás. Prueba otra vez en un momento.');
    } finally { looking = false; }
  }

  // La tarjeta «Ver dónde estás», con lo que hay que hacer en este móvil
  function askLocation(reason) {
    if (document.querySelector('#modal-root .location-help')) return;
    showLocationHelp({
      reason,
      retry: () => {
        if (isIOS()) { location.reload(); return; }
        mapMod.restartLocating();
        centerOnMe();
      },
    });
  }

  // ----- Ocultar visitados (solo icono, arriba a la derecha; se recuerda en este aparato) -----

  // ----- Vacío -----
  // El aviso de que no hay clientes se cierra y no vuelve a salir en este aparato
  const EMPTY_SEEN = 'mis-clientes-aviso-sin-clientes';
  const emptySeen = () => { try { return localStorage.getItem(EMPTY_SEEN) === '1'; } catch (e) { return false; } };
  const empty = h('div.map-empty', emptyClients({
    onDismiss: () => { try { localStorage.setItem(EMPTY_SEEN, '1'); } catch (e) { /* solo se cierra por ahora */ } empty.hidden = true; },
  }));

  // ----- Tarjeta del cliente -----
  const sheetHolder = h('div');
  function renderSheet({ atRest = false } = {}) {
    clear(sheetHolder);
    const c = selectedId && getClient(selectedId);
    if (!c || c.borrado) { selectedId = null; mapMod.setHighlight(null); fabs.hidden = false; return; }
    fabs.hidden = true;
    const d = distanceTo(c);
    const lv = lastVisit(c);
    const routed = inRoute(c.id);
    const phone = phoneActions(c);
    // Con cinco botones (con «WhatsApp») van tres arriba y dos abajo (app.css)
    const five = phone.length + (hasLocation(c) ? 1 : 0) + 2 === 5;
    const sheet = h('div.sheet' + (atRest ? '.at-rest' : ''), { role: 'dialog', 'aria-label': c.nombre },
      h('div.sheet-grip'),
      h('div.sheet-head',
        avatarEl(c, 52, dotClass(c) || ''),
        h('div.sheet-title', h('h2', c.nombre), c.contacto ? h('div.sheet-who', c.contacto) : null),
        h('button.btn.btn-icon.small.btn-ghost', { 'aria-label': 'Cerrar', onclick: () => select(null) }, icon('x'))),
      addressLine(c) ? h('div.meta.addr', addressLine(c)) : null,
      h('div.meta', [Number.isFinite(d) ? `A ${formatDistance(d)} de ti, unos ${formatDriveTime(d)} en coche` : null, lv ? 'Visitado ' + formatRelative(lv) : null].filter(Boolean).join('. ')),
      isApprox(c) ? h('div.warn', icon('triangle-alert'), 'Ubicación aproximada') : null,
      // «Llamar» y «WhatsApp» como en la ficha (en el ordenador, ninguno)
      h('div.actions' + (five ? '.five' : ''), { style: { marginTop: '0.9rem' } },
        ...phone,
        hasLocation(c) ? h('a.action.primary', { href: googleNavigateUrl([c.lat, c.lng]), target: '_blank', rel: 'noopener' }, icon('navigation'), 'Llévame') : null,
        h('button.action' + (routed ? '.on' : ''), {
          type: 'button',
          onclick: () => {
            if (routed) { removeFromRoute(c.id); toast('Quitado de la ruta'); }
            else { addToRoute(c.id); toast(`Añadido a la ruta (${state.route.stops.length})`, { action: 'Ver ruta', onAction: () => navigate('#/ruta') }); }
          },
        }, icon(routed ? 'check' : 'route'), routed ? 'En la ruta' : 'A la ruta'),
        h('button.action', { type: 'button', onclick: () => { history.replaceState(history.state, '', '#/mapa?' + (tableIds ? 'tabla=1&' : '') + 'sel=' + c.id); navigate('#/cliente/' + c.id); } }, icon('user'), 'Ficha')));
    sheetHolder.appendChild(sheet);
    if (!isWide()) dragToClose(sheet, () => select(null));
    mapMod.setHighlight(c);
  }

  // Centra el mapa en el elegido, por encima de su tarjeta
  function focusSelected() {
    const c = selectedId && getClient(selectedId);
    if (c && hasLocation(c)) {
      const sh = sheetHolder.firstChild;
      const hgt = sh ? sh.getBoundingClientRect().height : 0;
      mapMod.focusPoint(c.lat, c.lng, null, hgt);
    }
  }

  function select(id) {
    selectedId = id;
    renderSheet();
    focusSelected();
  }

  function renderAll() {
    if (tableIds) { if (selectedId) renderSheet(); return; }
    const has = activeClients().length > 0;
    empty.hidden = has || emptySeen();
    search.hidden = !has;
    chips.hidden = !has;
    eyeBtn.hidden = !has;
    renderBanner();
    if (selectedId) renderSheet();
  }

  // Desde la tabla: la barra para volver arriba y, en el móvil, «Dónde estoy» y «Añadir» como en
  // el mapa de siempre (en el ordenador «Añadir» ya está sobre el mapa, y no se usa la ubicación)
  if (tableIds) overlay.append(...[fromTableBar(tableIds), isWide() ? null : fabs, sheetHolder].filter(Boolean));
  else if (isDesktop()) overlay.append(search, chips, eyeBtn, banner, empty, fabs, sheetHolder);
  // En el móvil el aviso va encima de «Dónde estoy» y «Añadir cliente», lejos del saludo de arriba
  else { fabs.prepend(empty); overlay.append(search, chips, banner, fabs, sheetHolder); }
  function fitAll() {
    const pts = activeClients().filter(hasLocation).map((c) => [c.lat, c.lng]);
    if (pts.length) { mapMod.fitPoints(pts, 50); fittedOnce = true; }
  }
  function fitTable() {
    const only = new Set(tableIds);
    const pts = activeClients().filter((c) => only.has(c.id) && hasLocation(c)).map((c) => [c.lat, c.lng]);
    if (pts.length) mapMod.fitPoints(pts, 90);
  }

  ctx.subscribe((reason) => {
    if (reason === 'geo' || reason === 'geo-progress') renderBanner();
    if (['clients', 'route', 'geo'].includes(reason)) renderAll();
    // La primera vez que hay clientes en el mapa, se encuadran todos
    if (!tableIds && !fittedOnce && (reason === 'geo' || reason === 'clients')) setTimeout(fitAll, 100);
  });
  renderAll();

  // Recupera la selección al volver de la ficha: la tarjeta ya está en su sitio (sin subir), para
  // que la cara pueda volver a ella; el mapa se centra un momento después, ya con su tamaño
  if (ctx.params.sel) {
    selectedId = ctx.params.sel;
    renderSheet({ atRest: true });
    setTimeout(focusSelected, 50);
  }

  return {
    layout: tableIds ? 'mapa-tabla' : 'map',
    overlay,
    onMarker: (id) => select(id),
    onMapClick: () => { if (selectedId) select(null); },
    cleanup: () => { offFit(); },
    afterMount: () => {
      mapMod.refresh();
      // Desde la tabla se encuadran los elegidos cuando el mapa ya tiene su tamaño nuevo
      if (tableIds) { if (!ctx.params.sel) setTimeout(fitTable, 300); return; }
      if (!fittedOnce) fitAll();
    },
  };
}
