// Fisika arcade: akselerasi, drift, nitro, lompatan, tabrakan.
import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { surfaceAt } from './terrain.js';
import { WORLD } from './layout.js';

const OFFS = [1.55, 0, -1.55];

export class Vehicle {
  constructor(world) {
    this.world = world; // {grid, col, onBreak, onHit, onSplash}
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.heading = 0; this.vy = 0; this.pitch = 0; this.roll = 0; this.steer = 0;
    this.speed = 0; this.slip = 0; this.boost = 1; this.boosting = false; this.air = 0;
    this.surface = { label: '', type: 'asphalt', grip: 1 };
    this.safe = new THREE.Vector3(); this.safeHeading = 0; this.safeT = 0; this.stuck = 0;
  }

  place(x, z, heading) {
    this.heading = heading;
    const s = surfaceAt(this.world.grid, x, z);
    this.pos.set(x, s.y, z); this.vel.set(0, 0, 0); this.vy = 0; this.speed = 0; this.pitch = this.roll = 0;
    this.safe.copy(this.pos); this.safeHeading = heading;
  }

  update(dt, inp) {
    const { grid, col } = this.world;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx; // kanan
    let vf = this.vel.x * fx + this.vel.z * fz;
    let vl = this.vel.x * rx + this.vel.z * rz;
    const s = surfaceAt(grid, this.pos.x, this.pos.z);
    this.surface = s;
    const grounded = this.air <= 0.05;

    this.boosting = !!(inp.boost && this.boost > 0.02 && inp.throttle > 0);
    this.boost = clamp(this.boost + dt * (this.boosting ? -0.28 : 0.05 + (Math.abs(this.slip) > 5 ? 0.18 : 0)), 0, 1);

    if (grounded) {
      const top = (s.road ? (s.type === 'dirt' ? 52 : 72) : s.type === 'sand' ? 36 : 44) * (this.boosting ? 1.22 : 1);
      let acc = 0;
      if (inp.throttle > 0) acc = vf < -1 ? 30 : 19 * (s.road ? 1 : 0.8) * Math.max(0, 1 - Math.pow(Math.max(vf, 0) / top, 2.2)) + (this.boosting ? 14 : 0);
      if (inp.brake > 0) acc = vf > 0.8 ? -34 * s.grip : -(vf > -14 ? 9 : 0);
      vf += acc * dt;
      // hambatan gulir
      vf -= vf * (inp.throttle || inp.brake ? 0.02 : 0.3) * dt;
      if (vf > top) vf -= (vf - top) * 1.2 * dt;
      // gravitasi di tanjakan
      const e = 2;
      const hf = surfaceAt(grid, this.pos.x + fx * e, this.pos.z + fz * e).y, hb = surfaceAt(grid, this.pos.x - fx * e, this.pos.z - fz * e).y;
      vf -= clamp((hf - hb) / (2 * e), -0.8, 0.8) * 9.8 * 0.75 * dt;
      if (inp.hand) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);
      // cengkeraman samping
      const grip = (inp.hand ? 1.6 : 8.5) * s.grip;
      vl *= Math.exp(-grip * dt);
    }

    this.steer = lerp(this.steer, inp.steer, 1 - Math.exp(-dt * (inp.steer ? 7 : 11)));
    const av = Math.abs(vf);
    let yaw = this.steer * clamp(av / 9, 0, 1) * lerp(2.35, 0.78, clamp((av - 8) / 58, 0, 1)) * (inp.hand ? 1.55 : 1);
    if (vf < 0) yaw = -yaw;
    if (grounded) this.heading -= yaw * dt; // steer +1 = kanan

    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    if (grounded) {
      // sebagian kecepatan tetap pada arah lama -> drift
      const ox = fx * vf + rx * vl, oz = fz * vf + rz * vl;
      const nvf = ox * nfx + oz * nfz, nvl = ox * -nfz + oz * nfx;
      const keep = Math.exp(-(inp.hand ? 1.2 : 9) * s.grip * dt);
      const f = nvf + (Math.abs(nvl) * (1 - keep) * 0.35) * Math.sign(nvf || 1);
      this.vel.set(nfx * f - nfz * nvl * keep, 0, nfz * f + nfx * nvl * keep);
      this.slip = nvl;
    }
    this.speed = this.vel.x * nfx + this.vel.z * nfz;

