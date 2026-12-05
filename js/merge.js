// Une una copia de seguridad con los datos actuales sin perder nada.
// Regla: para los datos de cada cliente gana la versión modificada más
// recientemente; las notas y visitas se suman (y un borrado se respeta).

function unionById(a = [], b = []) {
  const m = new Map();
  for (const x of a) m.set(x.id, { ...x });
  for (const x of b) {
    const prev = m.get(x.id);
    if (!prev) m.set(x.id, { ...x });
    else if (x.borrada && !prev.borrada) m.set(x.id, { ...prev, borrada: x.borrada });
  }
  return [...m.values()].sort((p, q) => (p.fecha < q.fecha ? -1 : 1));
}

function sameList(a = [], b = []) {
  if (a.length !== b.length) return false;
  const key = (x) => x.id + (x.borrada ? '!' : '');
  const s = new Set(a.map(key));
  return b.every((x) => s.has(key(x)));
}

export function mergeClients(local, incoming) {
  const out = { ...local };
  const stats = { nuevos: 0, actualizados: 0, notas: 0, visitas: 0 };
  for (const inc of Object.values(incoming || {})) {
    if (!inc || !inc.id) continue;
    const loc = out[inc.id];
    if (!loc) {
      out[inc.id] = { ...inc };
      stats.nuevos++;
      continue;
    }
    const incNewer = (inc.modificado || '') > (loc.modificado || '');
    const base = incNewer ? inc : loc;
    const notas = unionById(loc.notas, inc.notas);
    const visitas = unionById(loc.visitas, inc.visitas);
    const merged = { ...base, notas, visitas };
    const notasNuevas = notas.length - (loc.notas || []).length;
    const visitasNuevas = visitas.length - (loc.visitas || []).length;
    stats.notas += Math.max(0, notasNuevas);
    stats.visitas += Math.max(0, visitasNuevas);
    if (incNewer || !sameList(loc.notas, notas) || !sameList(loc.visitas, visitas)) {
      stats.actualizados++;
      if (!incNewer) merged.modificado = loc.modificado;
    }
    out[inc.id] = merged;
  }
  return { clients: out, stats };
}

export function validateBackup(data) {
  if (!data || typeof data !== 'object') return 'El archivo no es una copia de Mis Clientes.';
  if (data.app !== 'mis-clientes') return 'El archivo no es una copia de Mis Clientes.';
  if (!data.clients || typeof data.clients !== 'object') return 'La copia no tiene clientes.';
  return null;
}
