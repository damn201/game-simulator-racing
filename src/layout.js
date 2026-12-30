// Peta orisinal "Teluk Nusa": garis pantai, sungai, zona, jaringan jalan, dan tinggi medan.
import * as THREE from 'three';
import { fbm, ridged, smooth, lerp, clamp } from './util.js';

export const WORLD = { minX: -1200, maxX: 1200, minZ: -900, maxZ: 900 };

export const coastZ = (x) => 610 + 55 * Math.sin(x / 260) + 25 * Math.sin(x / 97);
export const westX = (z) => -1100 + 35 * Math.sin(z / 130);

export const RIVER = [[-60, -395], [-118, -268], [-88, -128], [-178, -6], [-232, 122], [-198, 252], [-258, 378], [-298, 522], [-305, 720]];
export const LAKE = { x: -55, z: -405, r: 55 };

export const ZONES = {
  city: { x0: 125, x1: 845, z0: -62, z1: 402, y: 6 },
  village: { x0: -850, x1: -405, z0: -215, z1: 40, y: 8 },
  paddy: { x0: -890, x1: -350, z0: 75, z1: 368 },
  fishing: { x0: -740, x1: -420 },
};

export const CITY_X = [160, 270, 380, 490, 600, 710, 810];
export const CITY_Z = [-30, 70, 170, 270, 370];

function rectMask(r, x, z, fade) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
  return 1 - smooth(0, fade, Math.hypot(dx, dz));
}

export const paddyLevel = (z) => 7.4 - Math.floor(clamp((z - ZONES.paddy.z0) / 58, 0, 4)) * 0.75;

// Tinggi "rancangan" yang halus; dipakai jalan sehingga persimpangan selalu rata.
export function designH(x, z) {
  let h = 6 + 1.6 * Math.sin(x / 310) * Math.cos(z / 270);
  h = lerp(h, 6, rectMask(ZONES.city, x, z, 120));
  h = lerp(h, 8, rectMask(ZONES.village, x, z, 90));
  h = lerp(h, 7.5 - clamp((z - ZONES.paddy.z0) / 58 - 0.5, 0, 4) * 0.75, rectMask(ZONES.paddy, x, z, 70));
  const d = Math.min(coastZ(x) - z, x - westX(z));
  h = lerp(3.2, h, smooth(60, 230, d));
  h += 78 * smooth(-225, -800, z) * (0.85 + 0.15 * Math.sin(x / 300));
  h += 16 * smooth(820, 1150, x) * smooth(80, -320, z);
  return h;
}

export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return [Math.hypot(px - ax - dx * t, pz - az - dz * t), t];
}

export function riverDist(x, z) {
  let m = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [d] = segDist(x, z, RIVER[i][0], RIVER[i][1], RIVER[i + 1][0], RIVER[i + 1][1]);
    if (d < m) m = d;
  }
  return Math.min(m, Math.hypot(x - LAKE.x, z - LAKE.z) - LAKE.r + 17);
}

// ---------------- Jalan ----------------
export const ROAD_TYPES = {
  highway: { w: 16, label: 'Jalan Tol', grip: 1.0, lift: 0.1 },
  asphalt: { w: 10, label: 'Jalan Aspal', grip: 0.97, lift: 0.07 },
  village: { w: 6.5, label: 'Jalan Desa', grip: 0.9, lift: 0.05 },
  dirt: { w: 6, label: 'Jalan Tanah', grip: 0.72, lift: 0.03 },
};

const roadDefs = [
  { id: 'tol', type: 'highway', closed: true, pts: [[-860, -262], [-500, -292], [-150, -232], [200, -200], [600, -192], [900, -125], [968, 100], [942, 330], [800, 448], [450, 466], [100, 448], [-200, 430], [-500, 422], [-900, 405], [-978, 250], [-992, 0], [-952, -182]] },
  { id: 'gunung', type: 'asphalt', pts: [[200, -200], [178, -300], [315, -355], [385, -432], [230, -474], [118, -545], [258, -610], [425, -650], [385, -740], [185, -768], [0, -700], [-180, -722], [-305, -640], [-420, -522], [-362, -420], [-425, -345], [-500, -292]] },
  { id: 'hutan', type: 'dirt', pts: [[900, -125], [1035, -262], [935, -420], [760, -478], [628, -600], [425, -650]] },
  { id: 'kebun', type: 'dirt', pts: [[1035, -262], [1070, -520], [880, -700], [620, -780], [385, -740]] },
  { id: 'sawah1', type: 'dirt', straight: true, pts: [[-978, 221], [-350, 221], [-232, 221]] },
  { id: 'sawah2', type: 'dirt', straight: true, pts: [[-622, 40], [-622, 414]] },
  { id: 'desa', type: 'village', pts: [[-952, -182], [-782, -122], [-622, -92], [-468, -80], [-415, -6], [-345, 62], [-250, 82], [-110, 72], [40, 68], [160, 70]] },
  { id: 'desa2', type: 'village', pts: [[-622, -92], [-640, -30], [-622, 40]] },
  { id: 'desa3', type: 'village', pts: [[-782, -122], [-770, -20], [-700, 8], [-640, -30]] },
  { id: 'pantai', type: 'asphalt', pts: [[-978, 250], [-915, 468], [-710, 530], [-500, 522], [-300, 496], [-50, 505], [250, 522], [550, 540], [850, 535], [1005, 420], [968, 100]] },
];
for (const x of CITY_X) roadDefs.push({ id: 'kx' + x, type: 'asphalt', straight: true, pts: [[x, CITY_Z[0]], [x, CITY_Z[CITY_Z.length - 1]]] });
for (const z of CITY_Z) roadDefs.push({ id: 'kz' + z, type: 'asphalt', straight: true, pts: [[CITY_X[0], z], [CITY_X[CITY_X.length - 1], z]] });
roadDefs.push({ id: 'akses1', type: 'asphalt', straight: true, pts: [[380, -196], [380, -30]] });
roadDefs.push({ id: 'akses2', type: 'asphalt', straight: true, pts: [[600, 370], [600, 463]] });
roadDefs.push({ id: 'akses3', type: 'asphalt', straight: true, pts: [[810, 170], [960, 170]] });

