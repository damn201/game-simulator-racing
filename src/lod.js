// Manajer LOD + distance culling + frustum culling, dengan statistik.
import * as THREE from 'three';

export class CullingManager {
  constructor() {
    this.lod = [];     // {levels:[apply...], center, radius, dist:[d1,d2], cur}
    this.far = [];     // {obj, center, radius, max}
    this.enabled = true;
    this.frustum = new THREE.Frustum();
    this.m = new THREE.Matrix4();
    this.stats = { chunks: 0, inView: 0, levels: [0, 0, 0, 0] };
  }

  // Objek disembunyikan bila lebih jauh dari max meter.
  addFar(obj, max, sphere) {
    const s = sphere ?? obj.boundingSphere ?? (obj.geometry.boundingSphere || (obj.geometry.computeBoundingSphere(), obj.geometry.boundingSphere));
    this.far.push({ obj, center: s.center, radius: s.radius, max });
  }

  // setLevel(i) dipanggil saat tingkat detail berubah; dist = batas antar tingkat.
  addLOD(center, radius, dist, setLevel) {
    this.lod.push({ center, radius, dist, setLevel, cur: -1 });
  }

  update(camera, factor = 1, detailDist = 1) {
    const p = camera.position;
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let chunks = 0, inView = 0;
    const levels = [0, 0, 0, 0], sphere = new THREE.Sphere();
    const count = (c, r, shown) => {
      chunks++;
      sphere.center.copy(c); sphere.radius = r;
      if (shown && this.frustum.intersectsSphere(sphere)) inView++;
    };
    for (const e of this.lod) {
      const d = Math.max(0, Math.hypot(e.center.x - p.x, e.center.z - p.z) - e.radius);
      let level = 0;
      if (this.enabled) while (level < e.dist.length && d > e.dist[level] * factor) level++;
      if (level !== e.cur) { e.cur = level; e.setLevel(level); }
      levels[Math.min(level, 3)]++;
      count(e.center, e.radius, true);
    }
    for (const e of this.far) {
      const d = Math.hypot(e.center.x - p.x, e.center.z - p.z) - e.radius;
      e.obj.visible = !this.enabled || d < e.max * detailDist;
      count(e.center, e.radius, e.obj.visible);
    }
    this.stats.chunks = chunks; this.stats.inView = inView; this.stats.levels = levels;
  }
}

// Pecah daftar instance menjadi petak agar frustum culling bekerja per petak.
export function chunked(items, getXZ, cell = 300) {
  const map = new Map();
  items.forEach((it, i) => {
    const [x, z] = getXZ(it);
    const k = Math.floor(x / cell) + ':' + Math.floor(z / cell);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push([it, i]);
  });
  return [...map.values()];
}
