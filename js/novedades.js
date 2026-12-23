// «Novedades»: después de una actualización con cambios que su padre va a notar, una tarjeta
// corta la primera vez que abre la app en el móvil, en palabras llanas. Cada una sale una sola vez
// por aparato. Se escriben aquí a mano, la más nueva arriba; si no hay nada que contar, no sale nada.
// En un móvil recién estrenado (sin clientes) no se enseñan las de antes. Dejar aquí solo las
// de las últimas semanas: quien no las haya visto, las ve todas juntas.

export const NOVEDADES = [
  {
    id: '2026-12-23-3',
    puntos: ['La app se abre enseguida aunque haya poca cobertura.', 'En la ficha se lee entero el nombre del cliente, aunque sea largo.'],
  },
  {
    id: '2026-12-23-2',
    puntos: ['En la ficha de un cliente, «Llévame» está ahora arriba, a todo lo ancho, y dice cuánto se tarda en coche.'],
  },
  {
    id: '2026-12-23',
    puntos: [
      'Los tres puntos de Ajustes están ahora fuera del buscador, a su derecha.',
      'La tarjeta de un cliente en el mapa se cierra deslizándola hacia abajo.',
      'El saludo de la entrada se quita tocándolo o deslizándolo.',
      'Si el móvil no deja ver dónde estás, al tocar «Dónde estoy» te explica cómo activarlo.',
    ],
  },
];

const KEY = 'mis-clientes-novedades';

// Lo que toca enseñar: las novedades más nuevas que la última vista (o nada)
export function pendingNews(lastSeen, hasClients, list = NOVEDADES) {
  if (!list.length) return [];
  if (!lastSeen) return hasClients ? list : [];
  return list.filter((n) => n.id > lastSeen);
}

export function readSeen() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
export function markSeen(list = NOVEDADES) { try { if (list.length) localStorage.setItem(KEY, list[0].id); } catch (e) { /* nada */ } }
