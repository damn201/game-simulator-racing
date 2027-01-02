// Dua mobil orisinal, coupe widebody "Nusa RS-5" dan hypercar "Nusa Garuda": bodi loft high-poly, cat clearcoat berlapis, roda, aero.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Gabungkan semua mesh di bawah root (transform dipanggang) menjadi satu mesh per material.
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), groups = new Map(), meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    if (m.matrixWorld.determinant() < 0) { // cermin: balik urutan segitiga
      for (const a of Object.values(g.attributes)) for (let i = 0; i < a.count; i += 3) for (let k = 0; k < a.itemSize; k++) {
        const t = a.getComponent(i + 1, k); a.setComponent(i + 1, k, a.getComponent(i + 2, k)); a.setComponent(i + 2, k, t);
      }
    }
    const key = m.material.uuid + (m.castShadow ? 's' : '');
    if (!groups.has(key)) groups.set(key, { mat: m.material, cast: m.castShadow, list: [] });
    groups.get(key).list.push(g);
  }
  root.clear();
  for (const { mat, cast, list } of groups.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = cast; mesh.receiveShadow = true;
    root.add(mesh);
  }
}

// Interpolasi Catmull-Rom 1D atas tabel [z, nilai...]
function sample(tbl, z, k) {
  let i = 0;
  while (i < tbl.length - 2 && tbl[i + 1][0] < z) i++;
  const p0 = tbl[Math.max(i - 1, 0)], p1 = tbl[i], p2 = tbl[i + 1], p3 = tbl[Math.min(i + 2, tbl.length - 1)];
  const t = THREE.MathUtils.clamp((z - p1[0]) / (p2[0] - p1[0]), 0, 1);
  const m1 = (p2[k] - p0[k]) / (p2[0] - p0[0] || 1) * (p2[0] - p1[0]);
  const m2 = (p3[k] - p1[k]) / (p3[0] - p1[0] || 1) * (p2[0] - p1[0]);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[k] + (t3 - t2) * m2;
}

const WHEEL_Z = [1.42, -1.38], WHEEL_R = 0.37;
const arch = (z) => {
  let y = -1;
  for (const wz of WHEEL_Z) { const d = Math.abs(z - wz); if (d < 0.47) y = Math.max(y, WHEEL_R + Math.sqrt(0.47 * 0.47 - d * d)); }
  return y;
};
const flare = (z) => WHEEL_Z.reduce((s, wz, i) => s + (i ? 0.17 : 0.13) * Math.exp(-(((z - wz) / 0.5) ** 4)), 0);

// z, lebar, bawah, pinggang, atas
const BODY = [
  [-2.28, 0.74, 0.42, 0.78, 0.86], [-2.12, 0.86, 0.3, 0.86, 0.97], [-1.7, 0.91, 0.24, 0.89, 0.99], [-1.15, 0.9, 0.22, 0.9, 0.98],
  [-0.4, 0.87, 0.22, 0.88, 0.94], [0.4, 0.87, 0.22, 0.85, 0.91], [0.95, 0.9, 0.22, 0.8, 0.88], [1.55, 0.91, 0.23, 0.74, 0.8],
  [2.05, 0.86, 0.24, 0.65, 0.7], [2.28, 0.68, 0.3, 0.55, 0.59],
];

