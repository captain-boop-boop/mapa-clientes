// Pestaña Clientes: buscar y abrir la ficha. Va siempre de la A a la Z, con una
// cabecera fina por letra y el abecedario a la izquierda; «Más cerca» y «Hace
// más que no voy» son botones que se encienden y se apagan (sin letras).
import { h, icon, clear } from '../ui.js';
import { activeClients, reviewClients, anyVisits } from '../store.js';
import { navigate, isWide, isDesktop } from '../app.js';
import { me, onMe } from '../map.js';
import { norm, lastVisit, haversine } from '../model.js';
import { header, clientRow, distanceTo, emptyClients, settingsButton, addButton } from './common.js';
import { groupByLetter } from '../letters.js';
import { alphaIndex } from './alphaIndex.js';
import { fitPlaceholder } from './fitPlaceholder.js';

const PAGE = 150;
let lastSort = 'nombre';
let lastQuery = '';

// «Más cerca» solo tiene sentido en el móvil y sabiendo dónde está
const canNear = () => !isDesktop() && !!me.pos;

export default function listView(ctx) {
  const onlyBad = ctx.params.filtro === 'sin-ubicar';
  let sort = onlyBad ? 'nombre' : lastSort;
  let limit = PAGE;
  let shown = [];

  const input = h('input', { type: 'search', 'aria-label': 'Buscar cliente', autocomplete: 'off', enterkeyhint: 'search' });
  const offFit = fitPlaceholder(input, ['Buscar por nombre, pueblo o calle', 'Buscar por nombre o pueblo', 'Buscar cliente']);
  input.value = lastQuery;
  const chips = h('div.chips');
  const list = h('ul.client-list');
  const more = h('div', { style: { padding: '1rem' } });
  const count = h('span');
  const scroller = document.getElementById('panel');
  let tools = null;
  const index = alphaIndex({
    scroller,
    topOf: () => (tools ? tools.getBoundingClientRect().bottom : 0),
    onPick: (letra) => jumpTo(letra),
    onReady: (on) => list.classList.toggle('with-alpha', on),
  });

  // Se enciende y se apaga; apagado, la lista va de la A a la Z
  function toggleChip(id, label) {
    return h('button.chip', {
      type: 'button',
      'aria-pressed': String(mode() === id),
      onclick: () => { sort = mode() === id ? 'nombre' : id; lastSort = sort; limit = PAGE; render(); },
    }, label);
  }

  function mode() {
    if (sort === 'cerca' && !canNear()) return 'nombre';
    if (sort === 'visita' && !anyVisits()) return 'nombre';
    return sort;
  }

  // Salta a la cabecera de esa letra (dejándola justo debajo del buscador)
  function jumpTo(letra) {
    let head = list.querySelector(`.letter-head[data-letra="${letra}"]`);
    if (!head && limit < shown.length) { limit = shown.length; render(); head = list.querySelector(`.letter-head[data-letra="${letra}"]`); }
    if (!head) return;
    scroller.scrollTop += head.getBoundingClientRect().top - tools.getBoundingClientRect().bottom;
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
    const m = mode();
    if (m === 'cerca') arr.sort((a, b) => distanceTo(a) - distanceTo(b) || byName(a, b));
    else if (m === 'visita') arr.sort((a, b) => (lastVisit(a) || '').localeCompare(lastVisit(b) || '') || byName(a, b));
    else return groupByLetter(arr).flatMap((g) => g.clientes);
    return arr;
  }

  function render() {
    clear(chips);
    chips.append(...[
      canNear() ? toggleChip('cerca', 'Más cerca') : null,
      anyVisits() ? toggleChip('visita', 'Hace más que no voy') : null].filter(Boolean));
    // Siempre a la vista en los dos formatos, aunque no haya ninguno (con su 0). En el móvil
    // «Por revisar» solo enseña lo pendiente: se decide en el ordenador.
    if (!onlyBad) {
      const nRev = reviewClients().length;
      const bad = activeClients().filter((c) => c.geo === 'fallo' || c.geo === 'pueblo').length;
      chips.append(
        h('button.chip.review' + (nRev ? '' : '.zero'), { type: 'button', onclick: () => navigate('#/revisar') }, icon('file-spreadsheet'), `Por revisar (${nRev})`),
        h('button.chip.alert' + (bad ? '' : '.zero'), { type: 'button', onclick: () => navigate('#/sin-ubicar') }, icon('triangle-alert'), `Sin ubicar (${bad})`));
    }
    const arr = filtered();
    shown = arr;
    chips.hidden = !chips.childElementCount;
    count.textContent = arr.length === 1 ? '1 cliente' : `${arr.length} clientes`;
    clear(list);
    clear(more);
    const letters = mode() === 'nombre';
    index.setLetters(letters ? groupByLetter(arr).map((g) => g.letra) : []);
    index.refresh(); // cuando la lista ya esté pintada (en el siguiente fotograma)
    if (!activeClients().length) { list.appendChild(h('li', emptyClients())); return; }
    if (!arr.length) {
      list.appendChild(h('li.empty', h('p', onlyBad ? 'Todos los clientes están bien ubicados en el mapa.' : 'No hay ningún cliente que coincida con la búsqueda.')));
      return;
    }
    const row = (c) => clientRow(c, { onClick: () => navigate('#/cliente/' + c.id) });
    if (letters) {
      for (const g of groupByLetter(arr.slice(0, limit))) {
        list.appendChild(h('li.letter-head', { dataset: { letra: g.letra } }, g.letra));
        for (const c of g.clientes) list.appendChild(row(c));
      }
    } else {
      for (const c of arr.slice(0, limit)) list.appendChild(row(c));
    }
    if (arr.length > limit) {
      more.appendChild(h('button.btn.btn-block', { onclick: () => { limit += PAGE; render(); } }, `Ver más (${arr.length - limit} restantes)`));
    }
  }

  input.addEventListener('input', () => { lastQuery = input.value; limit = PAGE; render(); });

  // Sin título «Clientes» (ya lo dice la pestaña de abajo, y en el ordenador se ve que es la
  // lista): arriba el buscador con los tres puntos de Ajustes a la derecha. Igual en los dos
  // formatos: debajo, los botones y, en la línea de cuántos hay, «Tabla» a la derecha. En el
  // móvil, abajo a la derecha, «Añadir cliente» (en el ordenador está sobre el mapa).
  const top = onlyBad ? header('Clientes sin ubicar', { backTo: '#/clientes' }) : null;
  const tableBtn = onlyBad ? null : h('button.chip.table-chip', { type: 'button', onclick: () => navigate('#/tabla'), title: 'Ver todos en una tabla, como el Excel' }, icon('table'), 'Tabla');
  tools = h('div.list-tools' + (top ? '' : '.at-top'),
    onlyBad ? h('p.hint', { style: { margin: 0 } }, 'Estos clientes están en el centro del pueblo o no se han encontrado. Ábrelos y ubícalos en su sitio.') : null,
    h('div.search-row', h('div.search', icon('search'), input), onlyBad ? null : settingsButton()),
    onlyBad ? null : chips,
    h('div.list-meta', h('span.hint', count), tableBtn));

  const withAdd = !onlyBad && !isDesktop();
  const el = h('div.view' + (withAdd ? '.with-add' : ''),
    top, tools, list, more, index.el,
    withAdd ? h('div.list-add', addButton()) : null);

  ctx.subscribe((reason) => { if (['clients', 'geo', 'route'].includes(reason)) render(); });
  let renderedAt = me.pos;
  let nearShown = canNear();
  const offMe = onMe((m) => {
    // En cuanto se sabe dónde está sale «Más cerca»
    if (canNear() !== nearShown) { nearShown = canNear(); render(); return; }
    if (mode() !== 'cerca' || !m.pos) return;
    if (renderedAt && haversine(renderedAt, m.pos) < 300) return;
    renderedAt = m.pos;
    render();
  });
  render();
  return { el, layout: 'panel', cleanup: () => { offMe(); offFit(); index.destroy(); } };
}
