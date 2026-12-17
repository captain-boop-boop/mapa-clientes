// Pantallas pequeñas: papelera, sin ubicar, mi casa, ayuda y datos de ejemplo.
import { h, icon, clear, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { state, deletedClients } from '../store.js';
import { navigate, goBack, isDesktop } from '../app.js';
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
  const movil = [
    item('map', 'El mapa', 'Cada marca rosa es un cliente. Tócala y sale su tarjeta para llamar, ir con Google Maps o añadirlo a la ruta. Si hay varios juntos sale «3 clientes»: toca y se acerca. La marca gris con interrogación es que no se encontró la dirección exacta; la naranja con «!» es un cliente con cambios del Excel por revisar, y la verde con ✓, que lo has visitado hoy. El botón del ojo, arriba a la derecha, esconde los clientes visitados hoy y, si lo vuelves a pulsar, los muestra.'),
    item('locate-fixed', 'Dónde estoy y lo lejos que están', 'El botón redondo de abajo a la derecha, encima de «Añadir», te pone en el mapa (punto azul). Con «Distancias» salen círculos a 2, 5, 10 y 20 km. En la tarjeta de cada cliente pone a cuántos km está.'),
    item('plus', 'Añadir un cliente', 'Con el botón «Añadir», abajo a la derecha (en el mapa y en Clientes). Escribe el nombre y la dirección y pulsa «Guardar cliente»: se coloca solo en el mapa. Si estás en la puerta del cliente, pulsa «Estoy aquí».'),
    item('pencil', 'Cambiar datos y escribir notas', 'Abre el cliente y pulsa «Editar contacto». Ahí cambias los datos, escribes una nota o apuntas la visita de hoy, y pulsas «Guardar cambios». Si sales sin guardar, la app te pregunta.'),
    item('table', 'La tabla', 'En Clientes, «Tabla» (a la derecha de cuántos clientes hay): todos con las columnas de tu Excel. En el móvil la tabla es para mirar: buscas, filtras, ordenas y marcas varios para verlos en el mapa. Para cambiar un dato, toca su nombre y pulsa «Editar contacto».'),
    item('file-spreadsheet', 'Por revisar', 'En Clientes, «Por revisar» enseña los datos que el Excel trae distintos de lo que hay en la app. Aquí solo se miran: se decide en el ordenador.'),
    item('route', 'La ruta', 'En el mapa, «Ruta»: elige a quién vas a ver y pulsa «Ordenar por el camino más corto». Si no te gusta el orden, cámbialo con las flechas. Con «Empezar la ruta» te dice a quién toca, y «Llévame con Google Maps» abre el navegador.'),
    item('phone', 'Llamar', 'Antes de llamar la app siempre pregunta, para no llamar sin querer. Lo mismo al borrar.'),
    item('refresh-cw', 'El ordenador', 'Lo que apuntas en el móvil pasa solo al ordenador, y lo del ordenador llega aquí. No hay que hacer nada. Todo se guarda primero en el móvil: aunque no haya cobertura, no se pierde.'),
    item('type', 'Letra más grande', 'En Ajustes (los tres puntos, a la derecha del buscador) puedes poner la letra Grande o Muy grande.'),
  ];
  const pc = [
    item('file-up', 'Cargar el Excel', 'En Ajustes (los tres puntos, a la derecha del buscador), «Cargar el Excel». Al volver a cargarlo, la app enseña qué ha cambiado. En cada cliente cambiado eliges: usar lo del Excel, quedarte con lo que tienes o decidir más tarde.'),
    item('list', 'Por revisar', 'Lo que dejas para más tarde va a «Por revisar» (en Clientes, arriba). Ahí ves lo de ahora y lo del Excel, y eliges con calma.'),
    item('table', 'La tabla (Excel definitivo)', 'En Clientes, «Tabla» (a la derecha de cuántos clientes hay): todos los clientes con las mismas columnas de tu Excel. Aquí se escribe en las celdas, como en el Excel. «Descargar Excel» lo saca con las notas y las visitas al final. En el móvil la tabla solo se mira.'),
    item('refresh-cw', 'Sincronizar con el móvil', 'En Ajustes, «Sincronizar con el móvil». Se activa una vez, se enseña un código al móvil y desde entonces va solo. Los datos viajan cifrados y en GitHub no se pueden leer.'),
    item('map', 'El mapa', 'A la derecha. Toca una marca para abrir la ficha del cliente. Arriba a la izquierda, «Ruta» abre la ruta en este lado (lleva el número de paradas). Arriba a la derecha, el ojo esconde los clientes visitados hoy y, si lo vuelves a pulsar, los muestra. En el ordenador los teléfonos se ven, pero no se llama.'),
    item('plus', 'Añadir un cliente', 'Con el botón «Añadir», abajo a la derecha del mapa.'),
    item('share-2', 'Copia de seguridad', 'En Ajustes, «Enviar copia de seguridad» guarda un archivo con todo. Ojo: ese archivo no va cifrado.'),
  ];
  const el = h('div.view',
    header('Cómo se usa', { backTo: '#/mas' }),
    h('div.view-body', h('section.info', ...(isDesktop() ? pc : movil))));
  return { el, layout: 'panel' };
}

export function demoView() {
  const el = h('div.view',
    header('Clientes de ejemplo', { backTo: '#/mapa' }),
    h('div.view-body',
      h('p', 'Se añaden 24 clientes inventados repartidos por la Comunidad de Madrid para que veas cómo funciona la app.'),
      h('p.hint', 'Cuando quieras empezar de verdad, bórralos desde Ajustes, Opciones avanzadas, Borrar todos los datos.'),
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
