// Tata bahasa bentuk (shape grammar) untuk rumah kampung, ruko, gedung kolonial, dan gudang.
// Tiap prefab menghasilkan geometri per material; ditempatkan secara instancing.
import { GeoBuilder, C, mulberry32 } from './util.js';

const W = C('#ffffff');

function parts() { return { wall: new GeoBuilder(), roof: new GeoBuilder(), metal: new GeoBuilder(), glass: new GeoBuilder(), trim: new GeoBuilder() }; }

// jendela dan kusen di dinding depan/belakang/samping. face: 0 depan, 1 belakang, 2 kanan, 3 kiri
function windowAt(p, face, off, y, ww, wh, w, d) {
  const out = (face < 2 ? d : w) / 2;
  const pos = [[off, out], [-off, -out], [out, -off], [-out, off]][face];
  const rot = [0, Math.PI, Math.PI / 2, -Math.PI / 2][face];
  p.glass.box(pos[0], y, pos[1], ww, wh, 0.09, rot, W, 2, 'Z');
  p.glass.box(pos[0], y, pos[1], ww, wh, 0.09, rot, W, 2, 'XxY');
  p.trim.box(pos[0], y - 0.12, pos[1], ww + 0.28, 0.12, 0.22, rot, C('#4a4640'), 2, 'ZXxY');
  p.trim.box(pos[0], y + wh, pos[1], ww + 0.2, 0.1, 0.2, rot, C('#4a4640'), 2, 'ZXxy');
}

const door = (p, x, d, col = '#3a2b1d') => p.trim.box(x, 0.3, d / 2, 1.1, 2.15, 0.1, 0, C(col), 2, 'ZXxY');
const toren = (p, x, y, z) => { // tandon air di atap
  for (const [a, b] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) p.trim.box(x + a, y, z + b, 0.1, 1, 0.1, 0, C('#5a5a5a'), 2, 'XxZz');
  p.metal.cylinder(x, y + 1, z, 0.8, 0.8, 1.3, 10, C('#c9792f'));
};
const parapet = (p, w, d, y, col) => {
  p.trim.box(0, y, 0, w + 0.2, 0.22, d + 0.2, 0, col, 4);
  for (const [x, z, a, b] of [[0, d / 2, w + 0.2, 0.25], [0, -d / 2, w + 0.2, 0.25], [w / 2, 0, 0.25, d], [-w / 2, 0, 0.25, d]])
    p.wall.box(x, y + 0.2, z, a, 0.7, b, 0, W, 3);
};

// rumah kampung satu lantai dengan atap pelana
function kampung(seed, w, d, h, zinc) {
  const p = parts(), r = mulberry32(seed);
  p.wall.box(0, 0, 0, w, h + 0.3, d, 0, W, 3, 'xXzZY');
  (zinc ? p.metal : p.roof).gable(0, h + 0.3, 0, w, d, 1.5 + r() * 0.8, 0, zinc ? C('#9aa0a4') : W, C('#b8b0a4'), 0.55);
  door(p, -w * 0.2, d);
  windowAt(p, 0, w * 0.22, 1.2, 1.3, 1.1, w, d);
  windowAt(p, 2, 0, 1.3, 1.2, 1.0, w, d);
  windowAt(p, 3, 1, 1.3, 1.0, 0.9, w, d);
  // teras beratap seng dengan dua tiang
  p.metal.box(0, h - 0.1, d / 2 + 0.75, w * 0.92, 0.08, 1.6, 0, C('#7e8488'), 2);
  for (const s of [-1, 1]) p.trim.box(s * w * 0.42, 0, d / 2 + 1.4, 0.13, h - 0.1, 0.13, 0, C('#57432f'), 2, 'XxZz');
  p.trim.box(0, 0, d / 2 + 0.7, w * 0.94, 0.22, 1.5, 0, C('#8a8378'), 2, 'XxZY');
  return p;
}

function twoStorey(seed, w, d, tiled) {
  const p = parts(), r = mulberry32(seed);
  p.wall.box(0, 0, 0, w, 6.2, d, 0, W, 3, 'xXzZY');
  p.trim.box(0, 3.0, 0, w + 0.16, 0.22, d + 0.16, 0, C('#8f8a80'), 4, 'xXzZ');
  door(p, w * 0.24, d);
  windowAt(p, 0, -w * 0.2, 1.1, 1.8, 1.3, w, d);
  for (const o of [-w * 0.24, w * 0.24]) windowAt(p, 0, o, 4.1, 1.3, 1.2, w, d);
  windowAt(p, 2, -1.2, 4.1, 1.1, 1.1, w, d); windowAt(p, 3, 1.2, 4.1, 1.1, 1.1, w, d); windowAt(p, 1, 0, 4.1, 1.2, 1.1, w, d);
  // balkon
  p.trim.box(0, 3.15, d / 2 + 0.55, w * 0.9, 0.16, 1.1, 0, C('#9a948a'), 3);
  for (let i = -4; i <= 4; i++) p.trim.box(i * w * 0.105, 3.3, d / 2 + 1.05, 0.07, 0.85, 0.07, 0, C('#3d3a36'), 2, 'XxZz');
  p.trim.box(0, 4.15, d / 2 + 1.05, w * 0.9, 0.08, 0.1, 0, C('#3d3a36'), 2);
  if (tiled) p.roof.gable(0, 6.2, 0, w, d, 1.8, 0, W, C('#b8b0a4'), 0.5);
  else { parapet(p, w, d, 6.2, C('#77726a')); toren(p, w * 0.2 * (r() > 0.5 ? 1 : -1), 6.4, -d * 0.2); }
  return p;
}

