// Util: RNG deterministik, noise, dan GeoBuilder untuk geometri prosedural.
import * as THREE from 'three';

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function vnoise(x, y, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const w = (v) => (period ? ((v % period) + period) % period : v);
  const a = hash2(w(xi), w(yi)), b = hash2(w(xi + 1), w(yi));
  const c = hash2(w(xi), w(yi + 1)), d = hash2(w(xi + 1), w(yi + 1));
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, oct = 4, period = 0) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f, y * f, period ? period * f : 0);
    a *= 0.5; f *= 2;
  }
  return s / (1 - a * 2);
}

export function ridged(x, y, oct = 5) {
  let s = 0, a = 0.55, f = 1;
  for (let i = 0; i < oct; i++) {
    const n = 1 - Math.abs(vnoise(x * f + i * 13.7, y * f) * 2 - 1);
    s += a * n * n;
    a *= 0.5; f *= 2.05;
  }
  return s;
}

// Kumpulkan segitiga (posisi, normal, uv, warna) lalu jadikan satu BufferGeometry.
export class GeoBuilder {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  get count() { return this.p.length / 3; }

  tri(a, b, c, ua, ub, uc, col) {
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2];
    const bx = c[0] - a[0], by = c[1] - a[1], bz = c[2] - a[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.u.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b);
  }

  // Titik berurutan berlawanan arah jarum jam dilihat dari sisi depan.
  quad(a, b, c, d, uv, col) {
    const [u0, v0, u1, v1] = uv;
    this.tri(a, b, c, [u0, v0], [u1, v0], [u1, v1], col);
    this.tri(a, c, d, [u0, v0], [u1, v1], [u0, v1], col);
  }

  // Kotak berputar pada sumbu Y. (x,y,z) = pusat alas. tile = meter per 1 uv.
  box(x, y, z, w, h, d, rot, col, tile = 4, faces = 'xXzZyY') {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (lx, ly, lz) => [x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs];
    const hw = w / 2, hd = d / 2;
    const uw = w / tile, ud = d / tile, uh = h / tile;
    if (faces.includes('Z')) this.quad(P(-hw, 0, hd), P(hw, 0, hd), P(hw, h, hd), P(-hw, h, hd), [0, 0, uw, uh], col);
    if (faces.includes('z')) this.quad(P(hw, 0, -hd), P(-hw, 0, -hd), P(-hw, h, -hd), P(hw, h, -hd), [0, 0, uw, uh], col);
    if (faces.includes('X')) this.quad(P(hw, 0, hd), P(hw, 0, -hd), P(hw, h, -hd), P(hw, h, hd), [0, 0, ud, uh], col);
    if (faces.includes('x')) this.quad(P(-hw, 0, -hd), P(-hw, 0, hd), P(-hw, h, hd), P(-hw, h, -hd), [0, 0, ud, uh], col);
    if (faces.includes('Y')) this.quad(P(-hw, h, hd), P(hw, h, hd), P(hw, h, -hd), P(-hw, h, -hd), [0, 0, uw, ud], col);
    if (faces.includes('y')) this.quad(P(-hw, 0, -hd), P(hw, 0, -hd), P(hw, 0, hd), P(-hw, 0, hd), [0, 0, uw, ud], col);
  }

  // Atap pelana: bubungan sejajar sumbu X lokal.
  gable(x, y, z, w, d, h, rot, col, wallCol, over = 0.5) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (lx, ly, lz) => [x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs];
    const hw = w / 2 + over, hd = d / 2 + over;
    const sl = Math.hypot(hd, h);
    const t = 0.12;
    for (const off of [0, t]) {
      const c = off ? col : wallCol;
      const f = P(-hw, off - 0.1, hd), g = P(hw, off - 0.1, hd), r1 = P(hw, h + off, 0), r0 = P(-hw, h + off, 0);
      const k = P(hw, off - 0.1, -hd), m = P(-hw, off - 0.1, -hd);
      if (off) {
        this.quad(f, g, r1, r0, [0, 0, hw, sl / 2], c);
        this.quad(k, m, r0, r1, [0, 0, hw, sl / 2], c);
      } else {
        this.quad(g, f, r0, r1, [0, 0, hw, sl / 2], c);
        this.quad(m, k, r1, r0, [0, 0, hw, sl / 2], c);
      }
    }
    const a = w / 2, b = d / 2, hh = h * (b / hd);
    this.tri(P(a, 0, b), P(a, 0, -b), P(a, hh, 0), [0, 0], [b, 0], [b / 2, h / 4], wallCol);
    this.tri(P(-a, 0, -b), P(-a, 0, b), P(-a, hh, 0), [0, 0], [b, 0], [b / 2, h / 4], wallCol);
  }

  cylinder(x, y, z, r0, r1, h, seg, col, cap = true) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
      const p0 = [x + Math.cos(a) * r0, y, z - Math.sin(a) * r0], p1 = [x + Math.cos(b) * r0, y, z - Math.sin(b) * r0];
      const p2 = [x + Math.cos(b) * r1, y + h, z - Math.sin(b) * r1], p3 = [x + Math.cos(a) * r1, y + h, z - Math.sin(a) * r1];
      this.quad(p0, p1, p2, p3, [i / seg * 4, 0, (i + 1) / seg * 4, h / 4], col);
      if (cap) this.tri([x, y + h, z], p3, p2, [0, 0], [1, 0], [1, 1], col);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// Batch per (material, sel dunia) supaya frustum culling tetap efektif.
export class Batcher {
  constructor(cell = 300) { this.cell = cell; this.map = new Map(); }
  get(key, x, z) {
    const k = `${key}|${Math.floor(x / this.cell)}|${Math.floor(z / this.cell)}`;
    let b = this.map.get(k);
    if (!b) { b = new GeoBuilder(); b.key = key; this.map.set(k, b); }
    return b;
  }
  build(scene, materials, opts = {}) {
    const out = [];
    for (const b of this.map.values()) {
      if (!b.count) continue;
      const m = new THREE.Mesh(b.geometry(), materials[b.key]);
      m.castShadow = opts.cast ?? true;
      m.receiveShadow = true;
      m.name = b.key;
      scene.add(m);
      out.push(m);
    }
    return out;
  }
}

export const C = (hex) => new THREE.Color(hex);
