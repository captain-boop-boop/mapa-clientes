// El texto de ayuda de un buscador, el más largo que quepa entero: en un móvil
// estrecho «Buscar cliente o pueblo» se cortaba («Buscar cliente o p»).
// Se vuelve a mirar cuando cambia el ancho del campo o termina de cargar la letra.
let canvas = null;

function textWidth(text, font) {
  canvas = canvas || document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  return ctx.measureText(text).width;
}

export function fitPlaceholder(input, options) {
  input.placeholder = options[0];
  let alive = true;
  function fit() {
    if (!alive || !input.isConnected || !input.clientWidth) return;
    const cs = getComputedStyle(input);
    const room = input.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0) - 2;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    input.placeholder = options.find((t) => textWidth(t, font) <= room) || options[options.length - 1];
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
  if (ro) ro.observe(input);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit).catch(() => {});
  return () => { alive = false; if (ro) ro.disconnect(); };
}