    // gerak + tabrakan, dipecah agar tidak menembus
    const dist = Math.hypot(this.vel.x, this.vel.z) * dt;
    const n = Math.max(1, Math.ceil(dist / 0.6));
    for (let i = 0; i < n; i++) {
      const px = this.pos.x, pz = this.pos.z;
      this.pos.x += this.vel.x * dt / n; this.pos.z += this.vel.z * dt / n;
      // tebing terlalu curam
      const h1 = surfaceAt(grid, this.pos.x + nfx * 2 * Math.sign(this.speed || 1), this.pos.z + nfz * 2 * Math.sign(this.speed || 1));
      if (grounded && !h1.road && h1.y - this.pos.y > 2.3) {
        this.pos.x = px; this.pos.z = pz;
        this.world.onHit?.(Math.abs(this.speed));
        this.vel.multiplyScalar(-0.25);
        break;
      }
      this.collide(col);
    }
    this.pos.x = clamp(this.pos.x, WORLD.minX + 30, WORLD.maxX - 30);
    this.pos.z = clamp(this.pos.z, WORLD.minZ + 30, WORLD.maxZ - 30);

    // vertikal
    const g = surfaceAt(grid, this.pos.x, this.pos.z);
    this.vy -= 22 * dt;
    let y = this.pos.y + this.vy * dt;
    if (y <= g.y + 0.02) {
      if (this.air > 0.35) this.world.onLand?.(this.air);
      const climb = clamp((g.y - this.pos.y) / Math.max(dt, 1e-3), -18, 22);
      this.vy = climb; y = g.y; this.air = 0;
    } else this.air += dt;
    this.pos.y = y;

    // kemiringan bodi mengikuti medan
    const q = (dx, dz) => surfaceAt(grid, this.pos.x + dx, this.pos.z + dz).y;
    const tp = this.air > 0.1 ? clamp(this.vy * 0.015, -0.25, 0.25) : Math.atan2(q(nfx * 1.5, nfz * 1.5) - q(-nfx * 1.5, -nfz * 1.5), 3);
    const tr = this.air > 0.1 ? 0 : Math.atan2(q(-nfz, nfx) - q(nfz, -nfx), 2);
    const k = 1 - Math.exp(-dt * 10);
    this.pitch = lerp(this.pitch, clamp(tp, -0.6, 0.6), k);
    this.roll = lerp(this.roll, clamp(tr, -0.5, 0.5), k);

    // titik aman & tercebur
    this.safeT += dt;
    if (this.safeT > 1 && g.road) { this.safeT = 0; this.safe.copy(this.pos); this.safeHeading = this.heading; }
    if (this.pos.y < -1.0) {
      this.world.onSplash?.(this.pos);
      this.place(this.safe.x, this.safe.z, this.safeHeading);
    }
  }

  collide(col) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    for (const o of OFFS) {
      const cx = this.pos.x + fx * o, cz = this.pos.z + fz * o;
      const arr = col.near(col.breakable, cx, cz);
      if (arr) for (const d of arr) {
        if (!d.alive || this.pos.y > d.y + d.top || this.pos.y < d.y - 3) continue;
        const dx = cx - d.x, dz = cz - d.z, dist = Math.hypot(dx, dz);
        if (dist > d.r + 1.0) continue;
        const sp = Math.hypot(this.vel.x, this.vel.z);
        if (sp > 3.5) this.world.onBreak(d, this.vel);
        else { const pen = d.r + 1.0 - dist; this.pos.x += dx / (dist || 1) * pen; this.pos.z += dz / (dist || 1) * pen; this.vel.multiplyScalar(0.8); }
      }
      const hit = col.resolve(cx, cz, 1.02, this.pos.y);
      if (hit) {
        const px = hit.x - cx, pz = hit.z - cz;
        this.pos.x += px; this.pos.z += pz;
        const l = Math.hypot(px, pz) || 1, nx = px / l, nz = pz / l;
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn < 0) {
          this.world.onHit?.(-vn);
          this.vel.x -= nx * vn * 1.25; this.vel.z -= nz * vn * 1.25;
          this.vel.multiplyScalar(1 - clamp(-vn / 90, 0, 0.5));
          this.heading += clamp((o * (fx * nz - fz * nx)) * -vn * 0.004, -0.12, 0.12);
        }
      }
    }
  }
}
