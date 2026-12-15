// Road graph + A* so a start and destination picked on the map become a drivable route.
const C = 18, key = (x, z) => (Math.floor(x / C) + 500) * 2048 + Math.floor(z / C) + 1000;

export function makeNav(world) {
  const nodes = [], grid = new Map();
  world.roads.forEach((r, ri) => {
    const s = nodes.length;
    r.pts.forEach((p, i) => {
      const n = { x: p.x, z: p.z, r: ri, adj: [] }; nodes.push(n);
      if (i) { const a = nodes[s + i - 1]; a.adj.push(n); n.adj.push(a); }
      const k = key(n.x, n.z); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(n);
    });
  });
  for (const n of nodes) { // junctions: link nodes of different roads that nearly touch
    const cx = Math.floor(n.x / C), cz = Math.floor(n.z / C);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const m of grid.get((cx + i + 500) * 2048 + cz + j + 1000) || [])
      if (m.r !== n.r && Math.hypot(m.x - n.x, m.z - n.z) < C && !n.adj.includes(m)) n.adj.push(m);
  }
  const nearest = (x, z) => {
    let best = null, bd = 1e9;
    for (let rad = 1; rad <= 4 && !best; rad++) {
      const cx = Math.floor(x / C), cz = Math.floor(z / C);
      for (let i = -rad; i <= rad; i++) for (let j = -rad; j <= rad; j++) for (const m of grid.get((cx + i + 500) * 2048 + cz + j + 1000) || []) { const d = Math.hypot(m.x - x, m.z - z); if (d < bd) { bd = d; best = m; } }
    }
    return best;
  };
  // returns [{x,z}] or null
  return function route(ax, az, bx, bz) {
    const s = nearest(ax, az), t = nearest(bx, bz); if (!s || !t) return null;
    const g = new Map([[s, 0]]), from = new Map(), heap = [[Math.hypot(s.x - t.x, s.z - t.z), s]], done = new Set();
    const push = (e) => { heap.push(e); let i = heap.length - 1; while (i && heap[(i - 1) >> 1][0] > heap[i][0]) { [heap[i], heap[(i - 1) >> 1]] = [heap[(i - 1) >> 1], heap[i]]; i = (i - 1) >> 1; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let m = i; const l = 2 * i + 1, r = l + 1; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top[1]; };
    while (heap.length) {
      const n = pop(); if (done.has(n)) continue; done.add(n);
      if (n === t) { const out = []; for (let c = t; c; c = from.get(c)) out.push({ x: c.x, z: c.z }); return out.reverse(); }
      for (const m of n.adj) {
        const w = g.get(n) + Math.hypot(m.x - n.x, m.z - n.z) * (world.roads[m.r].type === 'local' ? 1.25 : 1); // prefer main roads
        if (w < (g.get(m) ?? 1e12)) { g.set(m, w); from.set(m, n); push([w + Math.hypot(m.x - t.x, m.z - t.z), m]); }
      }
    }
    return null;
  };
}
