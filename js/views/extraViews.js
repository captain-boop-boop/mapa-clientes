// Pantallas pequeñas: papelera, sin ubicar, ayuda y datos de ejemplo.
import { h, icon, clear, toast } from '../ui.js';
import * as store from '../store.js';
import { state, deletedClients } from '../store.js';
import { navigate, goBack, isDesktop } from '../app.js';
import { newClient } from '../model.js';
import { demoClients } from '../demo.js';
import { header } from './common.js';
import { groupByDay } from '../letters.js';
import listView from './listView.js';

export function unlocatedView(ctx) {
  return listView({ ...ctx, params: { ...ctx.params, filtro: 'sin-ubicar' } });
}

// Papelera: lo borrado más reciente arriba, con una cabecera fina por día (como las de las
// letras en Clientes). Cada cliente se recupera con «Recuperar»; no hay «vaciar»: nada se
// borra del todo desde la app.
export function trashView(ctx) {
  const el = h('div.view');
  function render() {
    clear(el);
    const list = deletedClients();
    el.append(header('Papelera', { backTo: '#/mas' }));
    const body = h('div.view-body');
    el.append(body);
    if (!list.length) {
      body.append(h('div.empty', icon('trash-2'), h('h2', 'La papelera está vacía'), h('p', 'Aquí aparecen los clientes que borres, por si te equivocas.')));
      return;
    }
    body.append(h('p.hint', 'Toca «Recuperar» para que el cliente vuelva al mapa con todas sus notas.'));
    const ul = h('ul.client-list.trash-list');
    for (const g of groupByDay(list)) {
      ul.append(h('li.letter-head.day-head', g.dia));
      for (const c of g.clientes) {
        ul.append(h('li', h('div.client-row', { style: { cursor: 'default' } },
          h('span.main', h('div.name', c.nombre || 'Sin nombre'), c.poblacion ? h('div.sub', c.poblacion) : null),
          h('button.btn', { onclick: () => { store.restoreClient(c.id); toast(`${c.nombre || 'Cliente'} recuperado`); } }, icon('rotate-ccw'), 'Recuperar'))));
      }
    }
    el.append(ul);
  }
  ctx.subscribe((r) => { if (r === 'clients') render(); });
  render();
  return { el, layout: 'panel' };
}

