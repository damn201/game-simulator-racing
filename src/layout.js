// Peta Jakarta: proyeksi dari gambar peta, tata guna lahan, garis pantai, sungai, jaringan jalan, dan tinggi medan.
import * as THREE from 'three';
import { RASTER } from './jakarta-raster.js';
import { ROAD_LIST, RIVER_LIST, HIGHRISE, DISTRICTS } from './jakarta.js';
import { fbm, ridged, smooth, lerp, clamp } from './util.js';

// 1 piksel peta = 2,5 m dunia (jarak dipadatkan agar enak dikendarai)
export const SCALE = 2.5;
export const mapX = (px) => (px - 880) * SCALE;
export const mapZ = (py) => (py - 1420) * SCALE;

export const WORLD = { minX: -2300, maxX: 2300, minZ: -2500, maxZ: 2700 };

// ---------------- Tata guna lahan ----------------
export const LAND = { OUTSIDE: 0, WATER: 1, URBAN: 2, INDUSTRY: 3, PARK: 4, PADDY: 5, TAMBAK: 6, HIGHRISE: 7, OLDTOWN: 8 };

const RW = RASTER.w, RH = RASTER.h, CS = RASTER.step * SCALE;
const RX = mapX(RASTER.x0), RZ = mapZ(RASTER.y0);
const raster = (() => {
  const bin = atob(RASTER.rle), out = new Uint8Array(RW * RH);
  let k = 0;
  for (let i = 0; i < bin.length; i += 2) {
    const c = bin.charCodeAt(i), n = bin.charCodeAt(i + 1) + 1;
    out.fill(c, k, k + n); k += n;
  }
  return out;
})();

const cellAt = (x, z) => raster[clamp(Math.floor((z - RZ) / CS), 0, RH - 1) * RW + clamp(Math.floor((x - RX) / CS), 0, RW - 1)];

export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return [Math.hypot(px - ax - dx * t, pz - az - dz * t), t];
}

const capsules = HIGHRISE.map(([x0, y0, x1, y1, r, d]) => [mapX(x0), mapZ(y0), mapX(x1), mapZ(y1), r * SCALE, d]);
// kepadatan gedung tinggi di titik ini (0 = tidak ada)
export function highriseAt(x, z) {
  let best = 0;
  for (const [ax, az, bx, bz, r, d] of capsules) if (d > best && segDist(x, z, ax, az, bx, bz)[0] < r) best = d;
  return best;
}
export const OLDTOWN = { x0: mapX(762), x1: mapX(838), z0: mapZ(866), z1: mapZ(918) };
export const FISHING = { x0: mapX(540), x1: mapX(648), z0: mapZ(712), z1: mapZ(795) };
export const PORT = { x0: mapX(1195), x1: mapX(1385), z0: mapZ(620), z1: mapZ(712) };
const inBox = (r, x, z) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;

export function landUse(x, z) {
  const c = cellAt(x, z);
  if (c === LAND.URBAN) {
    if (inBox(OLDTOWN, x, z)) return LAND.OLDTOWN;
    if (highriseAt(x, z)) return LAND.HIGHRISE;
  }
  return c === 7 ? LAND.HIGHRISE : c;
}

// ---------------- Jarak ke tepi air (laut & waduk): positif di darat ----------------
const seaField = (() => {
  const chamfer = (isSrc) => {
    const d = new Float32Array(RW * RH).fill(1e6);
    for (let i = 0; i < d.length; i++) if (isSrc(raster[i])) d[i] = 0;
    const relax = (x, y, dx, dy, w) => {
      const u = x + dx, v = y + dy;
      if (u >= 0 && v >= 0 && u < RW && v < RH && d[v * RW + u] + w < d[y * RW + x]) d[y * RW + x] = d[v * RW + u] + w;
    };
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { relax(x, y, -1, 0, 1); relax(x, y, 0, -1, 1); relax(x, y, -1, -1, 1.414); relax(x, y, 1, -1, 1.414); }
    for (let y = RH - 1; y >= 0; y--) for (let x = RW - 1; x >= 0; x--) { relax(x, y, 1, 0, 1); relax(x, y, 0, 1, 1); relax(x, y, 1, 1, 1.414); relax(x, y, -1, 1, 1.414); }
    return d;
  };
  const water = (c) => c === LAND.WATER;
  const toWater = chamfer(water), toLand = chamfer((c) => !water(c));
  const f = new Float32Array(RW * RH);
  for (let i = 0; i < f.length; i++) f[i] = water(raster[i]) ? -(toLand[i] - 0.5) * CS : (toWater[i] - 0.5) * CS;
  return f;
})();

