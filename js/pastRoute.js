// Ruta de un día anterior que se quedó sin apuntar: al abrir la app al día
// siguiente se pregunta a qué clientes fue. Sin DOM: se prueba en Node.

export function dayKey(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

// ¿Hay que preguntar? Devuelve { usada, pending: [ids] } o null.
// route.usada: cuándo se empezó (móvil), se imprimió o se abrió en Google Maps.
export function pendingPastRoute(route, clients, now = new Date()) {
  if (!route || !route.usada || !Array.isArray(route.stops) || !route.stops.length) return null;
  if (dayKey(route.usada) >= dayKey(now)) return null;
  const visited = new Set(route.visited || []);
  const pending = route.stops.filter((id) => clients[id] && !clients[id].borrado && !visited.has(id));
  return pending.length ? { usada: route.usada, pending } : null;
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// «ayer», «el jueves» (esta semana) o «el 3 de diciembre»
export function dayLabel(iso, now = new Date()) {
  const d = new Date(iso);
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((b - a) / 86400000);
  if (days === 1) return 'ayer';
  if (days > 1 && days < 7) return 'el ' + WEEKDAYS[d.getDay()];
  return `el ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

// Fecha que se guarda en las visitas de ese día: a mediodía, para que no
// cambie de día por la hora a la que se preparó la ruta
export function visitDateFor(iso) {
  const d = new Date(iso);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}