export const ROADS = [];
const CELL = 40;
const hash = new Map();

(function buildRoads() {
  for (const def of roadDefs) {
    const v = def.pts.map((p) => new THREE.Vector3(p[0], 0, p[1]));
    let pts;
    if (def.straight) {
      pts = [];
      for (let i = 0; i < v.length - 1; i++) {
        const n = Math.ceil(v[i].distanceTo(v[i + 1]) / 4);
        for (let k = 0; k < n; k++) pts.push(v[i].clone().lerp(v[i + 1], k / n));
      }
      pts.push(v[v.length - 1].clone());
    } else {
      const curve = new THREE.CatmullRomCurve3(v, !!def.closed, 'centripetal');
      const n = Math.ceil(curve.getLength() / 4);
      pts = curve.getSpacedPoints(n);
    }
    const t = ROAD_TYPES[def.type];
    for (const p of pts) p.y = designH(p.x, p.z) + t.lift;
    const road = { ...def, pts, w: t.w, curvePts: pts };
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
})();

// Jalan terdekat: {road, dist (ke tepi, negatif = di atas jalan), y, i}
export function nearestRoad(x, z) {
  const arr = hash.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
  if (!arr) return null;
  let best = null;
  for (const s of arr) {
    const [d, t] = segDist(x, z, s.a.x, s.a.z, s.b.x, s.b.z);
    const e = d - s.road.w / 2;
    // jalan yang lebih lebar menang bila bertumpuk
    if (!best || e < best.dist - 0.01 || (e < 0 && best.dist < 0 && s.road.w > best.road.w))
      best = { road: s.road, dist: e, y: lerp(s.a.y, s.b.y, t), i: s.i };
  }
  return best;
}

// ---------------- Medan ----------------
export function naturalH(x, z) {
  let h = designH(x, z);
  const flat = Math.max(
    rectMask(ZONES.city, x, z, 70),
    rectMask(ZONES.village, x, z, 60),
    rectMask(ZONES.paddy, x, z, 40),
  );
  const coastal = Math.min(coastZ(x) - z, x - westX(z));
  h += (fbm(x / 120, z / 120) - 0.5) * 9 * (1 - flat) * smooth(40, 180, coastal);
  const mtn = smooth(-290, -520, z);
  if (mtn > 0) h += mtn * (ridged(x / 250, z / 250) * 105 - 34 + (fbm(x / 34, z / 34) - 0.5) * 9);
  const east = smooth(860, 1120, x) * smooth(150, -200, z);
  if (east > 0) h += east * ridged(x / 190 + 7, z / 190) * 55;
  // bukit kecil antara desa dan tol
  h += 26 * Math.exp(-(((x + 280) / 70) ** 2 + ((z + 90) / 90) ** 2));
  return h;
}

export function terrainH(x, z) {
  let h = naturalH(x, z);
  const inPaddy = x > ZONES.paddy.x0 && x < ZONES.paddy.x1 && z > ZONES.paddy.z0 && z < ZONES.paddy.z1;
  if (inPaddy) h = paddyLevel(z) - 0.25;
  const r = nearestRoad(x, z);
  if (r) {
    const target = r.y - 0.28;
    if (r.dist < 2.5) h = target;
    else h = lerp(target, h, smooth(2.5, inPaddy ? 5 : 2.5 + clamp(9 + Math.abs(h - target) * 0.5, 9, 30), r.dist));
  }
  let rd = riverDist(x, z);
  if (rd < 60 && z < -250) rd += (fbm(x / 17, z / 17) - 0.45) * 22 * smooth(-250, -320, z);
  if (rd < 36) h = Math.min(h, lerp(-4.5, h, smooth(13, 36, rd) * (z < -250 ? 0.75 + 0.5 * fbm(x / 8, z / 8) : 1)));
  const d = Math.min(coastZ(x) - z, x - westX(z));
  if (d < 70) {
    const beach = d >= 0 ? d * 0.05 - 0.25 : Math.max(-16, d * 0.09 - 0.25);
    h = lerp(beach, h, smooth(18, 70, d));
  }
  return h;
}

// Zona untuk HUD
export function zoneName(x, z) {
  const inR = (r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  if (inR(ZONES.city)) return 'Kota Teluk Nusa';
  if (inR(ZONES.village)) return 'Desa Sukamaju';
  if (inR(ZONES.paddy)) return 'Persawahan';
  if (x > ZONES.fishing.x0 - 40 && x < ZONES.fishing.x1 + 40 && z > coastZ(x) - 110) return 'Kampung Nelayan';
  if (coastZ(x) - z < 110 || x - westX(z) < 110) return 'Pesisir Pantai';
  if (z < -430) return 'Pegunungan Utara';
  if (riverDist(x, z) < 70) return 'Tepi Sungai';
  if (z < -260 || x > 860) return 'Hutan Perbukitan';
  return 'Pinggiran Kota';
}
