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

// Lo que flota encima de las listas y puede tapar una cara: la barra de abajo, el botón de añadir
// y las cabeceras que se quedan fijas al bajar (título de la pantalla, buscador y filtros).
// Se mira por posición (durante la transición el navegador no dice qué hay encima de cada punto).
const COVERS = '#tabs, .fab-col, .fab-add, .view-header, .list-tools';
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// La cara de ese cliente que se ve entera en pantalla, sin nada encima
function visibleFace(id) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let covers = null;
  for (const el of document.querySelectorAll('.av[data-cid]')) {
    if (el.dataset.cid !== id) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || r.top < 0 || r.left < 0 || r.bottom > vh || r.right > vw) continue;
    if (!covers) covers = [...document.querySelectorAll(COVERS)].filter((c) => !c.contains(el)).map((c) => c.getBoundingClientRect()).filter((c) => c.width && c.height);
    if (covers.some((c) => overlaps(r, c))) continue;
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
