// Raster hunian 3 m: mencegah bangunan dan tanaman menimpa jalan, sungai, air, atau sesamanya.
import { WORLD, ROADS, RIVERS, seaDist } from './layout.js';

export const OCC = { ROAD: 1, WATER: 2, BUILDING: 3, RESERVED: 4 };

export class Occupancy {
  constructor(cell = 3) {
    this.cell = cell;
    this.nx = Math.ceil((WORLD.maxX - WORLD.minX) / cell);
    this.nz = Math.ceil((WORLD.maxZ - WORLD.minZ) / cell);
    this.d = new Uint8Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++)
      if (seaDist(WORLD.minX + (i + 0.5) * cell, WORLD.minZ + (j + 0.5) * cell) < 4) this.d[j * this.nx + i] = OCC.WATER;
    for (const r of RIVERS) for (let i = 0; i < r.length - 1; i++) {
      const [ax, az] = r[i], [bx, bz] = r[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
      for (let k = 0; k <= n; k++) this.disc(ax + (bx - ax) * k / n, az + (bz - az) * k / n, 17, OCC.WATER);
    }
    for (const road of ROADS) for (const p of road.pts) this.disc(p.x, p.z, road.w / 2 + 1.4, OCC.ROAD);
  }

  at(x, z) {
    const i = Math.floor((x - WORLD.minX) / this.cell), j = Math.floor((z - WORLD.minZ) / this.cell);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? OCC.RESERVED : this.d[j * this.nx + i];
  }

  disc(x, z, r, v = OCC.RESERVED) {
    const c = this.cell;
    for (let j = Math.floor((z - r - WORLD.minZ) / c); j <= (z + r - WORLD.minZ) / c; j++)
      for (let i = Math.floor((x - r - WORLD.minX) / c); i <= (x + r - WORLD.minX) / c; i++)
        if (i >= 0 && j >= 0 && i < this.nx && j < this.nz && Math.hypot(WORLD.minX + (i + 0.5) * c - x, WORLD.minZ + (j + 0.5) * c - z) <= r)
          this.d[j * this.nx + i] ||= v;
  }

  // Titik-titik pada persegi berputar (depan = +z lokal).
  *rect(x, z, hw, hd, rot) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const nx = Math.max(1, Math.ceil((hw * 2) / (this.cell * 0.85))), nz = Math.max(1, Math.ceil((hd * 2) / (this.cell * 0.85)));
    for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) {
      const lx = -hw + (hw * 2 * a) / nx, lz = -hd + (hd * 2 * b) / nz;
      yield [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
    }
  }

  free(x, z, hw, hd, rot = 0) {
    for (const [px, pz] of this.rect(x, z, hw, hd, rot)) if (this.at(px, pz)) return false;
    return true;
  }

  mark(x, z, hw, hd, rot = 0, v = OCC.BUILDING) {
    for (const [px, pz] of this.rect(x, z, hw, hd, rot)) {
      const i = Math.floor((px - WORLD.minX) / this.cell), j = Math.floor((pz - WORLD.minZ) / this.cell);
      if (i >= 0 && j >= 0 && i < this.nx && j < this.nz) this.d[j * this.nx + i] ||= v;
    }
  }

  // Pesan tempat bila kosong.
  claim(x, z, hw, hd, rot = 0) {
    if (!this.free(x, z, hw, hd, rot)) return false;
    this.mark(x, z, hw, hd, rot);
    return true;
  }
}
