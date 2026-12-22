// La cara que viaja: al abrir la ficha de un cliente desde la lista, la tarjeta del mapa o la
// ruta, su cara vuela desde donde estaba hasta su sitio en la ficha (y al volver, al revés).
// Usa las transiciones de vista del navegador: basta con dar el mismo nombre a la cara de antes
// y a la de después. Solo si la cara del mismo cliente se ve entera en las dos pantallas; si no,
// queda la transición de siempre.

const FICHA = /^cliente\/([^/]+)$/;
const NAME = 'cara';

// El cliente cuya cara puede viajar: el de la ficha a la que se va o, si no, el de la que se deja
export function faceClientId(fromPath, toPath) {
  const m = FICHA.exec(toPath || '') || FICHA.exec(fromPath || '');
  return m ? m[1] : null;
}

// La cara de ese cliente que se ve entera en pantalla, sin nada encima (barra de abajo, botón de añadir…)
function visibleFace(id) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  for (const el of document.querySelectorAll('.av[data-cid]')) {
    if (el.dataset.cid !== id) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || r.top < 0 || r.left < 0 || r.bottom > vh || r.right > vw) continue;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit && !el.contains(hit) && !hit.contains(el)) continue;
    return el;
  }
  return null;
}

// Le pone el nombre a la cara visible de ese cliente; devuelve el elemento (o null si no se ve)
export function markFace(id) {
  // Nunca dos con el mismo nombre (si se pulsa rápido, la anterior puede seguir marcada)
  for (const other of document.querySelectorAll('.av[data-cid]')) if (other.style.viewTransitionName === NAME) unmarkFace(other);
  const el = id ? visibleFace(id) : null;
  if (el) el.style.viewTransitionName = NAME;
  return el;
}

export function unmarkFace(el) {
  if (el) el.style.viewTransitionName = '';
}
