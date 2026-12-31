// Erosi heightmap: tetesan air (hidrolik) lalu longsoran (termal). Jalan, sungai, dan zona dikunci.
import { WORLD, nearestRoad, riverDist, coastZ, westX, ZONES } from './layout.js';
import { mulberry32, smooth, clamp } from './util.js';

function erosionMask(grid) {
  const { nx, nz, step } = grid, mask = new Float32Array(nx * nz);
  const zones = [ZONES.city, ZONES.village, ZONES.paddy];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = WORLD.minX + i * step, z = WORLD.minZ + j * step;
    let m = smooth(70, 130, Math.min(coastZ(x) - z, x - westX(z)));
    if (!m) continue;
    for (const r of zones) m *= smooth(10, 60, Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1)));
    m *= smooth(30, 55, riverDist(x, z));
    const r = nearestRoad(x, z);
    if (r) m *= smooth(9, 24, r.dist);
    mask[j * nx + i] = m;
  }
  return mask;
}

export function erode(grid, { drops = 90000, seed = 4242 } = {}) {
  const { nx, nz, step, h } = grid;
  const before = h.slice(), mask = erosionMask(grid), rnd = mulberry32(seed);
  const spawn = [];
  for (let k = 0; k < mask.length; k++) if (mask[k] > 0.3) spawn.push(k);

  // ---------- Erosi hidrolik ----------
  for (let d = 0; d < drops; d++) {
    const s = spawn[Math.floor(rnd() * spawn.length)];
    let x = (s % nx) + rnd() * 0.9, y = Math.floor(s / nx) + rnd() * 0.9;
    let dx = 0, dy = 0, speed = 1, water = 1, sed = 0;
    for (let life = 0; life < 32; life++) {
      const i = Math.floor(x), j = Math.floor(y);
      if (i < 1 || j < 1 || i >= nx - 2 || j >= nz - 2) break;
      const u = x - i, v = y - j, k = j * nx + i;
      const a = h[k], b = h[k + 1], c = h[k + nx], e = h[k + nx + 1];
      const gx = (b - a) * (1 - v) + (e - c) * v, gy = (c - a) * (1 - u) + (e - b) * u;
      dx = dx * 0.1 - gx * 0.9; dy = dy * 0.1 - gy * 0.9;
      const l = Math.hypot(dx, dy);
      if (l < 1e-6) break;
      dx /= l; dy /= l; x += dx; y += dy;
      const i2 = Math.floor(x), j2 = Math.floor(y);
      if (i2 < 0 || j2 < 0 || i2 >= nx - 1 || j2 >= nz - 1) break;
      const u2 = x - i2, v2 = y - j2, k2 = j2 * nx + i2;
      const nh = h[k2] * (1 - u2) * (1 - v2) + h[k2 + 1] * u2 * (1 - v2) + h[k2 + nx] * (1 - u2) * v2 + h[k2 + nx + 1] * u2 * v2;
      const dh = nh - (a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + e * u * v);
      const cap = Math.min(Math.max(-dh, 0.05) * speed * water * 1.6, 5);
      const corners = [[k, (1 - u) * (1 - v)], [k + 1, u * (1 - v)], [k + nx, (1 - u) * v], [k + nx + 1, u * v]];
      if (sed > cap || dh > 0) {
        const dep = dh > 0 ? Math.min(dh, sed) : (sed - cap) * 0.3;
        sed -= dep;
        for (const [q, w] of corners) h[q] += dep * w * mask[q];
      } else {
        const er = Math.min((cap - sed) * 0.35, -dh);
        sed += er;
        // kikis dengan kuas 4x4 agar alur tidak bergerigi
        let tot = 0;
        const cells = [];
        for (let oy = -1; oy <= 2; oy++) for (let ox = -1; ox <= 2; ox++) {
          const w = Math.max(0, 1.9 - Math.hypot(ox - u, oy - v));
          if (w) { cells.push([k + oy * nx + ox, w]); tot += w; }
        }
        for (const [q, w] of cells) h[q] -= er * (w / tot) * mask[q];
      }
      speed = Math.sqrt(Math.max(0, speed * speed - dh * 1.2));
      speed = Math.min(speed, 4);
      water *= 0.97;
    }
  }

  // ---------- Erosi termal: material longsor bila lereng melebihi sudut henti ----------
  const talus = step * 1.15;
  for (let it = 0; it < 4; it++) {
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      if (mask[k] < 0.05) continue;
      let low = k, md = 0;
      for (const q of [k - 1, k + 1, k - nx, k + nx]) if (h[k] - h[q] > md) { md = h[k] - h[q]; low = q; }
      if (md > talus) { const m = (md - talus) * 0.3 * mask[k]; h[k] -= m; h[low] += m; }
    }
  }

  const delta = new Float32Array(h.length);
  for (let k = 0; k < h.length; k++) { delta[k] = clamp(h[k] - before[k], -9, 6); h[k] = before[k] + delta[k]; }
  grid.ero = delta;
  return grid;
}
