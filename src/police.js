// Polisi: patroli, tingkat buronan (bintang), pengejaran A*, tertangkap, dan lolos.
import * as THREE from 'three';
import { buildPoliceCar } from './vehicles.js';
import { PathFollower } from './traffic.js';
import { Vehicle } from './physics.js';
import { mulberry32, clamp } from './util.js';

const STAR_AT = [30, 100, 220];
const TOP = [0, 40, 50, 60]; // m/s per bintang

export class Police {
  constructor(scene, graph, grid, col, events) {
    this.scene = scene; this.graph = graph; this.grid = grid; this.col = col;
    this.events = events; // {wanted(stars), busted(), escaped(stars), smash(obj, vel)}
    this.rnd = mulberry32(911);
    this.enabled = true;
    this.units = Array.from({ length: 5 }, () => {
      const model = buildPoliceCar();
      model.group.visible = false; scene.add(model.group);
      return { model, mode: 'off', f: null, veh: null };
    });
    this.reset();
  }

  reset() {
    this.heat = 0; this.stars = 0; this.bust = 0; this.evade = 0; this.cool = 0; this.age = 0;
    for (const u of this.units) { u.mode = 'off'; u.model.group.visible = false; }
  }

  crime(points) {
    if (!this.enabled || this.cool > 0) return;
    this.heat += points;
    const s = STAR_AT.filter((v) => this.heat >= v).length;
    if (s > this.stars) { this.stars = s; this.evade = 0; this.age = 0; this.events.wanted(s); }
  }

  chasers() { return this.units.filter((u) => u.mode === 'chase'); }

  makeVehicle() {
    return new Vehicle({
      grid: this.grid, col: this.col,
      onBreak: (d, vel) => this.events.smash(d, vel),
      onHit: () => {}, onLand: () => {},
      onSplash: () => {},
    });
  }

  // Titik jalan di sekitar pemain, di luar pandangan bila bisa.
  spawnNode(target, rmin, rmax) {
    const fx = Math.sin(target.heading), fz = Math.cos(target.heading);
    let best = -1, bs = -1e9;
    for (let i = 0; i < 80; i++) {
      const id = Math.floor(this.rnd() * this.graph.nodes.length), n = this.graph.nodes[id];
      const dx = n.x - target.pos.x, dz = n.z - target.pos.z, d = Math.hypot(dx, dz);
      if (d < rmin || d > rmax || Math.abs(n.y - target.pos.y) > 30 || this.graph.roads[n.road].def.noTraffic) continue;
      const score = -(dx * fx + dz * fz) / d - d / 600; // lebih suka dari belakang
      if (score > bs) { bs = score; best = id; }
    }
    return best;
  }

  startChase(u, target, node) {
    u.veh ??= this.makeVehicle();
    if (node !== undefined) {
      const n = this.graph.nodes[node];
      u.veh.place(n.x, n.z, Math.atan2(target.pos.x - n.x, target.pos.z - n.z));
      u.veh.speed = 0;
    } else {
      u.veh.place(u.f.pos.x, u.f.pos.z, u.f.heading);
      u.veh.vel.set(Math.sin(u.f.heading) * u.v, 0, Math.cos(u.f.heading) * u.v);
    }
    u.mode = 'chase'; u.path = []; u.think = 0; u.stuck = 0; u.back = 0; u.fails = 0;
    u.model.group.visible = true;
  }

  // Pertahankan 1-2 mobil patroli di sekitar pemain.
  managePatrols(player) {
    let n = 0;
    for (const u of this.units) {
      if (u.mode !== 'patrol') continue;
      if (Math.hypot(u.f.pos.x - player.pos.x, u.f.pos.z - player.pos.z) > 520) { u.mode = 'off'; u.model.group.visible = false; } else n++;
    }
    if (n >= 2 || this.stars) return;
    const u = this.units.find((x) => x.mode === 'off');
    const node = this.spawnNode(player, 150, 420);
    if (!u || node < 0) return;
    u.mode = 'patrol'; u.f = new PathFollower(this.graph, this.rnd, node, this.rnd() < 0.5 ? 1 : -1); u.v = 12;
    u.model.group.visible = true;
  }

