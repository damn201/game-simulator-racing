// Tabrakan statis, objek hancur, dan puing fisik ber-instancing.
import * as THREE from 'three';

const CELL = 24;
const key = (x, z) => Math.floor(x / CELL) * 8192 + Math.floor(z / CELL);

export class Collision {
  constructor() { this.solid = new Map(); this.breakable = new Map(); this.all = []; }

  _add(map, o, ext) {
    for (let x = Math.floor((o.x - ext) / CELL); x <= Math.floor((o.x + ext) / CELL); x++)
      for (let z = Math.floor((o.z - ext) / CELL); z <= Math.floor((o.z + ext) / CELL); z++) {
        const k = x * 8192 + z;
        let a = map.get(k);
        if (!a) map.set(k, (a = []));
        a.push(o);
      }
  }
  circle(x, z, r, top = 1e9) { this._add(this.solid, { x, z, r, top }, r + 2); }
  box(x, z, hw, hd, rot = 0, top = 1e9) { this._add(this.solid, { x, z, hw, hd, rot, top }, Math.hypot(hw, hd) + 2); }

  // o: {x,y,z,r,type,colors[],pieces,size,onBreak,ranges[],top}
  destructible(o) {
    o.alive = true; o.r ??= 1; o.top ??= 3;
    this.all.push(o);
    this._add(this.breakable, o, o.r + 2);
    return o;
  }

  near(map, x, z) { return map.get(key(x, z)); }

  // Dorong lingkaran keluar dari penghalang. Kembalikan normal bila kena.
  resolve(x, z, r, y) {
    const arr = this.near(this.solid, x, z);
    let hit = null;
    if (!arr) return null;
    for (const o of arr) {
      if (y > o.top) continue;
      let nx = 0, nz = 0, pen = 0;
      if (o.r !== undefined) {
        const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz);
        if (d < o.r + r) { pen = o.r + r - d; nx = dx / (d || 1); nz = dz / (d || 1); }
      } else {
        const c = Math.cos(o.rot), s = Math.sin(o.rot);
        const dx = x - o.x, dz = z - o.z;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        const qx = Math.max(-o.hw, Math.min(o.hw, lx)), qz = Math.max(-o.hd, Math.min(o.hd, lz));
        let ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
        if (d === 0) {
          const px = o.hw - Math.abs(lx), pz = o.hd - Math.abs(lz);
          if (px < pz) { ex = Math.sign(lx) || 1; ez = 0; pen = px + r; } else { ex = 0; ez = Math.sign(lz) || 1; pen = pz + r; }
          d = 1;
        } else if (d < r) pen = r - d;
        if (pen > 0) { const ux = ex / d, uz = ez / d; nx = ux * c + uz * s; nz = -ux * s + uz * c; }
      }
      if (pen > 0) {
        x += nx * pen; z += nz * pen;
        hit = { nx, nz, x, z };
      }
    }
    return hit;
  }
}

// Hilangkan potongan geometri yang tergabung dalam batch.
export function hideRange(mesh, start, end) {
  const a = mesh.geometry.attributes.position;
  a.array.fill(0, start * 3, end * 3);
  a.addUpdateRange(start * 3, (end - start) * 3);
  a.needsUpdate = true;
}

export class Debris {
  constructor(scene, groundFn, max = 1400) {
    this.max = max; this.ground = groundFn; this.next = 0;
    const g = new THREE.BoxGeometry(1, 1, 1);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    this.mesh = new THREE.InstancedMesh(g, m, max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false; this.mesh.name = 'debris';
    this.p = Array.from({ length: max }, () => ({ live: 0 }));
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, zero);
    this.o = new THREE.Object3D();
    this.active = new Set();
    scene.add(this.mesh);
  }

  spawn(x, y, z, sx, sy, sz, vx, vy, vz, color) {
    const i = this.next; this.next = (this.next + 1) % this.max;
    Object.assign(this.p[i], {
      live: 9 + Math.random() * 6, x, y, z, sx, sy, sz, vx, vy, vz,
      rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
      wx: (Math.random() - 0.5) * 12, wy: (Math.random() - 0.5) * 12, wz: (Math.random() - 0.5) * 12,
    });
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor.needsUpdate = true;
    this.active.add(i);
  }

  // Ledakkan objek menjadi puing; (cvx,cvz) = kecepatan mobil.
  burst(o, cvx, cvz) {
    const n = o.pieces ?? 14, [sx, sy, sz] = o.size ?? [1.2, 0.12, 0.25];
    for (let i = 0; i < n; i++) {
      const col = o.colors[i % o.colors.length];
      const k = 0.5 + Math.random();
      const spread = Math.min(o.r, 4);
      this.spawn(
        o.x + (Math.random() - 0.5) * spread * 1.6, o.y + 0.3 + Math.random() * o.top, o.z + (Math.random() - 0.5) * spread * 1.6,
        sx * k, sy, sz * k,
        cvx * (0.35 + Math.random() * 0.5) + (Math.random() - 0.5) * 9,
        2.5 + Math.random() * 8,
        cvz * (0.35 + Math.random() * 0.5) + (Math.random() - 0.5) * 9,
        col,
      );
    }
  }

  update(dt) {
    if (!this.active.size) return;
    const o = this.o;
    for (const i of this.active) {
      const p = this.p[i];
      p.live -= dt;
      p.vy -= 18 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const g = this.ground(p.x, p.z) + p.sy / 2;
      if (p.y < g) {
        p.y = g;
        p.vy = Math.abs(p.vy) > 2.5 ? -p.vy * 0.3 : 0;
        const f = Math.exp(-5 * dt);
        p.vx *= f; p.vz *= f; p.wx *= f; p.wz *= f; p.wy *= f;
        p.rx += (0 - p.rx) * Math.min(1, dt * 6); p.rz += (0 - p.rz) * Math.min(1, dt * 6);
      }
      p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt;
      const s = Math.min(1, Math.max(0, p.live));
      o.position.set(p.x, p.y, p.z); o.rotation.set(p.rx, p.ry, p.rz); o.scale.set(p.sx * s, p.sy * s, p.sz * s);
      o.updateMatrix(); this.mesh.setMatrixAt(i, o.matrix);
      if (p.live <= 0) { this.active.delete(i); }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