export function seaDist(x, z) {
  const fx = clamp((x - RX) / CS - 0.5, 0, RW - 1.001), fz = clamp((z - RZ) / CS - 0.5, 0, RH - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * RW + i;
  return lerp(lerp(seaField[k], seaField[k + 1], u), lerp(seaField[k + RW], seaField[k + RW + 1], u), v);
}

// ---------------- Sungai & kanal ----------------
export const RIVERS = RIVER_LIST.map((flat) => {
  const v = [];
  for (let i = 0; i < flat.length; i += 2) v.push(new THREE.Vector3(mapX(flat[i]), 0, mapZ(flat[i + 1])));
  const curve = new THREE.CatmullRomCurve3(v, false, 'centripetal');
  return curve.getSpacedPoints(Math.ceil(curve.getLength() / 14)).map((p) => [p.x, p.z]);
});

const RCELL = 40;
const riverHash = new Map();
for (const r of RIVERS) for (let i = 0; i < r.length - 1; i++) {
  const [ax, az] = r[i], [bx, bz] = r[i + 1];
  for (let cx = Math.floor((Math.min(ax, bx) - 45) / RCELL); cx <= Math.floor((Math.max(ax, bx) + 45) / RCELL); cx++)
    for (let cz = Math.floor((Math.min(az, bz) - 45) / RCELL); cz <= Math.floor((Math.max(az, bz) + 45) / RCELL); cz++) {
      const k = cx * 4096 + cz;
      if (!riverHash.has(k)) riverHash.set(k, []);
      riverHash.get(k).push([ax, az, bx, bz]);
    }
}
// jarak ke garis tengah sungai terdekat (1e9 bila > 45 m)
export function riverDist(x, z) {
  const arr = riverHash.get(Math.floor(x / RCELL) * 4096 + Math.floor(z / RCELL));
  let m = 1e9;
  if (arr) for (const s of arr) { const d = segDist(x, z, s[0], s[1], s[2], s[3])[0]; if (d < m) m = d; }
  return m;
}
// arah arus (hulu -> hilir) untuk animasi air
export function riverFlow(x, z) {
  const arr = riverHash.get(Math.floor(x / RCELL) * 4096 + Math.floor(z / RCELL));
  let m = 1e9, f = [0, 0];
  if (arr) for (const s of arr) {
    const d = segDist(x, z, s[0], s[1], s[2], s[3])[0];
    if (d < m) { m = d; const l = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1; f = [(s[2] - s[0]) / l, (s[3] - s[1]) / l]; }
  }
  return [m, f[0], f[1]];
}

// ---------------- Jalan ----------------
export const ROAD_TYPES = {
  highway: { w: 16, label: 'Jalan Tol', grip: 1.0, lift: 0.1 },
  asphalt: { w: 11, label: 'Jalan Raya', grip: 0.97, lift: 0.07 },
  village: { w: 7, label: 'Jalan Lingkungan', grip: 0.9, lift: 0.05 },
  dirt: { w: 6, label: 'Jalan Tanah', grip: 0.72, lift: 0.03 },
};

// Tinggi "rancangan" yang halus; Jakarta nyaris datar, perbukitan di selatan.
export function designH(x, z) {
  let h = lerp(2.5, 6, smooth(-900, 1900, z)) + 0.35 * Math.sin(x / 330) * Math.cos(z / 290);
  h += 42 * smooth(2000, 2650, z) * (0.82 + 0.18 * Math.sin(x / 260));
  return h;
}

const roadDefs = ROAD_LIST.map(([id, type, flat, opt = {}]) => {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push([mapX(flat[i]), mapZ(flat[i + 1])]);
  return { id, type, pts, ...opt };
});

// Sambungkan ujung jalan yang meleset sedikit dari jalan lain (hasil jiplakan tangan).
for (const def of roadDefs) {
  if (def.closed || def.noTraffic) continue;
  for (const end of [0, 1]) {
    const p = def.pts[end ? def.pts.length - 1 : 0];
    let best = null, bd = 60;
    for (const o of roadDefs) {
      if (o === def) continue;
      const n = o.pts.length - (o.closed ? 0 : 1);
      for (let i = 0; i < n; i++) {
        const a = o.pts[i], b = o.pts[(i + 1) % o.pts.length];
        const [d, t] = segDist(p[0], p[1], a[0], a[1], b[0], b[1]);
        if (d < bd) { bd = d; best = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]; }
      }
    }
    if (best && bd > 2) def.pts[end ? 'push' : 'unshift'](best);
  }
}