  update(dt, t, player, camera) {
    if (this.cool > 0) this.cool -= dt;
    if (!this.enabled) { if (this.units.some((u) => u.mode !== 'off')) this.reset(); return; }
    this.managePatrols(player);
    const pspeed = Math.hypot(player.vel.x, player.vel.z);

    if (this.stars) {
      const want = this.stars + 1;
      let active = this.chasers().length;
      for (const u of this.units) {
        if (active >= want) break;
        if (u.mode === 'patrol' && Math.hypot(u.f.pos.x - player.pos.x, u.f.pos.z - player.pos.z) < 260) { this.startChase(u, player); active++; }
      }
      this.spawnT = (this.spawnT ?? 0) - dt;
      this.age += dt;
      // bala bantuan hanya datang selama pemain masih terlihat
      if (active < want && this.spawnT <= 0 && (this.age < 12 || (this.nearest ?? 1e9) < 130)) {
        this.spawnT = 2.5;
        const u = this.units.find((x) => x.mode === 'off');
        const node = this.spawnNode(player, 90, 220);
        if (u && node >= 0) this.startChase(u, player, node);
      }
    }

    let nearest = 1e9;
    for (const u of this.units) {
      if (u.mode === 'off') continue;
      let pos, heading, pitch = 0, roll = 0;
      if (u.mode === 'patrol') {
        const near = Math.hypot(u.f.pos.x - player.pos.x, u.f.pos.z - player.pos.z);
        const target = near < 7 ? 0 : Math.min(u.f.q[0].v, u.f.limit());
        u.v += clamp(target - u.v, -20 * dt, 4 * dt);
        u.f.advance(u.v * dt, dt);
        pos = u.f.pos; heading = u.f.heading;
        // ngebut di depan patroli
        if (near < 45 && pspeed * 3.6 > 140) this.crime(60 * dt);
      } else {
        this.drive(u, dt, player);
        if (u.mode !== 'chase') continue;
        pos = u.veh.pos; heading = u.veh.heading; pitch = u.veh.pitch; roll = u.veh.roll;
        nearest = Math.min(nearest, Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z));
      }
      const g = u.model.group;
      g.position.copy(pos);
      g.rotation.set(-pitch, heading, roll, 'YXZ');
      const d = camera.position.distanceTo(pos);
      u.model.hi.visible = d < 90; u.model.lo.visible = d >= 90;
      u.model.flash(t + g.id, u.mode === 'chase');
      this.bump(u, player, dt);
    }
    this.nearest = nearest;

