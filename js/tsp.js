// Orden de visitas más corto.
// cost[i][j]: coste de ir de i a j. El punto 0 es la salida.
// visits: índices de los clientes a visitar. end: índice del punto final
// (puede ser 0 para volver a la salida) o null para terminar en el último cliente.

export function pathCost(cost, order, end) {
  let total = 0;
  let prev = 0;
  for (const i of order) { total += cost[prev][i]; prev = i; }
  if (end !== null && end !== undefined) total += cost[prev][end];
  return total;
}

function heldKarp(cost, visits, end) {
  const k = visits.length;
  const FULL = 1 << k;
  const dp = new Float64Array(FULL * k).fill(Infinity);
  const parent = new Int16Array(FULL * k).fill(-1);
  for (let j = 0; j < k; j++) dp[(1 << j) * k + j] = cost[0][visits[j]];
  for (let mask = 1; mask < FULL; mask++) {
    for (let j = 0; j < k; j++) {
      if (!(mask & (1 << j))) continue;
      const cur = dp[mask * k + j];
      if (cur === Infinity) continue;
      for (let n = 0; n < k; n++) {
        if (mask & (1 << n)) continue;
        const nm = mask | (1 << n);
        const v = cur + cost[visits[j]][visits[n]];
        if (v < dp[nm * k + n]) { dp[nm * k + n] = v; parent[nm * k + n] = j; }
      }
    }
  }
  let best = Infinity;
  let last = 0;
  for (let j = 0; j < k; j++) {
    const extra = end !== null && end !== undefined ? cost[visits[j]][end] : 0;
    const v = dp[(FULL - 1) * k + j] + extra;
    if (v < best) { best = v; last = j; }
  }
  const order = [];
  let mask = FULL - 1;
  let j = last;
  while (j !== -1) {
    order.push(visits[j]);
    const p = parent[mask * k + j];
    mask &= ~(1 << j);
    j = p;
  }
  return order.reverse();
}

function nearestNeighbour(cost, visits) {
  const left = new Set(visits);
  const order = [];
  let cur = 0;
  while (left.size) {
    let best = null;
    let bv = Infinity;
    for (const v of left) {
      if (cost[cur][v] < bv) { bv = cost[cur][v]; best = v; }
    }
    order.push(best);
    left.delete(best);
    cur = best;
  }
  return order;
}

function twoOpt(cost, order, end) {
  let best = order.slice();
  let bestCost = pathCost(cost, best, end);
  let improved = true;
  let passes = 0;
  while (improved && passes < 60) {
    improved = false;
    passes++;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const cand = best.slice(0, i).concat(best.slice(i, j + 1).reverse(), best.slice(j + 1));
        const c = pathCost(cost, cand, end);
        if (c + 1e-9 < bestCost) { best = cand; bestCost = c; improved = true; }
      }
    }
    // Mover un punto a otra posición (or-opt de 1)
    for (let i = 0; i < best.length; i++) {
      for (let j = 0; j < best.length; j++) {
        if (i === j) continue;
        const cand = best.slice();
        const [x] = cand.splice(i, 1);
        cand.splice(j, 0, x);
        const c = pathCost(cost, cand, end);
        if (c + 1e-9 < bestCost) { best = cand; bestCost = c; improved = true; }
      }
    }
  }
  return best;
}

export function solveOrder(cost, visits, end = null) {
  if (visits.length <= 1) return visits.slice();
  if (visits.length <= 12) return heldKarp(cost, visits, end);
  return twoOpt(cost, nearestNeighbour(cost, visits), end);
}
