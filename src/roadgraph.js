// Graf jalan: simpul = titik jalan, sambungan antarjalan di persimpangan. Dipakai lalu lintas dan polisi (A*).
import { ROADS } from './layout.js';

export class RoadGraph {
  constructor() {
    this.nodes = [];
    this.roads = ROADS.map((road, ri) => {
      const pts = road.closed ? road.pts.slice(0, -1) : road.pts;
      const ids = pts.map((p, k) => {
        this.nodes.push({ x: p.x, y: p.y, z: p.z, road: ri, k, adj: [], links: [] });
        return this.nodes.length - 1;
      });
      return { def: road, ids, n: ids.length, closed: !!road.closed };
    });
    for (const r of this.roads) {
      for (let k = 0; k < r.n - 1; k++) this.edge(r.ids[k], r.ids[k + 1]);
      if (r.closed) this.edge(r.ids[r.n - 1], r.ids[0]);
    }
    // persimpangan: pasangan titik terdekat antara dua jalan
    const CELL = 16, hash = new Map();
    const key = (x, z) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
    this.nodes.forEach((n, i) => {
      const k = key(n.x, n.z);
      if (!hash.has(k)) hash.set(k, []);
      hash.get(k).push(i);
    });
    const best = new Map(); // (simpul, jalan lain) -> calon terdekat
    this.nodes.forEach((n, i) => {
      const r = this.roads[n.road];
      const isEnd = !r.closed && (n.k === 0 || n.k === r.n - 1);
      const max = isEnd ? 14 : 4.2;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const j of hash.get(key(n.x + dx * CELL, n.z + dz * CELL)) ?? []) {
          const m = this.nodes[j];
          if (m.road === n.road) continue;
          const d = Math.hypot(m.x - n.x, m.z - n.z);
          if (d > max || Math.abs(m.y - n.y) > 3) continue;
          const pair = n.road < m.road ? [n.road, m.road, i, j] : [m.road, n.road, j, i];
          const id = `${pair[0]}-${pair[1]}-${Math.round(n.x / 24)}-${Math.round(n.z / 24)}`;
          if (!best.has(id) || d < best.get(id).d) best.set(id, { d, a: pair[2], b: pair[3] });
        }
      }
    });
    for (const { a, b } of best.values()) {
      this.edge(a, b);
      this.nodes[a].links.push(b); this.nodes[b].links.push(a);
    }
    this.hash = hash; this.key = key; this.CELL = CELL;
  }

  edge(a, b) {
    const A = this.nodes[a], B = this.nodes[b];
    const d = Math.hypot(A.x - B.x, A.z - B.z);
    A.adj.push([b, d]); B.adj.push([a, d]);
  }

  nearest(x, z, maxRing = 12) {
    let best = -1, bd = 1e12;
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let dx = -ring; dx <= ring; dx++) for (let dz = -ring; dz <= ring; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        for (const i of this.hash.get(this.key(x + dx * this.CELL, z + dz * this.CELL)) ?? []) {
          const n = this.nodes[i], d = (n.x - x) ** 2 + (n.z - z) ** 2;
          if (d < bd) { bd = d; best = i; }
        }
      }
      if (best >= 0 && Math.sqrt(bd) <= ring * this.CELL) break;
    }
    return best;
  }

  // A* dengan binary heap; kembalikan daftar simpul dari start ke goal.
  path(start, goal) {
    if (start < 0 || goal < 0) return [];
    const N = this.nodes, g = new Map([[start, 0]]), from = new Map(), done = new Set();
    const G = N[goal], h = (i) => Math.hypot(N[i].x - G.x, N[i].z - G.z);
    const heap = [[h(start), start]];
    const push = (e) => {
      heap.push(e);
      for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let c = 2 * i + 1; if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[i][0] <= heap[c][0]) break;
          [heap[i], heap[c]] = [heap[c], heap[i]]; i = c;
        }
      }
      return top;
    };
    while (heap.length) {
      const [, u] = pop();
      if (u === goal) {
        const out = [u];
        let c = u;
        while (from.has(c)) out.push((c = from.get(c)));
        return out.reverse();
      }
      if (done.has(u)) continue;
      done.add(u);
      for (const [v, d] of N[u].adj) {
        const nd = g.get(u) + d;
        if (nd < (g.get(v) ?? 1e12)) { g.set(v, nd); from.set(v, u); push([nd + h(v), v]); }
      }
    }
    return [];
  }
}
