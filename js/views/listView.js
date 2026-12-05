// Pestaña Clientes: buscar, ordenar y abrir la ficha.
import { h, icon, clear } from '../ui.js';
import { activeClients, reviewClients, anyVisits } from '../store.js';
import { navigate, isWide, isDesktop } from '../app.js';
import { me, onMe } from '../map.js';
import { norm, lastVisit, haversine } from '../model.js';
import { header, clientRow, distanceTo, emptyClients } from './common.js';

const PAGE = 150;
let lastSort = null;
let lastQuery = '';

export default function listView(ctx) {
  const onlyBad = ctx.params.filtro === 'sin-ubicar';
  let sort = lastSort || (me.pos ? 'cerca' : 'nombre');
  if (isDesktop() && sort === 'cerca') sort = 'nombre';
  let limit = PAGE;

  const input = h('input', { type: 'search', placeholder: 'Buscar por nombre, pueblo o calle', 'aria-label': 'Buscar cliente', autocomplete: 'off', enterkeyhint: 'search' });
  input.value = lastQuery;
  const chips = h('div.chips');
  const list = h('ul.client-list');
  const more = h('div', { style: { padding: '1rem' } });
  const count = h('span');

  function sortChip(id, label) {
    return h('button.chip', { type: 'button', 'aria-pressed': String(sort === id), onclick: () => { sort = id; lastSort = id; limit = PAGE; render(); } }, label);
  }

  function filtered() {
    const terms = norm(input.value).split(' ').filter(Boolean);
    let arr = activeClients();
    if (onlyBad) arr = arr.filter((c) => c.geo === 'fallo' || c.geo === 'pueblo');
    if (terms.length) {
      arr = arr.filter((c) => {
        const hay = norm([c.nombre, c.poblacion, c.direccion, c.contacto, c.codigo, c.cp].join(' '));
        return terms.every((t) => hay.includes(t));
      });
    }
    const byName = (a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
    if (sort === 'cerca') arr.sort((a, b) => distanceTo(a) - distanceTo(b) || byName(a, b));
    else if (sort === 'visita') arr.sort((a, b) => (lastVisit(a) || '').localeCompare(lastVisit(b) || '') || byName(a, b));
    else arr.sort(byName);
    return arr;
  }

  function render() {
    clear(chips);
    chips.append(...[
      isDesktop() ? null : sortChip('cerca', 'Más cerca'),
      sortChip('nombre', 'De la A a la Z'),
      anyVisits() ? sortChip('visita', 'Hace más que no voy') : null].filter(Boolean));
    const nRev = isDesktop() && !onlyBad ? reviewClients().length : 0;
    if (nRev) {
      chips.append(h('button.chip.review', { type: 'button', onclick: () => navigate('#/revisar') }, icon('file-spreadsheet'), `Por revisar (${nRev})`));
    }
    const bad = activeClients().filter((c) => c.geo === 'fallo' || c.geo === 'pueblo').length;
    if (bad && !onlyBad) {
      chips.append(h('button.chip.alert', { type: 'button', onclick: () => navigate('#/sin-ubicar') }, icon('triangle-alert'), `Sin ubicar (${bad})`));
    }
    const arr = filtered();
    count.textContent = arr.length === 1 ? '1 cliente' : `${arr.length} clientes`;
    clear(list);
    clear(more);
    if (!activeClients().length) { list.appendChild(h('li', emptyClients())); return; }
    if (!arr.length) {
      list.appendChild(h('li.empty', h('p', onlyBad ? 'Todos los clientes están bien colocados en el mapa.' : 'No hay ningún cliente que coincida con la búsqueda.')));
      return;
    }
    for (const c of arr.slice(0, limit)) {
      list.appendChild(clientRow(c, { onClick: () => navigate('#/cliente/' + c.id) }));
    }
    if (arr.length > limit) {
      more.appendChild(h('button.btn.btn-block', { onclick: () => { limit += PAGE; render(); } }, `Ver más (${arr.length - limit} restantes)`));
    }
  }

  input.addEventListener('input', () => { lastQuery = input.value; limit = PAGE; render(); });

  const el = h('div.view',
    header(onlyBad ? 'Clientes sin ubicar' : 'Clientes', {
      back: onlyBad,
      backTo: '#/clientes',
      actions: onlyBad ? [] : isDesktop()
        ? [h('button.btn', { onclick: () => navigate('#/tabla'), title: 'Ver todos en una tabla, como el Excel' }, icon('file-spreadsheet'), 'Tabla'),
          h('button.btn.btn-primary', { onclick: () => navigate('#/nuevo') }, icon('plus'), 'Nuevo')]
        : [h('button.btn.btn-icon.btn-ghost', { 'aria-label': 'Ajustes', onclick: () => navigate('#/mas') }, icon('settings'))],
    }),
    h('div.list-tools',
      onlyBad ? h('p.hint', { style: { margin: 0 } }, 'Estos clientes están en el centro del pueblo o no se han encontrado. Ábrelos y colócalos en su sitio.') : null,
      h('div.search', icon('search'), input),
      onlyBad ? null : chips,
      h('div.hint', count)),
    list, more);

  ctx.subscribe((reason) => { if (['clients', 'geo', 'route'].includes(reason)) render(); });
  let renderedAt = me.pos;
  const offMe = onMe((m) => {
    if (sort !== 'cerca' || !m.pos) return;
    if (renderedAt && haversine(renderedAt, m.pos) < 300) return;
    renderedAt = m.pos;
    render();
  });
  render();
  return { el, layout: 'panel', cleanup: offMe };
}