// Bundaran HI: lingkaran jalan; Simpang susun Semanggi: empat daun semanggi.
function ring(cx, cz, r, n = 12) {
  return Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * r, cz + Math.sin((i / n) * Math.PI * 2) * r]);
}
export const HI = { x: mapX(840), z: mapZ(1217), r: 25 };
roadDefs.push({ id: 'bundaran_hi', type: 'asphalt', closed: true, pts: ring(HI.x, HI.z, HI.r) });
export const SEMANGGI = { x: mapX(778), z: mapZ(1345) };
{
  const u1 = [-0.77, 0.64], u2 = [0.707, 0.707], d = 40;
  for (const [s1, s2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const cx = SEMANGGI.x + d * (u1[0] * s1 + u2[0] * s2), cz = SEMANGGI.z + d * (u1[1] * s1 + u2[1] * s2);
    roadDefs.push({ id: `semanggi${s1}${s2}`, type: 'village', closed: true, pts: ring(cx, cz, 38, 14) });
  }
}

export const ROADS = [];
const CELL = 40;
const hash = new Map();

for (const def of roadDefs) {
  const v = def.pts.map((p) => new THREE.Vector3(p[0], 0, p[1]));
  let pts;
  if (def.straight) {
    pts = [];
    const m = def.closed ? v.length : v.length - 1;
    for (let i = 0; i < m; i++) {
      const a = v[i], b = v[(i + 1) % v.length], n = Math.ceil(a.distanceTo(b) / 4);
      for (let k = 0; k < n; k++) pts.push(a.clone().lerp(b, k / n));
    }
    pts.push((def.closed ? v[0] : v[v.length - 1]).clone());
  } else {
    const curve = new THREE.CatmullRomCurve3(v, !!def.closed, 'centripetal');
    pts = curve.getSpacedPoints(Math.ceil(curve.getLength() / 4));
  }
  const t = ROAD_TYPES[def.type], w = def.w ?? t.w;
  for (const p of pts) p.y = designH(p.x, p.z) + t.lift;
  const road = { ...def, pts, w };
  ROADS.push(road);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], m = 40;
    for (let cx = Math.floor((Math.min(a.x, b.x) - m) / CELL); cx <= Math.floor((Math.max(a.x, b.x) + m) / CELL); cx++)
      for (let cz = Math.floor((Math.min(a.z, b.z) - m) / CELL); cz <= Math.floor((Math.max(a.z, b.z) + m) / CELL); cz++) {
        const k = cx * 4096 + cz;
        let arr = hash.get(k);
        if (!arr) hash.set(k, (arr = []));
        arr.push({ road, a, b, i });
      }
  }
}

