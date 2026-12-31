// Model mobil lalu lintas dan polisi: dua tingkat detail (dekat/jauh).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function tint(geo, hex, mul = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex).multiplyScalar(mul);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const rbox = (w, h, d, x, y, z, hex, r = 0.12, seg = 2) => { const g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.2, h / 2.2, d / 2.2)); g.translate(x, y, z); return tint(g, hex); };
const box = (w, h, d, x, y, z, hex, mul = 1) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return tint(g, hex, mul); };
// kabin: kotak dengan sisi atas mengecil
function cabin(w, h, z0, z1, y, topW, frontIn, backIn, hex) {
  const g = new THREE.BoxGeometry(w, h, z1 - z0);
  const p = g.attributes.position, d = z1 - z0;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
    p.setX(i, p.getX(i) * topW);
    p.setZ(i, p.getZ(i) > 0 ? d / 2 - frontIn : -d / 2 + backIn);
  }
  g.computeVertexNormals();
  g.translate(0, y + h / 2, (z0 + z1) / 2);
  return tint(g, hex);
}
function wheel(x, z, r, seg, rim = true) {
  const t = new THREE.CylinderGeometry(r, r, 0.26, seg); t.rotateZ(Math.PI / 2); t.translate(x, r, z);
  const out = [tint(t, '#101012')];
  if (rim) { const h = new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.28, seg); h.rotateZ(Math.PI / 2); h.translate(x, r, z); out.push(tint(h, '#aeb4bc')); }
  return out;
}

// len, lebar, roda, lalu bagian bodi (dicat) dan kaca.
const SPECS = {
  sedan: { body: [[1.82, 0.55, 4.4, 0, 0.62, 0]], cab: [1.7, 0.56, -1.25, 0.85, 0.88, 0.78, 0.62, 0.45], roof: [1.3, 0.07, 1.0, -0.3, 1.46], wz: 1.4, r: 0.34 },
  hatch: { body: [[1.75, 0.6, 3.8, 0, 0.64, 0]], cab: [1.66, 0.62, -1.85, 0.7, 0.92, 0.82, 0.62, 0.12], roof: [1.34, 0.07, 1.6, -0.9, 1.56], wz: 1.2, r: 0.33 },
  angkot: { body: [[1.8, 0.75, 4.2, 0, 0.75, 0]], cab: [1.78, 0.9, -2.05, 1.55, 1.1, 0.9, 0.45, 0.1], roof: [1.6, 0.1, 2.9, -0.5, 2.02], wz: 1.35, r: 0.34 },
  pickup: { body: [[1.86, 0.55, 4.7, 0, 0.68, 0], [1.86, 0.34, 0.1, 0, 1.1, -2.3], [0.1, 0.34, 2.0, 0.88, 1.1, -1.35], [0.1, 0.34, 2.0, -0.88, 1.1, -1.35]], cab: [1.76, 0.72, -0.35, 1.25, 0.94, 0.86, 0.45, 0.08], roof: [1.5, 0.07, 1.0, 0.25, 1.69], wz: 1.55, r: 0.39 },
  truk: { body: [[2.2, 1.15, 1.6, 0, 1.35, 1.9], [2.35, 1.9, 4.0, 0, 2.0, -1.0]], cab: [2.1, 0.75, 1.25, 2.65, 1.9, 0.92, 0.25, 0.05], roof: [1.95, 0.1, 1.1, 1.82, 2.68], wz: 1.85, r: 0.48, chassis: true },
};
export const TYPES = Object.keys(SPECS);
export const HALF_LEN = { sedan: 2.2, hatch: 1.9, angkot: 2.15, pickup: 2.35, truk: 3.0 };

