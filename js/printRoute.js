// Ruta en papel: una tabla con el orden, el cliente, la dirección y el
// teléfono, y sitio para apuntar a mano. Se prepara una hoja aparte que solo
// se ve al imprimir (o al guardar como PDF desde el ordenador).
import { h } from './ui.js';
import { hasLocation, addressLine, formatDistance, formatDuration } from './model.js';

const dateFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

function phones(c) {
  return [c.telefono, c.telefono2].map((t) => (t || '').trim()).filter(Boolean);
}

function town(c) {
  return [c.cp, c.poblacion].filter(Boolean).join(' ');
}

// stops: clientes en orden; legs(i): tramo hasta la parada i (o null);
// start/end: { kind: 'casa' | 'me', label? } o null; route: { distance, duration } o null
export function buildSheet({ stops, legs = () => null, start = null, end = null, route = null, casa = null, now = new Date() }) {
  const n = stops.length;
  const bits = [`${n} ${n === 1 ? 'visita' : 'visitas'}`];
  if (route && route.distance) bits.push(formatDistance(route.distance), `unos ${formatDuration(route.duration)} en coche`);
  const day = dateFmt.format(now).replace(',', '');

  const rows = [];
  const casaText = casa ? (casa.label && casa.label !== 'Mi casa' ? casa.label : '') : '';
  if (start && start.kind === 'casa') {
    rows.push(h('tr.p-end', h('td.p-num', '▶'), h('td', { colSpan: 4 }, h('b', 'Salgo de casa'), casaText ? h('span.p-soft', ' ' + casaText) : null)));
  }
  stops.forEach((c, i) => {
    const leg = legs(i);
    const tels = phones(c);
    rows.push(h('tr',
      h('td.p-num',
        h('span.p-n', String(i + 1)),
        h('span.p-box', { 'aria-hidden': 'true' })),
      h('td.p-client',
        h('div.p-name', c.nombre || 'Sin nombre'),
        c.contacto ? h('div.p-soft', c.contacto) : null,
        leg ? h('div.p-leg', `${formatDuration(leg.duration)} ${i > 0 ? 'desde la anterior' : start && start.kind === 'casa' ? 'desde casa' : 'desde la salida'}`) : null),
      h('td.p-addr',
        c.direccion ? h('div', c.direccion) : null,
        town(c) ? h('div', town(c)) : null,
        !addressLine(c) ? h('div.p-soft', 'Sin dirección') : null,
        !hasLocation(c) && addressLine(c) ? h('div.p-leg', 'No está en el mapa') : null),
      h('td.p-tel', tels.length ? tels.map((t) => h('div', t)) : h('div.p-soft', 'Sin teléfono')),
      h('td.p-notes')));
  });
  if (end) {
    const leg = legs(n);
    rows.push(h('tr.p-end', h('td.p-num', '■'), h('td', { colSpan: 4 },
      h('b', end.kind === 'casa' ? 'Vuelta a casa' : 'Vuelta al punto de salida'),
      leg ? h('span.p-soft', `, ${formatDuration(leg.duration)} desde la última`) : null)));
  }

  return h('div#print-sheet',
    h('header.p-head',
      h('h1', 'Ruta de visitas'),
      h('p', `Preparada el ${day}. ${bits.join(', ')}.`)),
    h('table.p-table',
      h('colgroup', h('col.c-num'), h('col.c-client'), h('col.c-addr'), h('col.c-tel'), h('col.c-notes')),
      h('thead', h('tr', h('th', 'Nº'), h('th', 'Cliente'), h('th', 'Dirección'), h('th', 'Teléfono'), h('th', 'Apuntes'))),
      h('tbody', rows)),
    h('footer.p-foot', 'Los tiempos son aproximados y sin contar las paradas.'));
}

export function printRoute(opts) {
  document.getElementById('print-sheet')?.remove();
  const sheet = buildSheet(opts);
  document.body.append(sheet);
  const done = () => { sheet.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  // Deja que el navegador pinte la hoja antes de abrir el cuadro de imprimir
  requestAnimationFrame(() => setTimeout(() => window.print(), 30));
}