    // tertangkap / lolos
    if (this.stars) {
      if (nearest < 8 && pspeed < 4) this.bust += dt / 3; else this.bust = Math.max(0, this.bust - dt / 2);
      if (nearest > 170 && this.age > 10) this.evade += dt / 10; else this.evade = Math.max(0, this.evade - dt / 4);
      if (this.bust >= 1) { this.reset(); this.cool = 8; this.events.busted(); }
      else if (this.evade >= 1) { const s = this.stars; this.reset(); this.cool = 6; this.events.escaped(s); }
    } else {
      this.heat = Math.max(0, this.heat - dt * 1.2); this.bust = this.evade = 0;
    }
  }

  drive(u, dt, player) {
    const v = u.veh, dx = player.pos.x - v.pos.x, dz = player.pos.z - v.pos.z, dist = Math.hypot(dx, dz);
    u.think -= dt;
    if (u.think <= 0) {
      u.think = 0.7 + this.rnd() * 0.3;
      u.direct = dist < 30 || (dist < 70 && this.clear(v.pos, player.pos));
      if (!u.direct) u.path = this.graph.path(this.graph.nearest(v.pos.x, v.pos.z), this.graph.nearest(player.pos.x, player.pos.z));
    }
    let tx, tz, far = null;
    if (u.direct || !u.path.length) {
      const lead = clamp(dist / 60, 0, 0.6);
      tx = player.pos.x + player.vel.x * lead; tz = player.pos.z + player.vel.z * lead;
    } else {
      const N = this.graph.nodes;
      let k = 0, bd = 1e12;
      for (let i = 0; i < Math.min(u.path.length, 16); i++) { const n = N[u.path[i]], d = (n.x - v.pos.x) ** 2 + (n.z - v.pos.z) ** 2; if (d < bd) { bd = d; k = i; } }
      if (k) u.path.splice(0, k);
      const look = 2 + Math.floor(Math.abs(v.speed) * 0.1);
      const n = N[u.path[Math.min(look, u.path.length - 1)]];
      tx = n.x; tz = n.z;
      far = N[u.path[Math.min(look + 9, u.path.length - 1)]];
    }
    let da = Math.atan2(tx - v.pos.x, tz - v.pos.z) - v.heading;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    let bend = 0;
    if (far) { let b = Math.atan2(far.x - tx, far.z - tz) - Math.atan2(tx - v.pos.x, tz - v.pos.z); bend = Math.abs(Math.atan2(Math.sin(b), Math.cos(b))); }
    let want = TOP[this.stars] || 30;
    want = Math.min(want, 70 - Math.abs(da) * 45, 62 - bend * 30);
    const ps = Math.hypot(player.vel.x, player.vel.z);
    if (dist < 25) want = Math.min(want, ps + 7);
    want = Math.max(want, 9);
    // rem tepat waktu: kecepatan mendekat dibatasi jarak pengereman
    want = Math.min(want, ps + Math.sqrt(2 * 16 * Math.max(dist - 5, 0)) + 3);
    // sudah menempel: samakan kecepatan (tahan bila sasaran nyaris berhenti), jangan mendorong terus
    if (dist < 7.5) want = ps < 8 ? 0 : Math.max(0, ps - 1);
    const inp = { throttle: v.speed < want ? 1 : 0, brake: (want === 0 ? v.speed > 0.6 : v.speed > want + 4) ? 1 : 0, steer: clamp(-da * 2.6, -1, 1), hand: want === 0 ? 1 : 0, boost: dist > 120 && Math.abs(da) < 0.15 ? 1 : 0 };
    // macet: mundur, lalu pindah bila tetap macet
    if (u.back > 0) { u.back -= dt; inp.throttle = 0; inp.brake = 1; inp.steer = -inp.steer; }
    else if (want && Math.abs(v.speed) < 3 && dist > 12) { u.stuck += dt; if (u.stuck > 1.4) { u.stuck = 0; u.back = 1.1; u.fails++; } }
    else u.stuck = 0;
    v.update(dt, inp);
    if (dist > 420) { u.mode = 'off'; u.model.group.visible = false; return; }
    if (u.fails > 3) {
      const node = this.spawnNode(player, 100, 220);
      if (node >= 0) this.startChase(u, player, node);
    }
  }

  // Garis lurus aman? (tanpa penghalang padat atau beda tinggi curam)
  clear(a, b) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4);
    for (let i = 1; i < n; i++) {
      const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n;
      if (this.col.resolve(x, z, 1.2, a.y)) return false;
    }
    return Math.abs(a.y - b.y) < 6;
  }

  // Tabrakan polisi <-> pemain dan antarpolisi.
  bump(u, player, dt) {
    const pos = u.mode === 'chase' ? u.veh.pos : u.f.pos;
    const dx = player.pos.x - pos.x, dz = player.pos.z - pos.z, d = Math.hypot(dx, dz);
    if (d < 3 && Math.abs(player.pos.y - pos.y) < 2) {
      const nx = dx / (d || 1), nz = dz / (d || 1), push = 3 - d;
      const uv = u.mode === 'chase' ? u.veh.vel : { x: Math.sin(u.f.heading) * u.v, z: Math.cos(u.f.heading) * u.v };
      const rel = (uv.x - player.vel.x) * nx + (uv.z - player.vel.z) * nz;
      player.pos.x += nx * push * 0.6; player.pos.z += nz * push * 0.6;
      if (u.mode === 'chase') { u.veh.pos.x -= nx * push * 0.4; u.veh.pos.z -= nz * push * 0.4; }
      if (rel > 0) {
        player.vel.x += nx * rel * 0.45; player.vel.z += nz * rel * 0.45;
        if (u.mode === 'chase') { u.veh.vel.x -= nx * rel * 0.5; u.veh.vel.z -= nz * rel * 0.5; }
        if (rel > 6) { this.events.bump(rel); if (u.mode === 'patrol') this.crime(45); else this.crime(rel * 0.5 * (Math.hypot(player.vel.x, player.vel.z) > 8 ? 1 : 0)); }
        if (rel > 6 && u.mode === 'patrol') this.startChase(u, player);
      }
    }
    if (u.mode !== 'chase') return;
    for (const o of this.units) {
      if (o === u || o.mode !== 'chase') continue;
      const ox = u.veh.pos.x - o.veh.pos.x, oz = u.veh.pos.z - o.veh.pos.z, od = Math.hypot(ox, oz);
      if (od < 3.2) { u.veh.pos.x += ox / (od || 1) * (3.2 - od) * 0.5; u.veh.pos.z += oz / (od || 1) * (3.2 - od) * 0.5; }
    }
  }

  positions() { return this.units.filter((u) => u.mode !== 'off').map((u) => ({ p: u.mode === 'chase' ? u.veh.pos : u.f.pos, chase: u.mode === 'chase' })); }
}
