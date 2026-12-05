// Pantallas pequeñas: papelera, sin ubicar, mi casa, ayuda y datos de ejemplo.
import { h, icon, clear, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { state, deletedClients } from '../store.js';
import { navigate, goBack } from '../app.js';
import * as mapMod from '../map.js';
import { formatRelative, newClient, byName } from '../model.js';
import { geocodeText } from '../geocode.js';
import { demoClients } from '../demo.js';
import { header } from './common.js';
import listView from './listView.js';

export function unlocatedView(ctx) {
  return listView({ ...ctx, params: { ...ctx.params, filtro: 'sin-ubicar' } });
}

export function trashView(ctx) {
  const el = h('div.view');
  function render() {
    clear(el);
    const list = deletedClients().sort((a, b) => (a.borrado < b.borrado ? 1 : -1));
    el.append(header('Papelera', { backTo: '#/mas' }));
    const body = h('div.view-body');
    el.append(body);
    if (!list.length) {
      body.append(h('div.empty', icon('trash-2'), h('h2', 'La papelera está vacía'), h('p', 'Aquí aparecen los clientes que borres, por si te equivocas.')));
      return;
    }
    body.append(h('p.hint', 'Toca "Recuperar" para que el cliente vuelva al mapa con todas sus notas.'));
    body.append(h('ul.client-list', list.map((c) => h('li', h('div.client-row', { style: { cursor: 'default' } },
      h('span.main', h('div.name', c.nombre), h('div.sub', `${c.poblacion ? c.poblacion + ', ' : ''}borrado ${formatRelative(c.borrado)}`)),
      h('button.btn', { onclick: () => { store.restoreClient(c.id); toast(`${c.nombre} recuperado`); } }, icon('rotate-ccw'), 'Recuperar'))))));
    body.append(h('button.btn.btn-danger.btn-block', {
      style: { marginTop: '1.5rem' },
      onclick: async () => {
        const ok = await confirmDialog({ title: '¿Vaciar la papelera?', text: 'Los clientes de la papelera se borrarán para siempre.', ok: 'Vaciar papelera', danger: true });
        if (!ok) return;
        for (const c of deletedClients()) store.purgeClient(c.id);
        toast('Papelera vaciada');
      },
    }, 'Vaciar la papelera'));
  }
  ctx.subscribe((r) => { if (r === 'clients') render(); });
  render();
  return { el, layout: 'panel' };
}

export function homeView(ctx) {
  const el = h('div.view');
  let pos = state.settings.casa ? { ...state.settings.casa } : null;
  const status = h('div');
  const input = h('input', { id: 'casa-dir', placeholder: 'Calle, número y pueblo', autocomplete: 'off' });
  if (pos && pos.label) input.value = pos.label;

  function setStatus(kind, text) {
    status.replaceChildren(text ? h('div.loc-status' + (kind ? '.' + kind : ''), icon(kind === 'bad' ? 'triangle-alert' : 'house'), h('div', text)) : '');
  }
  function place(p, zoom = 17) {
    pos = p;
    mapMod.startPick({ lat: p.lat, lng: p.lng }, (ll) => { pos = { ...pos, lat: ll.lat, lng: ll.lng }; setStatus('', 'Punto movido a mano.'); });
    mapMod.focusPoint(p.lat, p.lng, zoom);
  }

  el.append(header('Mi casa', { backTo: '#/mas' }),
    h('div.view-body',
      h('p', 'Sirve para empezar o terminar las rutas en casa.'),
      h('div.field', h('label', { for: 'casa-dir' }, 'Dirección'), input),
      h('div.row-2', { style: { marginBottom: '0.75rem' } },
        h('button.btn', {
          onclick: async () => {
            const q = input.value.trim();
            if (!q) { input.focus(); return; }
            setStatus('meh', 'Buscando…');
            try {
              const r = await geocodeText(q);
              if (!r) { setStatus('bad', 'No se ha encontrado. Prueba a escribir también el pueblo, o toca en el mapa.'); return; }
              place({ lat: r.lat, lng: r.lng, label: q }, r.calidad === 'pueblo' ? 14 : 17);
              setStatus('', 'Encontrada. Comprueba en el mapa que es tu casa.');
            } catch (e) { setStatus('bad', 'Sin conexión. Toca en el mapa donde está tu casa.'); }
          },
        }, icon('search'), 'Buscar'),
        h('button.btn', {
          onclick: async () => {
            const p = await mapMod.getMyPosition(15000);
            if (!p) { setStatus('bad', 'No se ha podido saber dónde estás.'); return; }
            place({ lat: p[0], lng: p[1], label: input.value.trim() || 'Mi casa' });
            setStatus('', 'Puesta donde estás ahora.');
          },
        }, icon('locate-fixed'), 'Estoy en casa')),
      status,
      h('div.stack', { style: { marginTop: '1rem' } },
        h('button.btn.btn-primary.btn-block', {
          onclick: () => {
            if (!pos) { setStatus('bad', 'Primero busca la dirección o toca en el mapa.'); return; }
            store.setSetting('casa', { lat: pos.lat, lng: pos.lng, label: input.value.trim() || pos.label || 'Mi casa' });
            toast('Casa guardada');
            goBack('#/mas');
          },
        }, icon('check'), 'Guardar'),
        state.settings.casa ? h('button.btn.btn-ghost.btn-block', {
          onclick: () => {
            store.setSetting('casa', null);
            if (state.settings.routeStart === 'casa') store.setSetting('routeStart', 'ubicacion');
            toast('Casa quitada');
            goBack('#/mas');
          },
        }, 'Quitar mi casa') : null)));

  return {
    el,
    layout: 'split',
    afterMount: () => { if (pos) place(pos, 16); },
    onMapClick: (ll) => { place({ lat: ll.lat, lng: ll.lng, label: input.value.trim() }, null); setStatus('', 'Puesta donde has tocado. Puedes mover el punto.'); },
    onMarker: () => {},
    cleanup: () => mapMod.stopPick(),
  };
}

export function helpView() {
  const item = (ic, title, text) => h('div.info-row', icon(ic), h('div', h('div.v', h('b', title)), h('div', { style: { color: 'var(--muted)' } }, text)));
  const el = h('div.view',
    header('Cómo se usa', { backTo: '#/mas' }),
    h('div.view-body',
      h('section.info',
        item('map', 'Mapa', 'Cada punto azul es un cliente. Tócalo para llamar, ir con Google Maps o añadirlo a la ruta. El punto gris con interrogación es que no se ha encontrado la dirección exacta; el verde, que lo has visitado hoy.'),
        item('locate-fixed', 'Dónde estoy', 'El botón redondo te muestra en el mapa (punto azul claro).'),
        item('plus', 'Nuevo cliente', 'Escribe el nombre y la dirección y pulsa "Buscar en el mapa". Si estás en la puerta del cliente, pulsa "Estoy aquí". También puedes dejar el dedo pulsado en el mapa.'),
        item('route', 'Ruta del día', 'En la pestaña Ruta elige los clientes, pulsa "Ordenar por el camino más corto" y mira la ruta en el mapa. Si no te gusta, cambia el orden con las flechas. Luego "Empezar la ruta": te va diciendo a quién toca y con "Llévame" abre Google Maps.'),
        item('sticky-note', 'Notas', 'En la ficha de cada cliente puedes escribir notas y apuntar visitas. Se guardan con la fecha.'),
        item('file-up', 'Excel', 'En Más, "Cargar el Excel". Si te pasan un Excel nuevo, cárgalo otra vez: la app te dice qué ha cambiado.'),
        item('share-2', 'Copia de seguridad', 'En Más, "Enviar copia de seguridad" de vez en cuando (por WhatsApp a ti mismo, por ejemplo). Con esa copia se recupera todo si cambias de móvil, y sirve para ver los datos en el ordenador.'),
        item('type', 'Letra más grande', 'En Más puedes poner la letra Grande o Muy grande.'))));
  return { el, layout: 'panel' };
}

export function demoView() {
  const el = h('div.view',
    header('Clientes de ejemplo', { backTo: '#/mapa' }),
    h('div.view-body',
      h('p', 'Se añaden 24 clientes inventados repartidos por la Comunidad de Madrid para que veas cómo funciona la app.'),
      h('p.hint', 'Cuando quieras empezar de verdad, bórralos desde Más, Opciones avanzadas, Borrar todos los datos.'),
      h('div.stack',
        h('button.btn.btn-primary.btn-block', {
          onclick: () => {
            const list = demoClients(newClient);
            const clients = { ...state.clients };
            for (const c of list) clients[c.id] = c;
            store.replaceClients(clients);
            toast('Añadidos 24 clientes de ejemplo');
            navigate('#/mapa', { replace: true });
          },
        }, icon('plus'), 'Añadir clientes de ejemplo'),
        h('button.btn.btn-ghost.btn-block', { onclick: () => goBack('#/mapa') }, 'Cancelar'))));
  return { el, layout: 'panel' };
}