export function helpView() {
  const item = (ic, title, text) => h('div.info-row', icon(ic), h('div', h('div.v', h('b', title)), h('div', { style: { color: 'var(--muted)' } }, text)));
  const movil = [
    item('map', 'El mapa', 'Cada marca rosa es un cliente. Tócala y sale su tarjeta para llamar, mandar un WhatsApp, ir con Google Maps o añadirlo a la ruta. Si hay varios juntos sale «3 clientes»: toca y se acerca. La marca gris con interrogación es que no se encontró la dirección exacta; la naranja con «!» es un cliente con cambios del Excel por revisar, y la verde con ✓, que lo has visitado hoy. El botón del ojo, arriba a la derecha, esconde los clientes visitados hoy y, si lo vuelves a pulsar, los muestra.'),
    item('cloud-check', 'El mapa sin internet', 'En Ajustes (los tres puntos), pulsa una vez «Guardar el mapa sin internet», mejor con wifi. Así el mapa se ve aunque no haya cobertura. Debajo, una línea dice si ya está guardado.'),
    item('locate-fixed', 'Dónde estoy y lo lejos que están', 'El botón redondo de abajo a la derecha, encima de «Añadir cliente», te pone en el mapa (punto azul). En la tarjeta de cada cliente pone a cuántos km está.'),
    item('plus', 'Añadir cliente', 'Con el botón «Añadir cliente», abajo a la derecha (en el mapa y en Clientes). Escribe el nombre y la dirección y pulsa «Guardar cliente»: se ubica solo en el mapa. Si estás en la puerta del cliente, pulsa «Estoy aquí».'),
    item('pencil', 'Editar contacto', 'Abre el cliente y pulsa «Editar contacto». Ahí cambias los datos, escribes una nota o apuntas la visita de hoy, y pulsas «Guardar cambios». Si sales sin guardar, la app te pregunta.'),
    item('table', 'La tabla', 'En Clientes, «Tabla» (a la derecha de cuántos clientes hay): todos con las columnas de tu Excel. En el móvil la tabla es para mirar: buscas, filtras, ordenas y marcas varios para verlos en el mapa. Para cambiar un dato, toca su nombre y pulsa «Editar contacto».'),
    item('file-spreadsheet', 'Por revisar', 'En Clientes, «Por revisar» enseña los datos que el Excel trae distintos de lo que hay en la app. Aquí solo se miran: se decide en el ordenador.'),
    item('route', 'La ruta', 'En el mapa, «Ruta»: elige a quién vas a ver y pulsa «Ordenar por el camino más corto». Si no te gusta el orden, cámbialo con las flechas. Con «Empezar la ruta» te dice a quién toca, y «Llévame con Google Maps» abre el navegador.'),
    item('phone', 'Llamar y WhatsApp', 'Antes de llamar o de abrir WhatsApp la app siempre pregunta, para no hacerlo sin querer. Lo mismo al borrar.'),
    item('trash-2', 'Papelera', 'Si borras un cliente (en «Editar contacto», abajo del todo), va a la papelera. Lo tienes en Ajustes, Papelera, por días y con lo último arriba. «Recuperar» lo devuelve con todas sus notas.'),
    item('refresh-cw', 'El ordenador', 'Lo que apuntas en el móvil pasa solo al ordenador, y lo del ordenador llega aquí. No hay que hacer nada. Todo se guarda primero en el móvil: aunque no haya cobertura, no se pierde.'),
    item('type', 'Letra más grande', 'En Ajustes (los tres puntos, a la derecha del buscador) puedes poner la letra Grande o Muy grande.'),
    item('sun', 'Claro u oscuro', 'En Ajustes, «Tema»: Oscuro (como siempre) o Claro, con fondo blanco. Se cambia al momento y solo en este móvil.'),
  ];
  const pc = [
    item('file-up', 'Cargar Excel', 'En la tabla (Clientes, «Tabla»), «Cargar Excel». Al volver a cargarlo, la app enseña qué ha cambiado. En cada cliente cambiado eliges: usar lo del Excel, quedarte con lo que tienes o decidir más tarde.'),
    item('list', 'Por revisar', 'Lo que dejas para más tarde va a «Por revisar» (en Clientes, arriba). Ahí ves lo de ahora y lo del Excel, y eliges con calma.'),
    item('table', 'La tabla', 'En Clientes, «Tabla» (a la derecha de cuántos clientes hay): todos los clientes con las mismas columnas de tu Excel. Aquí se escribe en las celdas, como en el Excel. «Descargar Excel» baja un Excel con lo que hay en la tabla (las visitas no van en el Excel). En el móvil la tabla solo se mira.'),
    item('pencil', 'Editar contacto', 'En la ficha del cliente, «Editar contacto» cambia sus datos. En la misma ficha escribes notas, apuntas la visita de hoy con «Apuntar visita» y, abajo del todo, está «Borrar cliente».'),
    item('trash-2', 'Papelera', 'Un cliente borrado va a la papelera. Lo tienes en Ajustes, Papelera, por días y con lo último arriba. «Recuperar» lo devuelve con todas sus notas.'),
    item('refresh-cw', 'Sincronizar con el móvil', 'En Ajustes, «Sincronizar con el móvil». Se activa una vez, se enseña un código al móvil y desde entonces va solo. Los datos viajan cifrados y en GitHub no se pueden leer.'),
    item('map', 'El mapa', 'A la derecha. Toca una marca para abrir la ficha del cliente. Arriba a la derecha, el ojo esconde los clientes visitados hoy y, si lo vuelves a pulsar, los muestra. En el ordenador los teléfonos se ven, pero no se llama ni se manda WhatsApp.'),
    item('route', 'La ruta', 'Arriba a la izquierda del mapa, «Ruta» (lleva el número de paradas) la abre en este lado. Eliges a quién vas a ver, la ordenas por el camino más corto o con las flechas, y la imprimes o la abres en Google Maps.'),
    item('plus', 'Añadir cliente', 'Con el botón «Añadir cliente», abajo a la derecha del mapa. Escribe el nombre y la dirección y pulsa «Guardar cliente»: se ubica solo en el mapa.'),
    item('history', 'Historial de cambios', 'En Ajustes, «Historial de cambios»: cada cambio queda guardado y se puede volver a como estaba.'),
    item('sun', 'Claro u oscuro', 'En Ajustes, «Tema»: Oscuro (como siempre) o Claro, con fondo blanco. Se cambia al momento y solo en este ordenador.'),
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
      h('p.hint', 'Son inventados. Cuando quieras empezar de verdad, avisa a Samuel para quitarlos.'),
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