export const roadById = (id) => ROADS.find((r) => r.id === id);

// Jalan terdekat: {road, dist (ke tepi, negatif = di atas jalan), y, i, dx, dz (arah jalan)}
export function nearestRoad(x, z) {
  const arr = hash.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
  if (!arr) return null;
  let best = null, bs = null, bt = 0;
  let be = 1e9;
  for (const s of arr) {
    const [d, t] = segDist(x, z, s.a.x, s.a.z, s.b.x, s.b.z);
    const e = d - s.road.w / 2;
    // jalan yang lebih lebar menang bila bertumpuk
    if (!bs || e < be - 0.01 || (e < 0 && be < 0 && s.road.w > bs.road.w)) { bs = s; be = e; bt = t; }
  }
  if (bs) {
    const l = Math.hypot(bs.b.x - bs.a.x, bs.b.z - bs.a.z) || 1;
    best = { road: bs.road, dist: be, y: lerp(bs.a.y, bs.b.y, bt), i: bs.i, dx: (bs.b.x - bs.a.x) / l, dz: (bs.b.z - bs.a.z) / l };
  }
  return best;
}

// ---------------- Medan ----------------
export const GRID_STEP = 5;
export const isBridge = (x, z) => riverDist(x, z) < 18 || seaDist(x, z) < 1;
export const paddyLevel = (x, z) => Math.round((designH(x, z) - 0.4) * 4) / 4;

export function naturalH(x, z) {
  let h = designH(x, z);
  const hill = smooth(1960, 2300, z);
  if (hill > 0) h += hill * (ridged(x / 230, z / 230) * 62 - 22 + (fbm(x / 34, z / 34) - 0.5) * 6);
  const c = cellAt(x, z);
  // gundukan halus di pinggiran dan taman
  if (c === LAND.OUTSIDE || c === LAND.PARK) h += (fbm(x / 90, z / 90) - 0.5) * (c === LAND.PARK ? 1.2 : 3) * (1 - hill);
  return h;
}

export function terrainH(x, z) {
  let h = naturalH(x, z);
  const c = cellAt(x, z);
  if (c === LAND.PADDY) h = paddyLevel(x, z) - 0.25;
  else if (c === LAND.TAMBAK) h = -1.1;
  const r = nearestRoad(x, z);
  if (r) {
    const target = r.y - 0.24;
    const m = GRID_STEP * 0.75;
    if (r.dist < m) h = target;
    else {
      const wall = c === LAND.PADDY || c === LAND.TAMBAK ? 3 : clamp(6 + Math.abs(h - target) * 0.8, 6, 30);
      h = lerp(target, h, smooth(m, m + wall, r.dist));
    }
  }
  const rd = riverDist(x, z);
  if (rd < 19) h = Math.min(h, lerp(-2.4, h, smooth(9, 19, rd)));
  const d = seaDist(x, z);
  if (d < 9) h = Math.min(h, d >= 0 ? lerp(-0.6, h, smooth(0, 9, d)) : Math.max(-9, -0.8 + d * 0.12));
  return h;
}

// Zona untuk HUD: nama kecamatan/kawasan terdekat.
const districts = DISTRICTS.map(([n, px, py]) => [n, mapX(px), mapZ(py)]);
export const DISTRICT_LABELS = districts;
export function zoneName(x, z) {
  if (seaDist(x, z) < -30) return 'Laut Jawa';
  if (z > mapZ(2215)) return 'Perbukitan Bogor';
  let best = null, bd = 420;
  for (const [n, dx, dz] of districts) { const d = Math.hypot(x - dx, z - dz); if (d < bd) { bd = d; best = n; } }
  if (cellAt(x, z) === LAND.OUTSIDE) return x < 0 ? 'Tangerang, Banten' : 'Bekasi, Jawa Barat';
  return best ?? 'Jakarta';
}