export function carGeometry(type) {
  const s = SPECS[type];
  const paint = s.body.map(([w, h, d, x, y, z]) => rbox(w, h, d, x, y, z, '#ffffff'));
  paint.push(rbox(s.roof[0], s.roof[1], s.roof[2], 0, s.roof[4], s.roof[3], '#ffffff', 0.03));
  const [cw, ch, z0, z1, y, tw, fi, bi] = s.cab;
  const detail = [cabin(cw, ch, z0, z1, y, tw, fi, bi, '#141c26')];
  const front = type === 'truk' ? 2.72 : s.body[0][2] / 2, rear = type === 'truk' ? -3.02 : -s.body[0][2] / 2;
  const hw = s.body[0][0] / 2;
  for (const side of [-1, 1]) {
    for (const z of [s.wz, -s.wz]) detail.push(...wheel(side * (hw - 0.06), z, s.r, 14));
    detail.push(box(0.14, 0.1, 0.12, side * (hw + 0.1), y + 0.12, z1 - 0.45, '#15161a'));
  }
  detail.push(box(hw * 1.9, 0.18, 0.14, 0, 0.45, front, '#17181c'), box(hw * 1.9, 0.18, 0.14, 0, 0.45, rear, '#17181c'));
  detail.push(box(0.7, 0.2, 0.05, 0, 0.68, front + 0.02, '#22242a'));
  if (s.chassis) detail.push(box(1.3, 0.3, 5.4, 0, 0.72, -0.2, '#1b1c20'));
  const lights = [];
  for (const side of [-1, 1]) {
    lights.push(box(0.36, 0.13, 0.04, side * (hw - 0.3), 0.72, front + 0.05, '#fff4d8', 1.6));
    lights.push(box(0.34, 0.12, 0.04, side * (hw - 0.28), 0.74, rear - 0.05, '#ff1a14', 1.4));
  }
  // jauh: satu mesh, badan + kaca + bayangan roda
  const lo = s.body.map(([w, h, d, x, yy, z]) => box(w, h, d, x, yy, z, '#ffffff'));
  lo.push(cabin(cw, ch + 0.05, z0, z1, y, tw, fi, bi, '#1a2430'));
  lo.push(box(hw * 2.02, s.r * 1.3, s.wz * 2 + s.r * 2, 0, s.r * 0.75, 0, '#101012'));
  return { paint: mergeGeometries(paint), detail: mergeGeometries(detail), lights: mergeGeometries(lights), lo: mergeGeometries(lo) };
}

function label(text, w, h) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#10306e'; g.font = '900 52px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, polygonOffset: true, polygonOffsetFactor: -4 }));
}

let shared = null;
function policeShared() {
  if (shared) return shared;
  const geo = carGeometry('sedan');
  const paint = new THREE.MeshPhysicalMaterial({ color: '#e9edf2', metalness: 0.3, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.4 });
  const lights = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const loMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#e9edf2', roughness: 0.45, metalness: 0.3 });
  const doors = mergeGeometries([-1, 1].flatMap((s) => [box(0.03, 0.4, 1.7, s * 0.915, 0.62, -0.2, '#0d1430'), box(0.02, 0.09, 4.0, s * 0.918, 0.86, 0, '#0d1430')]).concat([rbox(1.6, 0.04, 1.0, 0, 0.9, 1.5, '#0d1430', 0.02)]));
  return (shared = { geo, paint, vc, lights, loMat, doors });
}

export function buildPoliceCar() {
  const s = policeShared();
  const group = new THREE.Group(); group.name = 'polisi';
  const hi = new THREE.Group(), lo = new THREE.Group();
  const add = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  add(s.geo.paint, s.paint, hi); add(s.geo.detail, s.vc, hi); add(s.geo.lights, s.lights, hi); add(s.doors, s.vc, hi);
  for (const side of [-1, 1]) {
    const t = label('POLISI', 1.3, 0.32); t.position.set(side * 0.945, 0.63, -0.2); t.rotation.y = side * Math.PI / 2; hi.add(t);
  }
  add(s.geo.lo, s.loMat, lo).castShadow = false;
  lo.visible = false;
  const bar = new THREE.Group(); bar.position.set(0, 1.56, -0.3);
  add(box(1.15, 0.07, 0.34, 0, -0.03, 0, '#15161a'), s.vc, bar);
  const red = new THREE.MeshBasicMaterial({ color: '#ff1020', toneMapped: false }), blue = new THREE.MeshBasicMaterial({ color: '#1040ff', toneMapped: false });
  const lr = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.14, 0.28, 2, 0.05), red); lr.position.set(0.3, 0.06, 0);
  const lb = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.14, 0.28, 2, 0.05), blue); lb.position.set(-0.3, 0.06, 0);
  bar.add(lr, lb);
  group.add(hi, lo, bar);
  const redBase = new THREE.Color('#ff1020'), blueBase = new THREE.Color('#1040ff');
  return {
    group, hi, lo,
    flash(t, active) {
      const on = active && Math.floor(t * 7) % 2 === 0;
      red.color.copy(redBase).multiplyScalar(active ? (on ? 9 : 0.25) : 0.5);
      blue.color.copy(blueBase).multiplyScalar(active ? (on ? 0.25 : 12) : 0.6);
    },
  };
}
