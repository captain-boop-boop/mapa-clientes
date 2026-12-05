// Elegir los clientes de la ruta marcando casillas.
import { h, icon, clear } from '../ui.js';
import { state, activeClients, inRoute, addToRoute, removeFromRoute } from '../store.js';
import { goBack } from '../app.js';
import { me } from '../map.js';
import { norm, hasLocation } from '../model.js';
import { header, clientRow, distanceTo, visitText } from './common.js';

export default function pickStopsView(ctx) {
  const input = h('input', { type: 'search', placeholder: 'Buscar por nombre o pueblo', 'aria-label': 'Buscar cliente', autocomplete: 'off' });
  const list = h('ul.client-list');
  const doneBtn = h('button.btn.btn-primary.btn-block', { onclick: () => goBack('#/ruta') });
  const boxes = new Map();
  let limit = 150;

  function updateChecks() {
    for (const [id, cb] of boxes) {
      const on = inRoute(id);
      cb.classList.toggle('on', on);
      const btn = cb.closest('button');
      if (btn) btn.setAttribute('aria-pressed', String(on));
      cb.replaceChildren(on ? icon('check') : '');
    }
    const n = state.route.stops.length;
    doneBtn.replaceChildren(icon('check'), n ? `Listo (${n} ${n === 1 ? 'cliente' : 'clientes'})` : 'Listo');
  }

  // El orden se calcula al abrir y al buscar; marcar no mueve la lista
  function render() {
    const terms = norm(input.value).split(' ').filter(Boolean);
    const arr = activeClients().filter((c) => {
      if (!terms.length) return true;
      const hay = norm([c.nombre, c.poblacion, c.direccion, c.contacto].join(' '));
      return terms.every((t) => hay.includes(t));
    });
    const byName = (a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
    arr.sort((a, b) => (inRoute(b.id) - inRoute(a.id)) || (me.pos ? distanceTo(a) - distanceTo(b) : 0) || byName(a, b));
    clear(list);
    boxes.clear();
    for (const c of arr.slice(0, limit)) {
      const cb = h('span.check-box', { 'aria-hidden': 'true' });
      boxes.set(c.id, cb);
      list.append(clientRow(c, {
        checkbox: cb,
        extraSide: hasLocation(c) ? visitText(c) : 'sin ubicar',
        onClick: () => {
          if (inRoute(c.id)) removeFromRoute(c.id); else addToRoute(c.id);
        },
      }));
    }
    if (arr.length > limit) list.append(h('li', { style: { padding: '1rem' } }, h('button.btn.btn-block', { onclick: () => { limit += 150; render(); } }, 'Ver más')));
    updateChecks();
  }
  input.addEventListener('input', render);

  const el = h('div.view',
    header('Elegir clientes', { backTo: '#/ruta' }),
    h('div.list-tools', h('div.search', icon('search'), input), h('p.hint', { style: { margin: 0 } }, 'Toca los clientes que vas a visitar.')),
    list,
    h('div', { style: { position: 'sticky', bottom: 0, padding: '0.75rem 1rem', background: 'var(--page)', borderTop: '1px solid var(--line)' } }, doneBtn));

  ctx.subscribe((reason) => { if (reason === 'route') updateChecks(); if (reason === 'clients') render(); });
  render();
  return { el, layout: 'panel' };
}
