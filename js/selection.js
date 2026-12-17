// Filas elegidas con las casillas de la tabla y los clientes que el mapa enseña desde la tabla
// («Ver en el mapa»). Viven en memoria: al volver del mapa a la tabla la selección sigue igual.
// Sin DOM: se prueba en Node.

const chosen = new Set();
let onMap = null; // ids que enseña el mapa, o null si el mapa enseña todos

export const selection = {
  has: (id) => chosen.has(id),
  size: () => chosen.size,
  ids: () => [...chosen],
  set(id, on) {
    if (on) chosen.add(id);
    else chosen.delete(id);
  },
  setMany(ids, on) {
    for (const id of ids) this.set(id, on);
  },
  clear() { chosen.clear(); },
  // Quita los que ya no existen o han ido a la papelera
  keepOnly(valid) {
    for (const id of [...chosen]) if (!valid(id)) chosen.delete(id);
  },
};

// Casilla de los títulos para las filas que se ven: 'all' | 'some' | 'none'
export function headState(visibleIds) {
  const n = visibleIds.filter((id) => chosen.has(id)).length;
  if (!n) return 'none';
  return n === visibleIds.length ? 'all' : 'some';
}

export function showOnMap(ids) { onMap = ids && ids.length ? [...ids] : null; }
export function mapIds() { return onMap; }
export function leaveMap() { onMap = null; }