function loft(zs, ring, closedEnds = true) {
  const pos = [], uv = [], idx = [];
  let n = 0;
  zs.forEach((z, i) => {
    const r = ring(z);
    n = r.length;
    r.forEach(([x, y], j) => { pos.push(x, y, z); uv.push(j / (n - 1), i / (zs.length - 1)); });
  });
  for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < n - 1; j++) {
    const a = i * n + j, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (!closedEnds) return [g];
  const caps = [0, zs.length - 1].map((i, e) => {
    const r = ring(zs[i]), p = [], u = [];
    const cy = r.reduce((s, v) => s + v[1], 0) / r.length;
    for (let j = 0; j < r.length - 1; j++) {
      const a = [r[j][0], r[j][1], zs[i]], b = [r[j + 1][0], r[j + 1][1], zs[i]], c = [0, cy, zs[i]];
      p.push(...(e ? [...a, ...c, ...b] : [...a, ...b, ...c]));
      u.push(0, 0, 1, 0, 0.5, 1);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    cg.computeVertexNormals();
    return cg;
  });
  return [g, ...caps];
}

const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

// Profil hypercar: hidung baji rendah, pinggul belakang lebar, kabin maju.
const BODY_GARUDA = [
  [-2.28, 0.88, 0.36, 0.74, 0.8], [-2.1, 0.96, 0.24, 0.82, 0.9], [-1.5, 1.0, 0.18, 0.85, 0.9], [-0.9, 0.96, 0.16, 0.8, 0.85],
  [-0.2, 0.89, 0.16, 0.7, 0.78], [0.5, 0.9, 0.16, 0.69, 0.76], [1.35, 0.97, 0.17, 0.75, 0.77], [1.82, 0.94, 0.18, 0.6, 0.64],
  [2.12, 0.84, 0.19, 0.44, 0.48], [2.3, 0.64, 0.21, 0.33, 0.37],
];
const CAB_GARUDA = [[-1.1, 0.88, 0.7, 0.52], [-0.7, 1.03, 0.73, 0.5], [-0.2, 1.16, 0.75, 0.5], [0.25, 1.17, 0.75, 0.5], [0.65, 1.04, 0.75, 0.54], [1.05, 0.83, 0.74, 0.62], [1.3, 0.72, 0.72, 0.64]];

function bodyRing(z, B = BODY) {
  const w = sample(B, z, 1), yb = sample(B, z, 2), ym = sample(B, z, 3), yt = sample(B, z, 4), f = flare(z), a = arch(z);
  const half = [
    [0, yb], [w * 0.55, yb], [w * 0.88, yb + 0.01], [w * 0.97 + f * 0.6, yb + 0.07], [w + f, yb + 0.2],
    [w * 0.985 + f, (yb + ym) / 2 + 0.06], [w * 0.95 + f * 1.05, ym - 0.1], [w * 0.985 + f * 0.9, ym - 0.03],
    [w * 0.93 + f * 0.4, ym + 0.03], [w * 0.8, yt - 0.015], [w * 0.55, yt + 0.012], [w * 0.25, yt + 0.022], [0, yt + 0.025],
  ];
  const curve = new THREE.CatmullRomCurve3(half.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  const pts = curve.getPoints(40).map((v) => [v.x, v.y]);
  for (const p of pts) if (a > 0 && p[1] < a && Math.abs(p[0]) > w * 0.6) p[1] = Math.min(a, ym + 0.02);
  for (const p of pts) if (a > 0 && p[1] < a && Math.abs(p[0]) <= w * 0.6) p[1] = Math.max(p[1], yb);
  return [...pts, ...pts.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
}

// Kabin: z, atap, lebar bawah, lebar atap
const CAB = [[-1.45, 0.98, 0.76, 0.6], [-1.0, 1.2, 0.77, 0.57], [-0.55, 1.34, 0.79, 0.57], [-0.1, 1.355, 0.79, 0.58], [0.3, 1.29, 0.79, 0.57], [0.7, 1.08, 0.79, 0.62], [1.02, 0.885, 0.78, 0.66]];

function cabRing(z, K = CAB, B = BODY) {
  const top = sample(K, z, 1), wb = sample(K, z, 2), wt = sample(K, z, 3), base = sample(B, z, 3) - 0.02;
  const half = [[wb, base], [(wb + wt) / 2 + 0.03, (base + top) / 2], [wt, top - 0.07], [wt * 0.85, top - 0.012], [wt * 0.4, top + 0.012], [0, top + 0.018]];
  const curve = new THREE.CatmullRomCurve3(half.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  const pts = curve.getPoints(20).map((v) => [v.x, v.y]);
  return [...pts, ...pts.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
}

function decal(text, fg, w = 512, h = 128, bg = null, font = 'italic 900') {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let s = h * 0.8;
  do { g.font = `${font} ${s}px sans-serif`; s -= 2; } while (g.measureText(text).width > w * 0.94 && s > 8);
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.35, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -4 });
}

export function buildCar(color = '#c4101a', number = '5', model = 'rs5') {
  const hyper = model === 'garuda';
  const B = hyper ? BODY_GARUDA : BODY, K = hyper ? CAB_GARUDA : CAB;
  const ring = (z) => bodyRing(z, B), cab = (z) => cabRing(z, K, B);
  const car = new THREE.Group(); car.name = hyper ? 'Nusa_Garuda' : 'Nusa_RS5';
  const body = new THREE.Group(); body.name = 'bodi'; car.add(body);
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide });
  const black = new THREE.MeshPhysicalMaterial({ color: '#0c0d0f', metalness: 0.3, roughness: 0.38, clearcoat: 0.6, side: THREE.DoubleSide });
  const carbon = new THREE.MeshStandardMaterial({ color: '#15161a', metalness: 0.5, roughness: 0.55 });
  // kaca hypercar lebih pekat supaya tidak menyatu dengan cat putih di langit mendung
  const glass = new THREE.MeshPhysicalMaterial({ color: hyper ? '#02060a' : '#0a1620', metalness: 0.2, roughness: 0.04, transparent: true, opacity: hyper ? 0.93 : 0.72, envMapIntensity: hyper ? 0.35 : 1, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  const chrome = new THREE.MeshStandardMaterial({ color: '#cfd4da', metalness: 1, roughness: 0.18 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#111113', roughness: 0.92 });
  const rimMat = new THREE.MeshPhysicalMaterial({ color: hyper ? '#b98a2e' : '#141518', metalness: 0.85, roughness: 0.28, clearcoat: 0.5 });
  const head = new THREE.MeshStandardMaterial({ color: '#dfe9ff', emissive: '#dfeaff', emissiveIntensity: 0.6, roughness: 0.1 });
  const tail = new THREE.MeshStandardMaterial({ color: '#5a0004', emissive: '#ff0a14', emissiveIntensity: 1.2, roughness: 0.2 });

  const add = (geo, mat, x = 0, y = 0, z = 0, parent = body) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };
  const box = (w, h, d, mat, x, y, z, r = 0.02, parent) => add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, parent);

  for (const g of loft(range(-2.28, 2.28, 150), ring)) add(g, paint);
  // kabin kaca + atap cat
  for (const g of loft(range(K[0][0], K[K.length - 1][0], 60), cab, false)) add(g, glass).castShadow = false;
  const roofRing = (z) => {
    const r = cab(z); const n = r.length, k = 12;
    return r.slice(Math.floor(n / 2) - k, Math.floor(n / 2) + k + 1).map(([x, y]) => [x * 1.004, y + 0.006]);
  };
  for (const g of loft(range(-0.62, 0.2, 20), roofRing, false)) add(g, paint);
  const pillar = (pts, rad) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 24, rad, 8), paint);
  for (const s of [-1, 1]) {
    const edge = (z0, j) => { const z = hyper ? z0 * (z0 < 0 ? 0.76 : 1.2) : z0; const r = cab(z); const p = r[j < 0 ? r.length + j : j]; return [Math.abs(p[0]) * s * 1.005, p[1] + 0.005, z]; };
    pillar([1.02, 0.75, 0.45, 0.2].map((z) => edge(z, 13)), 0.035);
    pillar([-0.62, -0.95, -1.25, -1.45].map((z) => edge(z, 13)), 0.07);
    pillar([-0.62, -0.2, 0.2].map((z) => edge(z, 13)), 0.025);
    pillar([-0.5, -0.45].map((z, i) => edge(z, i ? 13 : 1)), 0.03);
  }

  const plane = (w, h, mat, x, y, z, ry, parent = body) => { const m = add(new THREE.PlaneGeometry(w, h), mat, x, y, z, parent); m.rotation.y = ry; m.castShadow = false; return m; };
  if (hyper) garudaAero(); else rs5Aero();

  function garudaAero() {
    const teal = new THREE.MeshStandardMaterial({ color: '#0f8f8a', metalness: 0.6, roughness: 0.3 });
    box(1.9, 0.04, 0.42, carbon, 0, 0.15, 2.16);
    box(1.1, 0.12, 0.1, black, 0, 0.27, 2.27, 0.03);
    box(1.85, 0.035, 0.5, carbon, 0, 0.2, -2.12);
    for (let i = -4; i <= 4; i++) box(0.022, 0.17, 0.4, carbon, i * 0.17, 0.26, -2.18);
    box(1.7, 0.2, 0.1, black, 0, 0.6, -2.26, 0.03);
    box(1.62, 0.028, 0.03, tail, 0, 0.72, -2.31);
    for (const s of [-1, 1]) {
      // lampu bilah LED
      const hl = box(0.46, 0.022, 0.06, head, s * 0.5, 0.5, 2.15, 0.01); hl.rotation.set(0.25, s * 0.42, 0);
      const hk = box(0.52, 0.07, 0.1, black, s * 0.5, 0.48, 2.12, 0.02); hk.rotation.copy(hl.rotation);
      // sirip ekor kembar pengganti sayap
      const fin = box(0.035, 0.3, 0.72, paint, s * 0.74, 1.02, -1.85, 0.015); fin.rotation.set(0.28, 0, s * -0.16);
      const tip = box(0.045, 0.035, 0.6, teal, s * 0.77, 1.17, -1.93, 0.01); tip.rotation.set(0.28, 0, s * -0.16);
      // ceruk udara samping dan bilah toska
      box(0.05, 0.3, 0.55, black, s * 0.93, 0.52, -0.6, 0.03).rotation.y = s * 0.16;
      box(0.04, 0.035, 2.0, teal, s * 0.965, 0.22, 0.05);
      box(0.12, 0.07, 1.9, carbon, s * 0.93, 0.16, 0.05);
      box(0.18, 0.03, 0.05, carbon, s * 0.86, 0.86, 0.75);
      box(0.18, 0.08, 0.12, paint, s * 0.99, 0.9, 0.75, 0.03);
      const ex = add(new THREE.CylinderGeometry(0.075, 0.075, 0.24, 20, 1, true), chrome, s * 0.11, 0.46, -2.24);
      ex.rotation.x = Math.PI / 2; chrome.side = THREE.DoubleSide;
    }
    box(0.34, 0.12, 0.012, decal('NS 1 RW', '#111', 256, 90, '#eef0f2', '900'), 0, 0.59, -2.32);
    const name = decal('G A R U D A', '#0f8f8a');
    for (const s of [-1, 1]) plane(0.6, 0.08, name, s * 0.935, 0.34, 0.2, s * Math.PI / 2);
  }

  function rs5Aero() {
  // Aero depan
  box(1.96, 0.05, 0.5, carbon, 0, 0.17, 2.23, 0.02);
  box(1.5, 0.2, 0.1, black, 0, 0.36, 2.27, 0.04);
  for (let i = 0; i < 6; i++) box(1.3, 0.012, 0.03, carbon, 0, 0.29 + i * 0.03, 2.325, 0.004);
  for (const s of [-1, 1]) {
    box(0.04, 0.22, 0.42, black, s * 0.98, 0.27, 2.18);
    const c1 = box(0.3, 0.025, 0.24, carbon, s * 0.9, 0.42, 2.13, 0.01); c1.rotation.set(-0.12, s * -0.45, s * -0.2);
    const c2 = box(0.26, 0.025, 0.2, carbon, s * 0.93, 0.54, 2.04, 0.01); c2.rotation.set(-0.18, s * -0.45, s * -0.25);
    // lampu depan
    const hl = box(0.42, 0.095, 0.16, head, s * 0.56, 0.615, 2.165, 0.04); hl.rotation.set(0.32, s * 0.3, 0);
    const hk = box(0.48, 0.13, 0.12, black, s * 0.56, 0.615, 2.14, 0.04); hk.rotation.copy(hl.rotation);
    // side skirt lebar
    box(0.12, 0.1, 1.95, carbon, s * 0.97, 0.19, 0.02);
    box(0.04, 0.3, 1.9, black, s * 0.905, 0.36, 0.02);
    // spion
    box(0.2, 0.04, 0.06, carbon, s * 0.9, 0.93, 0.7);
    box(0.24, 0.13, 0.14, paint, s * 1.05, 0.98, 0.7, 0.06);
    // lis fender berbaut
    for (const [i, wz] of WHEEL_Z.entries()) {
      const fx = sample(BODY, wz, 1) + flare(wz) + 0.012;
      const fl = add(new THREE.TorusGeometry(0.49, 0.035, 8, 40, Math.PI), black, s * (fx - 0.02), WHEEL_R, wz);
      fl.rotation.y = Math.PI / 2; void i;
      for (let k = 1; k < 9; k++) {
        const a = (k / 9) * Math.PI;
        add(new THREE.SphereGeometry(0.016, 8, 6), chrome, s * (fx + 0.012), WHEEL_R + Math.sin(a) * 0.53, wz + Math.cos(a) * 0.53);
      }
    }
    // bukaan udara samping
    for (let k = 0; k < 3; k++) { const v = box(0.02, 0.035, 0.3, black, s * 0.955, 0.62 - k * 0.075, -0.72); v.rotation.x = -0.35; }
    // lampu belakang ganda bulat
    for (const x of [0.62, 0.34]) {
      add(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 28), black, s * x, 0.73, -2.285).rotation.x = Math.PI / 2;
      add(new THREE.TorusGeometry(0.078, 0.022, 10, 28), tail, s * x, 0.73, -2.318);
    }
    // knalpot
    const ex = add(new THREE.CylinderGeometry(0.09, 0.09, 0.3, 24, 1, true), chrome, s * 0.45, 0.34, -2.25);
    ex.rotation.x = Math.PI / 2; ex.material.side = THREE.DoubleSide;
    // tiang & endplate spoiler
    const up = box(0.05, 0.4, 0.14, carbon, s * 0.55, 1.14, -1.98); up.rotation.x = -0.25;
    box(0.035, 0.26, 0.46, paint, s * 1.0, 1.34, -2.07);
    box(0.03, 0.035, 0.5, carbon, s * 1.0, 1.2, -2.07);
  }
  const wing = box(1.98, 0.035, 0.36, carbon, 0, 1.34, -2.05, 0.015); wing.rotation.x = 0.09;
  box(1.98, 0.05, 0.03, paint, 0, 1.375, -2.22);
  box(1.6, 0.14, 0.12, black, 0, 0.42, -2.24);
  box(1.7, 0.04, 0.34, carbon, 0, 0.25, -2.2);
  for (let i = -3; i <= 3; i++) box(0.025, 0.16, 0.36, carbon, i * 0.2, 0.3, -2.22);
  box(0.34, 0.14, 0.012, decal('NS 5 RW', '#111', 256, 100, '#eef0f2', '900'), 0, 0.6, -2.29);
  // ventilasi kap mesin
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) box(0.3, 0.014, 0.035, black, s * 0.36, sample(BODY, 1.3 - k * 0.09, 4) + 0.028, 1.3 - k * 0.09, 0.005);

  // Livery orisinal
  const brand = decal('NUSA WORKS', '#ffffff');
  const num = decal(number, '#111111', 128, 150, '#f4f4f4', '900');
  const small = decal('TELUK NUSA RACING', '#ffd23c');
  for (const s of [-1, 1]) {
    plane(1.15, 0.27, brand, s * 0.93, 0.37, 0.12, s * Math.PI / 2);
    plane(0.26, 0.3, num, s * 0.931, 0.4, -0.63, s * Math.PI / 2);
    plane(0.75, 0.085, small, s * 0.914, 0.66, 0.15, s * Math.PI / 2);
  }
  const banner = decal('NUSA  WORKS', '#ffffff', 512, 72, '#0d0d10');
  const ws = add(new THREE.PlaneGeometry(1.06, 0.13), banner, 0, 1.265, 0.405);
  ws.rotation.set(-Math.atan2(0.42, 0.23) , 0, 0); ws.rotation.x = -1.03; ws.castShadow = false;
  }

  // Interior & pengemudi (diturunkan pada kabin hypercar yang rendah)
  const inside = new THREE.Group(); inside.position.y = hyper ? -0.18 : 0; body.add(inside);
  box(1.4, 0.16, 0.3, carbon, 0, 0.93, 0.62, 0.02, inside);
  for (const s of [-1, 1]) box(0.42, 0.42, 0.14, black, s * 0.34, 1.0, -0.52, 0.06, inside);
  add(new THREE.SphereGeometry(0.13, 20, 16), new THREE.MeshStandardMaterial({ color: '#e8e8ea', roughness: 0.25, metalness: 0.3 }), 0.34, 1.15, -0.2, inside);
  box(0.4, 0.26, 0.2, rubber, 0.34, 0.93, -0.24, 0.08, inside);

  // Roda
  const tireProfile = [[0.245, -0.14], [0.33, -0.15], [0.362, -0.13], [0.372, -0.08], [0.372, 0.08], [0.362, 0.13], [0.33, 0.15], [0.245, 0.14]].map(([x, y]) => new THREE.Vector2(x, y));
  const wheels = [];
  for (const [zi, wz] of WHEEL_Z.entries()) for (const s of [-1, 1]) {
    const steer = new THREE.Group(); steer.position.set(s * (zi ? 0.93 : 0.91), WHEEL_R, wz); car.add(steer);
    const spin = new THREE.Group(); steer.add(spin);
    const flip = new THREE.Group(); flip.scale.x = s; spin.add(flip);
    const t = add(new THREE.LatheGeometry(tireProfile, 48), rubber, 0, 0, 0, flip); t.rotation.z = Math.PI / 2;
    for (const off of [-0.05, 0, 0.05]) add(new THREE.TorusGeometry(0.373, 0.004, 4, 48), black, off, 0, 0, flip).rotation.y = Math.PI / 2;
    const barrel = add(new THREE.CylinderGeometry(0.25, 0.25, 0.27, 40, 1, true), rimMat, 0, 0, 0, flip); barrel.rotation.z = Math.PI / 2;
    add(new THREE.TorusGeometry(0.248, 0.018, 10, 48), chrome, 0.135, 0, 0, flip).rotation.y = Math.PI / 2;
    const spokes = hyper ? 11 : 5;
    for (let k = 0; k < spokes; k++) {
      const arm = new THREE.Group(); arm.rotation.x = (k / spokes) * Math.PI * 2; flip.add(arm);
      if (hyper) { box(0.03, 0.2, 0.06, rimMat, 0.115, 0.15, 0.02, 0.012, arm).rotation.y = 0.6; continue; } // velg turbin
      for (const o of [-0.028, 0.028]) { const sp = box(0.035, 0.22, 0.032, rimMat, 0.115, 0.14, o, 0.012, arm); sp.rotation.x = o * 3.2; }
    }
    add(new THREE.CylinderGeometry(0.07, 0.08, 0.07, 20), rimMat, 0.11, 0, 0, flip).rotation.z = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.028, 0.028, 0.04, 6), chrome, 0.16, 0, 0, flip).rotation.z = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.2, 0.2, 0.025, 32), chrome, 0.02, 0, 0, flip).rotation.z = Math.PI / 2;
    box(0.06, 0.16, 0.1, paint, s * 0.05, 0.02, -0.17, 0.02, steer);
    wheels.push({ steer, spin, front: zi === 0, side: s });
  }
  // bagian bawah gelap agar tidak tembus pandang
  box(1.35, 0.12, 3.9, carbon, 0, 0.32, 0, 0.04);

  mergeByMaterial(body);
  for (const w of wheels) { mergeByMaterial(w.spin); }
  return { group: car, body, wheels, tail, head, radius: WHEEL_R };
}
