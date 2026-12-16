// Notas del móvil pegadas al final de su columna de notas (texto seguido, sin fechas)
// y el camino de vuelta: separar lo que sigue siendo nota de lo que ya es texto suyo.

const TERMINAL = /[.!?…]$/;

function ordered(notes) {
  return (notes || [])
    .filter((n) => !n.borrada && String(n.texto ?? '').trim())
    .map((n) => ({ id: n.id, fecha: n.fecha, texto: String(n.texto).trim() }))
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
}

const sepAfter = (prev) => (TERMINAL.test(prev) ? ' ' : '. ');

export function joinNotes(base, notes) {
  let out = String(base ?? '').trimEnd();
  for (const n of ordered(notes)) out = out ? out + sepAfter(out) + n.texto : n.texto;
  return out;
}

export function splitNotes(text, notes, prevBase = null) {
  let rest = String(text ?? '').trimEnd();
  const list = ordered(notes);
  let i = list.length - 1;
  for (; i >= 0; i--) {
    const t = list[i].texto;
    if (!rest.endsWith(t)) break;
    const before = rest.slice(0, rest.length - t.length);
    if (i > 0) {
      // entre notas el separador es exacto: lo decide la nota anterior
      const sep = sepAfter(list[i - 1].texto);
      if (!before.endsWith(sep)) break;
      rest = before.slice(0, before.length - sep.length);
    } else if (before === '' || !before.trim()) {
      rest = '';
    } else if (before.endsWith('. ')) {
      rest = before.slice(0, -2); // «Base. nota» pudo ser «Base» + «. » o «Base.» + « »: se queda «Base»
    } else if (before.endsWith(' ') && TERMINAL.test(before.trimEnd())) {
      rest = before.trimEnd();
    } else break;
  }
  let base = rest.trimEnd();
  // «Foo» y «Foo.» se unen igual: si coincide con la base anterior salvo un punto final, se devuelve la suya tal cual
  if (prevBase != null) {
    const noDot = (x) => String(x).trimEnd().replace(/\.$/, '');
    if (noDot(base) === noDot(prevBase)) base = String(prevBase);
  }
  return { base, borrar: list.slice(0, i + 1).map((n) => n.id) };
}
