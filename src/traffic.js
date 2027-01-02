// Lalu lintas AI: mengikuti jalur kiri, berbelok di persimpangan, menjaga jarak, bisa ditabrak.
// Rendering ber-instancing dengan frustum culling dan LOD per mobil.
import * as THREE from 'three';
import { TYPES, carGeometry, HALF_LEN } from './vehicles.js';
import { gridH } from './terrain.js';
import { mulberry32, clamp } from './util.js';

const SPEED = { highway: 25, asphalt: 14, village: 9, dirt: 8 };
const COLORS = ['#f2f2f0', '#1b1d22', '#b9bec6', '#9b1c1c', '#1f4e9b', '#2f7d46', '#e2a400', '#6b7078', '#d8612a', '#3aa6c9'];

// ---------- Pengikut jalur (dipakai lalu lintas dan patroli polisi) ----------
export class PathFollower {
  constructor(graph, rnd, node, dir) {
    this.g = graph; this.rnd = rnd;
    const n = graph.nodes[node];
    this.ri = n.road; this.k = n.k; this.dir = dir;
    this.laneIdx = rnd() < 0.5 ? 0 : 1;
    this.q = []; this.s = 0; this.len = 0;
    this.q.push(this.lanePoint(this.ri, this.k, this.dir));
    this.extend();
    this.pos = new THREE.Vector3(this.q[0].x, this.q[0].y, this.q[0].z);
    const b = this.q[1] ?? this.q[0];
    this.heading = Math.atan2(b.x - this.pos.x, b.z - this.pos.z);
  }

  tangent(road, k) {
    const at = (i) => this.g.nodes[road.ids[road.closed ? (i + road.n) % road.n : clamp(i, 0, road.n - 1)]];
    const a = at(k - 1), b = at(k + 1), l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return [(b.x - a.x) / l, (b.z - a.z) / l];
  }

  // Titik pada lajur kiri (lalu lintas Indonesia) untuk arah dir.
  lanePoint(ri, k, dir) {
    const road = this.g.roads[ri], n = this.g.nodes[road.ids[k]];
    let [tx, tz] = this.tangent(road, k); tx *= dir; tz *= dir;
    const w = road.def.w;
    const off = road.def.type === 'highway' ? (this.laneIdx ? 2.3 : 5.6) : w * 0.25;
    return { x: n.x + tz * off, y: n.y, z: n.z - tx * off, v: SPEED[road.def.type], ri, k };
  }

  add(p) {
    const last = this.q[this.q.length - 1];
    const d = Math.hypot(p.x - last.x, p.z - last.z);
    if (d < 0.3) return;
    p.d = d; this.q.push(p); this.len += d;
  }

  step(road, k, dir) {
    const next = k + dir;
    if (road.closed) return (next + road.n) % road.n;
    return next < 0 || next >= road.n ? -1 : next;
  }

  // Belokan halus (kurva Bezier) dari ujung antrean ke jalan/arah baru.
  turnTo(ri, k, dir, via) {
    const road = this.g.roads[ri];
    let j = k;
    for (let i = 0; i < 2; i++) { const nx = this.step(road, j, dir); if (nx >= 0) j = nx; }
    const a = this.q[this.q.length - 1], b = this.lanePoint(ri, j, dir);
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, u = 1 - t;
      this.add({ x: u * u * a.x + 2 * u * t * via.x + t * t * b.x, y: u * u * a.y + 2 * u * t * via.y + t * t * b.y, z: u * u * a.z + 2 * u * t * via.z + t * t * b.z, v: 7, ri, k: j });
    }
    this.ri = ri; this.k = j; this.dir = dir; this.cooldown = 8;
  }

  extend() {
    let guard = 0;
    while (this.len < 45 && guard++ < 60) {
      const road = this.g.roads[this.ri];
      const node = this.g.nodes[road.ids[this.k]];
      const nx = this.step(road, this.k, this.dir);
      this.cooldown = Math.max(0, (this.cooldown ?? 3) - 1);
      // persimpangan dalam 2 titik ke depan?
      if (node.links.length && !this.cooldown && (nx < 0 || this.rnd() < 0.35)) {
        const other = this.g.nodes[node.links[Math.floor(this.rnd() * node.links.length)]];
        const or = this.g.roads[other.road];
        let dir = this.rnd() < 0.5 ? 1 : -1;
        if (this.step(or, other.k, dir) < 0) dir = -dir;
        for (let i = 0; i < 2 && this.q.length > 2; i++) { const p = this.q.pop(); this.len -= p.d ?? 0; }
        this.turnTo(other.road, other.k, dir, { x: node.x, y: node.y, z: node.z });
        continue;
      }
      if (nx < 0) { // jalan buntu: putar balik
        const [tx, tz] = this.tangent(road, this.k);
        this.turnTo(this.ri, this.k, -this.dir, { x: node.x + tx * this.dir * 5, y: node.y, z: node.z + tz * this.dir * 5 });
        continue;
      }
      this.k = nx;
      this.add(this.lanePoint(this.ri, this.k, this.dir));
    }
  }

  // Maju sejauh dist meter; perbarui posisi dan arah.
  advance(dist, dt) {
    this.s += dist;
    while (this.q.length > 2 && this.s >= this.q[1].d) {
      this.s -= this.q[1].d; this.len -= this.q[1].d; this.q.shift();
    }
    const a = this.q[0], b = this.q[1] ?? a;
    const t = clamp(this.s / (b.d || 1), 0, 1);
    this.pos.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    if (b !== a) {
      let dh = Math.atan2(b.x - a.x, b.z - a.z) - this.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      this.heading += dh * Math.min(1, dt * 9);
    }
    this.extend();
  }

  // Batas kecepatan beberapa meter ke depan (melambat sebelum belokan).
  limit() {
    let v = 99, d = 0;
    for (let i = 1; i < this.q.length && d < 18; i++) { d += this.q[i].d; v = Math.min(v, this.q[i].v + d * 0.25); }
    return v;
  }
}

