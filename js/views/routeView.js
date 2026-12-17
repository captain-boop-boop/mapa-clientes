// Pestaña Ruta: preparar las visitas del día, verlas en el mapa y seguirlas.
import { h, icon, clear, toast, confirmDialog, textDialog } from '../ui.js';
import * as store from '../store.js';
import { state } from '../store.js';
import { navigate, routeInfo, routeStops, routeEnds, recomputeRoute, legTo, bestOrder, isDesktop } from '../app.js';
import * as mapMod from '../map.js';
import { hasLocation, formatDistance, formatDuration, formatDriveTime, addressLine, telHref, primaryPhone, activeNotes, haversine } from '../model.js';
import { googleNavigateUrl, googleRouteUrl, GOOGLE_MAX_WAYPOINTS } from '../routing.js';
import { header, phoneAttrs } from './common.js';
import { printRoute } from '../printRoute.js';

export default function routeView(ctx) {
  const el = h('div.view');
  let lastFitKey = null;

  function seg(options, value, onPick) {
    return h('div.segmented', options.map(([v, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => onPick(v) }, label)));
  }

  function fitMap(force = false) {
    const stops = routeStops().filter(hasLocation);
    const pts = stops.map((c) => [c.lat, c.lng]);
    const { start, end } = routeEnds();
    if (start) pts.push([start.lat, start.lng]);
    if (end) pts.push([end.lat, end.lng]);
    const key = pts.map((p) => p.join(',')).join(';');
    if (!force && key === lastFitKey) return;
    lastFitKey = key;
    if (pts.length) mapMod.fitPoints(pts, 36);
  }

  function summary() {
    const r = routeInfo.route;
    const n = routeStops().length;
    const box = h('div.route-summary', h('span', h('b', String(n)), n === 1 ? ' visita' : ' visitas'));
    if (routeInfo.loading && !r) box.append(h('span', 'Calculando la ruta…'));
    if (r && r.distance) {
      box.append(h('span', h('b', formatDistance(r.distance))), h('span', h('b', formatDuration(r.duration)), ' en coche'));
      if (r.source !== 'osrm') box.append(h('span.estimate', 'Sin internet: distancias y tiempos aproximados.'));
    }
    return box;
  }

  function endRow(label, kind) {
    return h('li.stop.endpoint',
      h('span.num', icon(kind === 'casa' ? 'house' : 'locate-fixed')),
      h('div.main', h('div.name', label)));
  }

  function legRow(index) {
    const leg = legTo(index);
    if (!leg) return null;
    return h('li.leg', icon('car'), `${formatDuration(leg.duration)}, ${formatDistance(leg.distance)}`);
  }

  function renderPlanning(body) {
    const stops = routeStops();
    const s = state.settings;
    const hasCasa = !!(s.casa && Number.isFinite(s.casa.lat));

    body.append(h('section',
      h('div.field',
        h('label', 'Salgo de'),
        seg([['ubicacion', isDesktop() ? 'Primer cliente' : 'Donde estoy'], ['casa', 'Mi casa']], s.routeStart, (v) => {
          if (v === 'casa' && !hasCasa) { askCasa(); return; }
          store.setSetting('routeStart', v);
        })),
      h('label.toggle',
        h('input', {
          type: 'checkbox', checked: s.routeEnd === 'salida' || s.routeEnd === 'casa',
          onchange: (e) => store.setSetting('routeEnd', e.target.checked ? 'salida' : 'ultimo'),
        }),
        s.routeStart === 'casa' ? 'Volver a casa al terminar' : 'Volver al punto de salida al terminar')));
    if (isDesktop() && state.route.started) store.stopRoute();

    body.append(h('section', summary()));

    const { start, end } = routeEnds();
    const list = h('ol.stops');
    if (start) list.append(endRow(start.kind === 'casa' ? 'Salida: mi casa' : 'Salida: donde estoy', start.kind));
    stops.forEach((c, i) => {
      if (start || i > 0) { const lr = legRow(i); if (lr) list.append(lr); }
      list.append(h('li.stop',
        h('span.num', String(i + 1)),
        h('div.main', { onclick: () => navigate('#/cliente/' + c.id), style: { cursor: 'pointer' } },
          h('div.name', c.nombre),
          h('div.sub', hasLocation(c) ? (c.poblacion || c.direccion || '') : 'Sin posición en el mapa: no entra en la ruta')),
        h('div.moves',
          h('button.btn.btn-icon.small', { 'aria-label': 'Subir', disabled: i === 0, onclick: () => store.moveInRoute(c.id, -1) }, icon('chevron-up')),
          h('button.btn.btn-icon.small', { 'aria-label': 'Bajar', disabled: i === stops.length - 1, onclick: () => store.moveInRoute(c.id, 1) }, icon('chevron-down')),
          h('button.btn.btn-icon.small', {
            'aria-label': 'Quitar de la ruta',
            onclick: () => {
              const idx = state.route.stops.indexOf(c.id);
              store.removeFromRoute(c.id);
              toast(`${c.nombre} quitado`, { action: 'Deshacer', onAction: () => { const s2 = state.route.stops.slice(); s2.splice(idx, 0, c.id); store.setRouteOrder(s2); } });
            },
          }, icon('x')))));
    });
    if (end) {
      const lr = legRow(stops.length);
      if (lr) list.append(lr);
      list.append(endRow(end.kind === 'casa' ? 'Llegada: mi casa' : 'Llegada: punto de salida', end.kind));
    }

    body.append(h('section',
      stops.length > 1 ? h('button.btn.btn-block', { style: { marginBottom: '0.75rem' }, onclick: optimize }, icon('sparkles'), 'Ordenar por el camino más corto') : null,
      list,
      h('button.btn.btn-block', { style: { marginTop: '0.9rem' }, onclick: () => navigate('#/ruta/elegir') }, icon('plus'), 'Añadir más clientes')));

    const located = stops.filter(hasLocation);
    body.append(h('section.stack',
      isDesktop() ? null : h('button.btn.btn-primary.btn-block', { style: { minHeight: '4rem', fontSize: '1.15rem' }, disabled: !located.length, onclick: () => { store.startRoute(); } }, icon('play'), 'Empezar la ruta'),
      isDesktop() && stops.length ? h('button.btn.btn-block', { onclick: doPrint }, icon('printer'), 'Imprimir la ruta') : null,
      located.length ? h('a.btn.btn-block', { href: googleFullRoute(located), target: '_blank', rel: 'noopener', onclick: () => store.markRouteUsed() },
        icon('navigation'), 'Abrir toda la ruta en Google Maps') : null,
      located.length > GOOGLE_MAX_WAYPOINTS + 1 ? h('p.hint', `Google Maps solo admite 10 paradas: se abrirán las 10 primeras. Con "Empezar la ruta" vas de una en una sin límite.`) : null,
      h('p.hint', 'Si el orden no te convence, cámbialo con las flechas: la ruta del mapa se actualiza sola.')));
  }

  // Ruta en papel desde el ordenador (o guardada como PDF)
  function doPrint() {
    const stops = routeStops();
    const { start, end } = routeEnds();
    store.markRouteUsed();
    printRoute({ stops, legs: (i) => legTo(i), start, end, route: routeInfo.route, casa: state.settings.casa });
  }

  // Toda la ruta en Google Maps, respetando la salida (casa) y la vuelta (casa o punto de salida)
  function googleFullRoute(located) {
    const pts = located.map((c) => [c.lat, c.lng]);
    const end = routeInfo.end;
    const origin = routeInfo.start && routeInfo.start.kind === 'casa' ? [routeInfo.start.lat, routeInfo.start.lng] : null;
    if (end) return googleRouteUrl([...pts.slice(0, GOOGLE_MAX_WAYPOINTS), [end.lat, end.lng]], origin);
    return googleRouteUrl(pts, origin);
  }

  function renderGuided(body) {
    const r = state.route;
    const stops = routeStops();
    const cur = stops[r.current];
    const total = stops.length;
    if (!cur) {
      const nVis = r.visited.length;
      body.append(h('section.empty',
        icon('circle-check'),
        h('h2', 'Ruta terminada'),
        h('p', nVis === total ? `Has visitado los ${total} clientes.` : `Has visitado ${nVis} de ${total} clientes.`),
        h('div.stack',
          h('button.btn.btn-primary.btn-block', { onclick: async () => { store.clearRoute(); toast('Ruta vaciada'); } }, icon('trash-2'), 'Vaciar la ruta'),
          h('button.btn.btn-block', { onclick: () => store.stopRoute() }, icon('list'), 'Volver a la lista'))));
      return;
    }
    const lastNote = activeNotes(cur)[0];
    const leg = legTo(r.current);
    let far = null;
    if (mapMod.me.pos && hasLocation(cur)) {
      { const dm = haversine(mapMod.me.pos, [cur.lat, cur.lng]); far = `A ${formatDistance(dm)}, unos ${formatDriveTime(dm)} en coche`; }
    } else if (leg) {
      far = `${formatDuration(leg.duration)}, ${formatDistance(leg.distance)}`;
    }
    body.append(h('section.sign', { 'aria-live': 'polite' },
      h('div.step', h('span.num', String(r.current + 1)), `Visita ${r.current + 1} de ${total}`),
      h('h2', cur.nombre),
      h('div.addr', addressLine(cur) || 'Sin dirección'),
      far ? h('div.far', far) : null,
      lastNote ? h('div.note-line', 'Última nota: ' + lastNote.texto) : null,
      h('div.stack',
        hasLocation(cur)
          ? h('a.btn.btn-go.btn-block', { href: googleNavigateUrl([cur.lat, cur.lng]), target: '_blank', rel: 'noopener' }, icon('navigation'), 'Llévame con Google Maps')
          : h('div.note-line', 'Este cliente no tiene posición en el mapa.'),
        visitedButton(),
        h('div.row-2',
          primaryPhone(cur) ? h('a.btn.btn-line', { href: telHref(primaryPhone(cur)), ...phoneAttrs(cur, primaryPhone(cur)) }, icon('phone'), 'Llamar') : h('span'),
          h('button.btn.btn-line', { onclick: () => navigate('#/cliente/' + cur.id) }, icon('user'), 'Ver ficha')))));

    body.append(h('section.stack',
      h('button.btn.btn-block', {
        onclick: () => { store.markRouteStop(cur.id, 'skipped'); toast('Saltado. Sigue con el siguiente.'); },
      }, icon('skip-forward'), 'Saltar este')));

    // El botón principal va justo debajo de «Llévame», para que siempre se vea
    function visitedButton() {
      return h('button.btn.btn-green.btn-block', {
        style: { minHeight: '4rem', fontSize: '1.15rem' },
        onclick: async () => {
          const texto = await textDialog({
            title: `Visita a ${cur.nombre}`,
            text: '¿Quieres apuntar algo? Es opcional.',
            placeholder: 'Por ejemplo: pedido para el jueves',
            ok: 'Guardar y seguir',
            skip: 'Seguir sin nota',
          });
          if (texto === null) return;
          store.addVisit(cur.id, texto);
          store.markRouteStop(cur.id, 'visited');
          toast('Visita apuntada');
        },
      }, icon('circle-check'), 'Ya lo he visitado');
    }

    const rest = h('ol.stops');
    stops.forEach((c, i) => {
      const visited = r.visited.includes(c.id);
      const skipped = r.skipped.includes(c.id);
      rest.append(h('li.stop' + (visited ? '.visited' : ''),
        h('span.num', visited ? icon('check') : String(i + 1)),
        h('div.main', h('div.name', c.nombre), h('div.sub', visited ? 'Visitado' : skipped ? 'Saltado' : i === r.current ? 'Ahora' : (c.poblacion || ''))),
        skipped && !visited ? h('button.btn.small', {
          style: { minHeight: '2.9rem' },
          onclick: () => { state.route.skipped = state.route.skipped.filter((x) => x !== c.id); state.route.current = i; store.save('route'); },
        }, 'Ir') : null));
    });
    body.append(h('section', h('h2.section-title', 'Todas las paradas'), rest));
  }

  async function optimize() {
    const before = state.route.stops.slice();
    toast('Buscando el mejor orden…');
    try {
      const ids = await bestOrder();
      if (!ids) return;
      const same = ids.every((x, i) => x === before[i]);
      store.setRouteOrder(ids);
      if (same) toast('El orden ya era el más corto.');
      else toast('Ruta ordenada. Mírala en el mapa.', { action: 'Deshacer', onAction: () => store.setRouteOrder(before) });
    } catch (e) {
      toast('No se ha podido calcular. Prueba otra vez.');
    }
  }

  async function askCasa() {
    const ok = await confirmDialog({ title: 'Aún no has dicho dónde está tu casa', text: 'Indícala una vez y la podrás usar como salida o llegada de las rutas.', ok: 'Indicar mi casa' });
    if (ok) navigate('#/casa');
  }

  let lastMode = null;
  function render() {
    const stops = routeStops();
    const r = state.route;
    // Al empezar la ruta o pasar a la siguiente visita, se vuelve arriba
    const mode = r.started ? 'guided-' + r.current : 'plan';
    const scroll = mode === lastMode ? document.getElementById('panel').scrollTop : 0;
    lastMode = mode;
    clear(el);
    const actions = [];
    if (stops.length && r.started) actions.push(h('button.btn', { onclick: () => store.stopRoute() }, icon('list'), 'Ver lista'));
    else if (stops.length) {
      actions.push(h('button.btn.btn-ghost', {
        onclick: async () => {
          const ok = await confirmDialog({ title: '¿Vaciar la ruta?', text: 'Se quitan todas las paradas. Los clientes no se borran.', ok: 'Vaciar ruta', danger: true });
          if (ok) { store.clearRoute(); toast('Ruta vaciada'); }
        },
      }, 'Vaciar'));
    }
    el.append(header('Mi ruta', { backTo: isDesktop() ? '#/clientes' : '#/mapa', actions }));
    const body = h('div.view-body');
    el.append(body);
    if (!stops.length) {
      body.append(h('div.empty',
        icon('route'),
        h('h2', 'Elige a quién vas a visitar'),
        h('p', 'Añade los clientes de hoy. La app te propone el orden y lo ves dibujado en el mapa.'),
        h('div.stack',
          h('button.btn.btn-primary.btn-block', { onclick: () => navigate('#/ruta/elegir') }, icon('plus'), 'Elegir clientes'),
          h('p.hint', 'También puedes tocar un cliente en el mapa y pulsar "A la ruta".'))));
    } else if (r.started) {
      renderGuided(body);
    } else {
      renderPlanning(body);
    }
    document.getElementById('panel').scrollTop = scroll;
    // Sin paradas el panel ocupa toda la pantalla; con paradas, se ve el mapa arriba
    document.body.className = stops.length ? 'layout-split' : 'layout-panel';
    mapMod.refresh();
  }

  function focusCurrent() {
    const r = state.route;
    if (!r.started) { fitMap(); return; }
    const cur = routeStops()[r.current];
    if (cur && hasLocation(cur)) {
      const pts = [[cur.lat, cur.lng]];
      if (mapMod.me.pos) pts.push(mapMod.me.pos);
      mapMod.fitPoints(pts, 50);
    }
  }

  ctx.subscribe((reason) => {
    if (['route', 'clients', 'settings', 'route-geo'].includes(reason)) {
      render();
      if (reason === 'route' || reason === 'settings') { lastFitKey = null; setTimeout(focusCurrent, 50); }
    }
  });
  render();
  recomputeRoute();

  return {
    el,
    layout: routeStops().length ? 'split' : 'panel',
    afterMount: () => { mapMod.refresh(); setTimeout(() => focusCurrent(), 80); },
    onMarker: (id) => navigate('#/cliente/' + id),
  };
}
