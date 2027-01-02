// Balapan: rute dari potongan jalan, checkpoint, dan rival AI.
import * as THREE from 'three';
import { ROADS, HI, mapX, mapZ } from './layout.js';
import { clamp, lerp } from './util.js';
import { buildCar } from './car.js';

const road = (id) => ROADS.find((r) => r.id === id);
function nearestIndex(pts, x, z) {
  let bi = 0, bd = 1e12;
  pts.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; bi = i; } });
  return bi;
}
// potongan jalan dari titik a ke titik b
function slice(id, a, b, dir = 1) {
  const r = road(id), n = r.pts.length - (r.closed ? 1 : 0);
  const i = nearestIndex(r.pts.slice(0, n), ...a), j = nearestIndex(r.pts.slice(0, n), ...b);
  const out = [];
  if (r.closed) for (let k = i; ; k = (k + dir + n) % n) { out.push(r.pts[k]); if (k === j) break; }
  else for (let k = i; k !== j + Math.sign(j - i); k += Math.sign(j - i)) out.push(r.pts[k]);
  return out;
}

const P = (px, py) => [mapX(px), mapZ(py)];
// setengah Bundaran HI sisi barat, agar sprint tidak memotong kolam
const aroundHI = () => Array.from({ length: 9 }, (_, i) => {
  const a = (i / 8) * Math.PI;
  return new THREE.Vector3(HI.x - Math.sin(a) * HI.r, road('thamrin').pts.at(-1).y, HI.z + Math.cos(a) * HI.r);
});

export const ROUTES = [
  { name: 'Lingkar Dalam Tol', desc: 'Satu putaran jalan tol mengelilingi pusat kota', build: () => [
    ...slice('tol_dalam', P(778, 1345), P(610, 857), -1), ...slice('tol_pelabuhan', P(610, 857), P(1237, 848)),
    ...slice('tol_timur', P(1237, 848), P(1150, 1497)), ...slice('tol_dalam', P(1150, 1497), P(778, 1345))] },
  { name: 'Sprint Sudirman–Thamrin', desc: 'Blok M, Semanggi, Bundaran HI, Monas, Kota Tua', build: () => [
    ...slice('sudirman', P(702, 1450), P(839, 1227)), ...aroundHI(), ...slice('thamrin', P(840, 1207), P(840, 1145)),
    ...slice('merdeka', P(835, 1145), P(835, 1072)), ...slice('gajahmada', P(835, 1072), P(787, 878))] },
  { name: 'Reli Puncak', desc: 'Jalan berkelok di perbukitan selatan', build: () => slice('puncak', P(1266, 2197), P(705, 2152)) },
];