function ruko(seed, w, d, floors) {
  const p = parts(), r = mulberry32(seed), H = 3.6 + (floors - 1) * 3.3;
  p.wall.box(0, 0, 0, w, H, d, 0, W, 3, 'xXzZY');
  // lantai dasar toko
  for (const s of [-1, 1]) {
    p.glass.box(s * w * 0.25, 0.35, d / 2, w * 0.42, 2.5, 0.08, 0, W, 2, 'Z');
    p.trim.box(s * w * 0.25, 2.85, d / 2, w * 0.45, 0.16, 0.14, 0, C('#2f2d2a'), 2);
  }
  p.trim.box(0, 0, d / 2, 0.35, 3.3, 0.3, 0, C('#6b665e'), 2, 'ZXx');
  p.metal.box(0, 3.25, d / 2 + 0.7, w, 0.1, 1.5, 0, C(r() > 0.5 ? '#6a3a32' : '#33524f'), 2);
  for (let f = 1; f < floors; f++) {
    const y = 3.6 + (f - 1) * 3.3;
    p.trim.box(0, y, 0, w + 0.18, 0.2, d + 0.18, 0, C('#8f8a80'), 4, 'xXzZY');
    for (let i = 0; i < 4; i++) windowAt(p, 0, (i - 1.5) * w * 0.235, y + 0.9, w * 0.16, 1.5, w, d);
    windowAt(p, 1, 0, y + 0.9, 1.6, 1.3, w, d);
    if (r() < 0.8) p.metal.box(w * (r() - 0.5) * 0.7, y + 0.35, d / 2 + 0.18, 0.9, 0.5, 0.35, 0, C('#cfd3d4'), 2); // kompresor AC
  }
  parapet(p, w, d, H, C('#6d6860'));
  toren(p, w * 0.25, H + 0.2, -d * 0.25);
  return p;
}

// gedung tua bergaya kolonial: pilaster, jendela tinggi, atap genteng curam
function colonial(w, d) {
  const p = parts(), stone = C('#b9b4a8');
  p.wall.box(0, 0, 0, w, 7.6, d, 0, W, 3, 'xXzZY');
  p.trim.box(0, 0, 0, w + 0.5, 0.9, d + 0.5, 0, C('#6f6a60'), 3, 'xXzZY');
  p.trim.box(0, 7.2, 0, w + 0.8, 0.55, d + 0.8, 0, stone, 3);
  const n = Math.round(w / 2.8);
  for (let i = 0; i <= n; i++) {
    const x = -w / 2 + (w * i) / n;
    for (const z of [d / 2, -d / 2]) p.wall.box(x, 0.9, z, 0.45, 6.3, 0.4, 0, C('#d8d2c4'), 2, 'xXzZ');
  }
  for (let i = 0; i < n; i++) for (const y of [1.6, 4.6]) {
    const x = -w / 2 + (w * (i + 0.5)) / n;
    windowAt(p, 0, x, y, 1.15, 1.9, w, d); windowAt(p, 1, x, y, 1.15, 1.9, w, d);
    p.trim.box(x, y + 2.0, d / 2, 0.85, 0.35, 0.2, 0, stone, 2, 'ZXxY');
  }
  p.roof.gable(0, 7.75, 0, w, d, 4.2, 0, C('#b08070'), C('#9d968a'), 0.6);
  for (const x of [-w * 0.28, w * 0.28]) p.trim.box(x, 9.6, 0, 0.9, 3.2, 0.9, 0, C('#847e72'), 2);
  return p;
}

function warehouse(w, d) {
  const p = parts();
  p.wall.box(0, 0, 0, w, 6.4, d, 0, W, 4, 'xXzZY');
  p.metal.gable(0, 6.4, 0, w, d, 2.2, 0, C('#8a8f92'), C('#a7a29a'), 0.4);
  p.trim.box(-w * 0.18, 0, d / 2, 5, 4.6, 0.12, 0, C('#3c4348'), 2, 'ZXxY');
  for (let i = -2; i <= 2; i++) { windowAt(p, 2, i * d * 0.17, 4.4, 2.2, 0.9, w, d); windowAt(p, 3, i * d * 0.17, 4.4, 2.2, 0.9, w, d); }
  for (let i = -1; i <= 1; i++) p.metal.cylinder(i * w * 0.18, 8.2, 0, 0.5, 0.5, 0.9, 8, C('#b8bcbd'));
  return p;
}

// w,d = tapak; h = tinggi badan; rh = tinggi atap (untuk LOD jauh)
export const PREFABS = [
  { w: 8, d: 7.5, h: 3.5, rh: 1.9, roof: '#8a4a36', build: () => kampung(1, 8, 7.5, 3.2, false) },
  { w: 7, d: 9, h: 3.3, rh: 1.7, roof: '#7d8388', build: () => kampung(2, 7, 9, 3.0, true) },
  { w: 8, d: 8, h: 6.9, rh: 0.4, roof: '#6d6860', build: () => twoStorey(3, 8, 8, false) },
  { w: 8.5, d: 8, h: 6.2, rh: 1.8, roof: '#8a4a36', build: () => twoStorey(4, 8.5, 8, true) },
  { w: 9, d: 10, h: 10.2, rh: 0.6, roof: '#6d6860', build: () => ruko(5, 9, 10, 3) },
  { w: 9, d: 10, h: 13.5, rh: 0.6, roof: '#6d6860', build: () => ruko(6, 9, 10, 4) },
  { w: 15, d: 11, h: 7.8, rh: 4.2, roof: '#6e4638', build: () => colonial(15, 11) },
  { w: 20, d: 28, h: 6.4, rh: 2.2, roof: '#777c80', build: () => warehouse(20, 28) },
];
