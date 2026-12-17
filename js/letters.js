// Letra de cada cliente para las cabeceras de la lista y el abecedario.
// Sin tildes (Á cuenta como A), la Ñ aparte tras la N, y lo que empieza por
// número o símbolo va en «Otros», que sale el primero.

export const LETRAS = ['Otros', ...'ABCDEFGHIJKLMN', 'Ñ', ...'OPQRSTUVWXYZ'];

export function letterOf(nombre) {
  const first = String(nombre ?? '').trim().charAt(0).toUpperCase();
  if (first === 'Ñ') return 'Ñ';
  const base = first.normalize('NFD').charAt(0);
  return base >= 'A' && base <= 'Z' ? base : 'Otros';
}

const byName = (a, b) => String(a.nombre ?? '').localeCompare(String(b.nombre ?? ''), 'es', { sensitivity: 'base' });

// [{ letra, clientes }] en el orden de LETRAS, solo las letras que tienen clientes
export function groupByLetter(clients) {
  const groups = new Map();
  for (const c of clients) {
    const l = letterOf(c.nombre);
    if (!groups.has(l)) groups.set(l, []);
    groups.get(l).push(c);
  }
  return LETRAS.filter((l) => groups.has(l)).map((letra) => ({ letra, clientes: groups.get(letra).sort(byName) }));
}