export class Race {
  constructor(scene, grid) {
    this.scene = scene; this.grid = grid; this.active = false; this.rivals = [];
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#38e8ff').multiplyScalar(2.2), transparent: true, opacity: 0.85, toneMapped: false });
    this.gate = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(8.5, 0.22, 10, 48, Math.PI), ringMat);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 120, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#38e8ff', transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.y = 60;
    this.gate.add(ring, beam); this.gate.visible = false; scene.add(this.gate);
    const colors = [['#1747c9', '7'], ['#e6e8ea', '21'], ['#f2a900', '88']];
    for (const [c, n] of colors) {
      const car = buildCar(c, n);
      car.group.visible = false; scene.add(car.group);
      this.rivals.push({ car, d: 0, v: 0, base: 0, off: 0 });
    }
  }

  start(index, vehicle) {
    const route = ROUTES[index];
    this.pts = route.build();
    this.len = [0];
    for (let i = 1; i < this.pts.length; i++) this.len.push(this.len[i - 1] + Math.hypot(this.pts[i].x - this.pts[i - 1].x, this.pts[i].z - this.pts[i - 1].z));
    this.total = this.len[this.len.length - 1];
    this.cps = [];
    for (let d = 220; d < this.total - 90; d += 220) this.cps.push(d);
    this.cps.push(this.total - 4);
    this.index = index; this.name = route.name; this.cp = 0; this.time = -3.5; this.active = true; this.finished = false; this.prog = 0; this.hint = 0; this.result = null;
    const s = this.sample(14);
    vehicle.place(s.x - s.tz * 2.6, s.z + s.tx * 2.6, Math.atan2(s.tx, s.tz));
    this.rivals.forEach((r, i) => {
      r.d = [26, 26, 14][i]; r.off = [-2.6, 2.6, -2.6][i]; r.v = 0; r.base = [52, 49, 46][i]; r.done = false; r.car.group.visible = true;
      this.placeRival(r, 0.016);
    });
    this.showGate();
  }

  stop() { this.active = false; this.gate.visible = false; this.rivals.forEach((r) => (r.car.group.visible = false)); }

  sample(d) {
    d = clamp(d, 0, this.total - 0.01);
    let lo = 0, hi = this.len.length - 1;
    while (lo < hi - 1) { const m = (lo + hi) >> 1; if (this.len[m] <= d) lo = m; else hi = m; }
    const a = this.pts[lo], b = this.pts[hi], seg = this.len[hi] - this.len[lo] || 1, t = (d - this.len[lo]) / seg;
    const tx = (b.x - a.x) / seg, tz = (b.z - a.z) / seg;
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), tx, tz };
  }

  showGate() {
    const s = this.sample(this.cps[this.cp]);
    this.gate.visible = true;
    this.gate.position.set(s.x, s.y, s.z);
    this.gate.rotation.y = Math.atan2(s.tx, s.tz);
  }

  placeRival(r, dt) {
    const s = this.sample(r.d), a = this.sample(r.d + 3);
    const g = r.car.group;
    g.position.set(s.x - s.tz * r.off, s.y, s.z + s.tx * r.off);
    g.rotation.set(-Math.atan2(a.y - s.y, 3), Math.atan2(s.tx, s.tz), 0, 'YXZ');
    for (const w of r.car.wheels) w.spin.rotation.x += r.v * dt / r.car.radius;
  }

  update(dt, vehicle) {
    if (!this.active) return null;
    this.time += dt;
    // progres pemain: cari titik rute terdekat di sekitar posisi terakhir
    let best = this.hint, bd = 1e12;
    for (let i = Math.max(0, this.hint - 8); i < Math.min(this.pts.length, this.hint + 40); i++) {
      const p = this.pts[i], d = (p.x - vehicle.pos.x) ** 2 + (p.z - vehicle.pos.z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    if (bd < 900) { this.hint = best; this.prog = this.len[best]; }
    for (const r of this.rivals) {
      if (this.time > 0 && !r.done) {
        const a = this.sample(r.d + 8), b = this.sample(r.d + 40);
        const curve = 1 - clamp(a.tx * b.tx + a.tz * b.tz, -1, 1);
        const rubber = clamp((this.prog - r.d) / 200, -0.22, 0.25);
        const target = r.base * (1 + rubber) * clamp(1 - curve * 1.5, 0.42, 1);
        r.v += clamp(target - r.v, -30 * dt, 15 * dt);
        r.d += r.v * dt;
        if (r.d >= this.total - 4) { r.done = true; r.finishTime = this.time; }
      }
      this.placeRival(r, dt);
      // dorong-dorongan dengan pemain
      const g = r.car.group.position, dx = vehicle.pos.x - g.x, dz = vehicle.pos.z - g.z, d = Math.hypot(dx, dz);
      if (d < 2.6 && Math.abs(vehicle.pos.y - g.y) < 2) {
        const push = (2.6 - d);
        vehicle.pos.x += dx / (d || 1) * push; vehicle.pos.z += dz / (d || 1) * push;
        vehicle.vel.x += dx / (d || 1) * 3; vehicle.vel.z += dz / (d || 1) * 3;
      }
    }
    if (this.finished) return null;
    const t = this.sample(this.cps[this.cp]);
    if (this.time > 0 && Math.hypot(vehicle.pos.x - t.x, vehicle.pos.z - t.z) < 14) {
      this.cp++;
      if (this.cp >= this.cps.length) {
        this.finished = true; this.gate.visible = false;
        const rank = 1 + this.rivals.filter((r) => r.done).length;
        const key = 'nusa-best-' + this.index;
        let best2 = null;
        try { best2 = parseFloat(localStorage.getItem(key)); } catch {}
        const isBest = !(best2 > 0) || this.time < best2;
        if (isBest) { try { localStorage.setItem(key, String(this.time)); } catch {} }
        this.result = { rank, time: this.time, best: isBest ? this.time : best2, isBest };
        return 'finish';
      }
      this.showGate();
      return 'checkpoint';
    }
    return null;
  }

  rank() { return 1 + this.rivals.filter((r) => r.d > this.prog + 14).length; }
}