export class Traffic {
  constructor(scene, graph, grid, col) {
    this.graph = graph; this.grid = grid; this.col = col;
    this.rnd = mulberry32(4242);
    this.cars = []; this.target = 46; this.enabled = true;
    this.frustum = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.sphere = new THREE.Sphere();
    this.stats = { total: 0, drawn: 0, near: 0, far: 0 };
    const paint = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.1 });
    const detail = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.5 });
    this.lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const loMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
    const MAX = 70;
    this.meshes = {};
    for (const type of TYPES) {
      const g = carGeometry(type);
      const mk = (geo, mat, name, cast) => {
        const m = new THREE.InstancedMesh(geo, mat, MAX);
        m.count = 0; m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = true; m.name = `traffic_${type}_${name}`;
        scene.add(m); return m;
      };
      const set = { paint: mk(g.paint, paint, 'paint', true), detail: mk(g.detail, detail, 'detail', true), lights: mk(g.lights, this.lightMat, 'lights', false), lo: mk(g.lo, loMat, 'lo', false) };
      set.paint.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
      set.lo.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
      this.meshes[type] = set;
    }
    this.o = new THREE.Object3D();
    // indeks titik lahir per petak 150 m
    this.buckets = new Map();
    graph.nodes.forEach((n, i) => {
      const k = Math.floor(n.x / 150) + ':' + Math.floor(n.z / 150);
      if (!this.buckets.has(k)) this.buckets.set(k, []);
      this.buckets.get(k).push(i);
    });
  }

  setDensity(n) { this.target = n; while (this.cars.length > n) this.cars.pop(); }
  clear() { this.cars.length = 0; }

  randomNode(px, pz, rmin, rmax) {
    for (let t = 0; t < 12; t++) {
      const a = this.rnd() * 6.283, r = rmin + this.rnd() * (rmax - rmin);
      const list = this.buckets.get(Math.floor((px + Math.cos(a) * r) / 150) + ':' + Math.floor((pz + Math.sin(a) * r) / 150));
      if (!list) continue;
      const i = list[Math.floor(this.rnd() * list.length)], n = this.graph.nodes[i];
      if (this.graph.roads[n.road].def.noTraffic) continue;
      const d = Math.hypot(n.x - px, n.z - pz);
      if (d >= rmin && d <= rmax) return i;
    }
    return -1;
  }

  spawn(focus, camera, initial) {
    const i = this.randomNode(focus.x, focus.z, initial ? 25 : 130, 420);
    if (i < 0) return;
    const n = this.graph.nodes[i];
    if (this.cars.some((c) => Math.hypot(c.f.pos.x - n.x, c.f.pos.z - n.z) < 18)) return;
    // jangan muncul tiba-tiba di depan mata
    if (!initial && camera && Math.hypot(n.x - camera.position.x, n.z - camera.position.z) < 260) {
      this.sphere.center.set(n.x, n.y + 1, n.z); this.sphere.radius = 4;
      if (this.frustum.intersectsSphere(this.sphere)) return;
    }
    const road = this.graph.roads[n.road].def;
    const pool = road.type === 'highway' ? ['sedan', 'sedan', 'hatch', 'pickup', 'truk', 'truk'] : road.type === 'asphalt' ? ['sedan', 'hatch', 'hatch', 'angkot', 'angkot', 'pickup'] : ['angkot', 'pickup', 'pickup', 'hatch'];
    const type = pool[Math.floor(this.rnd() * pool.length)];
    const f = new PathFollower(this.graph, this.rnd, i, this.rnd() < 0.5 ? 1 : -1);
    if (Math.hypot(f.pos.x - focus.x, f.pos.z - focus.z) < 18) return;
    const color = new THREE.Color(type === 'angkot' ? ['#1f7a3a', '#1f4e9b', '#d8a400', '#b3261e'][Math.floor(this.rnd() * 4)] : COLORS[Math.floor(this.rnd() * COLORS.length)]);
    this.cars.push({ type, f, color, v: f.q[0].v * 0.8, mood: 0.85 + this.rnd() * 0.3, wait: 0, ignore: 0, crash: null, half: HALF_LEN[type] });
  }

  // Mobil ditabrak: lepas dari jalur, meluncur dan berputar.
  knock(c, vx, vz, power) {
    c.crash ??= { vx: 0, vz: 0, spin: 0, t: 0 };
    c.crash.vx += vx; c.crash.vz += vz;
    c.crash.spin += (this.rnd() - 0.5) * Math.min(9, power * 0.35);
    c.crash.t = 0;
    c.v = 0;
  }

  // obstacles: [{x,y,z}] = pemain, rival, polisi
  update(dt, focus, camera, obstacles) {
    this.frustum.setFromProjectionMatrix(this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const want = this.enabled ? this.target : 0;
    if (this.cars.length < want) {
      const initial = this.cars.length < want * 0.3;
      for (let i = 0; i < (initial ? 10 : 2) && this.cars.length < want; i++) this.spawn(focus, camera, initial);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i], p = c.f.pos;
      const far = Math.hypot(p.x - focus.x, p.z - focus.z);
      if (far > 500 || (c.crash && c.crash.t > 14 && far > 60)) { this.cars.splice(i, 1); continue; }
      if (c.crash) {
        const k = c.crash; k.t += dt;
        p.x += k.vx * dt; p.z += k.vz * dt;
        const hit = this.col.resolve(p.x, p.z, 1.2, p.y);
        if (hit) { p.x = hit.x; p.z = hit.z; k.vx *= -0.3; k.vz *= -0.3; }
        const g = gridH(this.grid, p.x, p.z);
        p.y += (Math.max(g, -0.3) - p.y) * Math.min(1, dt * 8);
        const damp = Math.exp(-1.9 * dt); k.vx *= damp; k.vz *= damp; k.spin *= damp;
        c.f.heading += k.spin * dt;
        continue;
      }
      let target = Math.min(c.f.q[0].v * c.mood, c.f.limit());
      const hx = Math.sin(c.f.heading), hz = Math.cos(c.f.heading);
      if (c.ignore > 0) c.ignore -= dt;
      else {
        const see = (o, half) => {
          const dx = o.x - p.x, dz = o.z - p.z, fwd = dx * hx + dz * hz;
          if (fwd <= 0 || fwd > 9 + c.v * 1.3 || Math.abs(o.y - p.y) > 3) return;
          if (Math.abs(dx * -hz + dz * hx) > 2.2) return;
          target = Math.min(target, Math.max(0, (fwd - c.half - half - 2.5) * 0.9));
        };
        for (const o of obstacles) see(o, 2.3);
        for (const d of this.cars) if (d !== c) see(d.f.pos, d.half);
      }
      c.v += clamp(target - c.v, -22 * dt, 4.5 * dt);
      // cegah macet total
      c.wait = c.v < 0.4 ? c.wait + dt : 0;
      if (c.wait > 6) { c.ignore = 2.5; c.wait = 0; }
      c.f.advance(c.v * dt, dt);
    }
    this.render(camera);
  }

  // Frustum culling + LOD: hanya mobil yang terlihat yang ditulis ke buffer instance.
  render(camera, lod = 85) {
    const n = {};
    for (const t of TYPES) n[t] = { hi: 0, lo: 0 };
    let near = 0, farN = 0;
    for (const c of this.cars) {
      const p = c.f.pos;
      this.sphere.center.set(p.x, p.y + 1.2, p.z); this.sphere.radius = 6;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      const d = camera.position.distanceTo(p);
      if (d > 650) continue;
      const set = this.meshes[c.type], o = this.o;
      o.position.copy(p); o.rotation.set(0, c.f.heading, 0);
      o.updateMatrix();
      if (d < lod) {
        const i = n[c.type].hi++;
        set.paint.setMatrixAt(i, o.matrix); set.detail.setMatrixAt(i, o.matrix); set.lights.setMatrixAt(i, o.matrix);
        set.paint.setColorAt(i, c.color);
        near++;
      } else {
        const i = n[c.type].lo++;
        set.lo.setMatrixAt(i, o.matrix); set.lo.setColorAt(i, c.color);
        farN++;
      }
    }
    for (const t of TYPES) {
      const set = this.meshes[t];
      for (const k of ['paint', 'detail', 'lights']) { set[k].count = n[t].hi; set[k].instanceMatrix.needsUpdate = true; }
      set.lo.count = n[t].lo; set.lo.instanceMatrix.needsUpdate = true;
      set.paint.instanceColor.needsUpdate = true; set.lo.instanceColor.needsUpdate = true;
    }
    this.stats = { total: this.cars.length, drawn: near + farN, near, far: farN };
  }
}
