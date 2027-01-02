// Vegetasi: pohon space colonization, pinus, palem, semak, rumput, padi. Semua di-instancing.
import * as THREE from 'three';
import { mulberry32, GeoBuilder, C, fbm, smooth } from './util.js';
import { leafTexture } from './textures.js';
import { WORLD, LAND, nearestRoad, riverDist, seaDist, landUse, paddyLevel } from './layout.js';
import { gridH, uniforms } from './terrain.js';
import { snowPatch } from './season.js';

// Angin + musim + translucency (cahaya tembus / subsurface) untuk semua tumbuhan.
// kind: 'broad' (gugur & berbunga), 'ever' (hijau abadi), 'grass', 'wood'
export const wind = (mat, amp, translucency = 0, kind = 'ever') => {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uTime: uniforms.uTime, uSunDirV: uniforms.uSunDirV, uSunTrans: uniforms.uSunTrans,
      uSnow: uniforms.uSnow, uAutumn: uniforms.uAutumn, uSpring: uniforms.uSpring, uDry: uniforms.uDry,
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; varying float vSeed; varying float vUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz;
#else
  vec3 ip = vec3(0.0);
#endif
  vSeed = fract(sin(dot(floor(ip.xz), vec2(12.9898,78.233)))*43758.5453);
  vUp = normalize(objectNormal).y;
  float sway = max(position.y,0.0)*${amp.toFixed(4)};
  transformed.x += sin(uTime*1.7 + ip.x*0.13 + position.y*0.6)*sway;
  transformed.z += cos(uTime*1.3 + ip.z*0.11 + position.x*0.8)*sway*0.7;`);
    const season = kind === 'wood' ? '' : kind === 'broad' ? `
  vec3 fall_ = vSeed < 0.35 ? vec3(0.95,0.55,0.03) : vSeed < 0.72 ? vec3(0.85,0.2,0.015) : vec3(0.5,0.045,0.012);
  diffuseColor.rgb = mix(diffuseColor.rgb, fall_*lum_*6.5, uAutumn*0.94);
  if(vSeed > 0.8) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0,0.36,0.52)*lum_*7.5, uSpring);
  diffuseColor.rgb = mix(diffuseColor.rgb, lum_*vec3(1.7,1.35,0.6), uDry*0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, lum_*vec3(1.15,0.85,0.65), uSnow*0.85);` : `
  diffuseColor.rgb = mix(diffuseColor.rgb, lum_*vec3(1.9,1.45,0.55), clamp(uDry*0.6 + uAutumn*0.5, 0.0, 1.0)*${kind === 'grass' ? '0.9' : '0.15'});`;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirV, uSunTrans; uniform float uSnow, uAutumn, uSpring, uDry; varying float vSeed; varying float vUp;')
      .replace('#include <alphatest_fragment>', `#ifdef USE_MAP
  { vec2 tx_ = vMapUv*256.0; vec2 ddx_ = dFdx(tx_), ddy_ = dFdy(tx_);
    diffuseColor.a *= 1.0 + max(0.0, 0.5*log2(max(dot(ddx_,ddx_), dot(ddy_,ddy_))))*0.35; }
#endif
#include <alphatest_fragment>`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  float lum_ = dot(diffuseColor.rgb, vec3(0.3,0.6,0.1));${season}
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62,0.68,0.8), uSnow*smoothstep(0.1,0.85,vUp)*${kind === 'wood' ? '0.6' : '0.85'});`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
${translucency ? `  float back = pow(max(dot(-normalize(vViewPosition), uSunDirV), 0.0), 3.0);
  float wrap = max(dot(-normal, uSunDirV), 0.0);
  totalEmissiveRadiance += diffuseColor.rgb * uSunTrans * vec3(1.0,0.98,0.55) * (back*${translucency.toFixed(2)} + wrap*0.22 + 0.04);` : ''}`);
  };
  mat.customProgramCacheKey = () => `wind${amp}_${translucency}_${kind}`;
  return mat;
};

// ---------- Space colonization ----------
function colonize(seed, { attractors, radius, height, trunk, step, influence, kill }) {
  const rnd = mulberry32(seed);
  const pts = [];
  while (pts.length < attractors) {
    const x = rnd() * 2 - 1, y = rnd() * 2 - 1, z = rnd() * 2 - 1;
    if (x * x + y * y + z * z > 1) continue;
    pts.push(new THREE.Vector3(x * radius, trunk + height / 2 + y * height / 2, z * radius));
  }
  const nodes = [{ p: new THREE.Vector3(), parent: -1, kids: 0 }];
  while (nodes[nodes.length - 1].p.y < trunk) {
    const last = nodes.length - 1;
    nodes.push({ p: nodes[last].p.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.1, step, (rnd() - 0.5) * 0.1)), parent: last, kids: 0 });
    nodes[last].kids++;
  }
  let alive = pts.slice();
  const d = new THREE.Vector3();
  for (let it = 0; it < 90 && alive.length; it++) {
    const grow = new Map();
    for (const a of alive) {
      let best = -1, bd = influence;
      for (let i = 0; i < nodes.length; i++) {
        const dist = nodes[i].p.distanceTo(a);
        if (dist < bd) { bd = dist; best = i; }
      }
      if (best >= 0) {
        if (!grow.has(best)) grow.set(best, new THREE.Vector3());
        grow.get(best).add(d.copy(a).sub(nodes[best].p).normalize());
      }
    }
    if (!grow.size) break;
    let added = 0;
    for (const [i, dir] of grow) {
      dir.y += 0.15;
      const p = nodes[i].p.clone().addScaledVector(dir.normalize(), step);
      if (nodes.some((n) => n.p.distanceToSquared(p) < step * step * 0.2)) continue;
      nodes.push({ p, parent: i, kids: 0 }); nodes[i].kids++; added++;
    }
    if (!added) break;
    alive = alive.filter((a) => !nodes.some((n) => n.p.distanceTo(a) < kill));
  }
  // radius cabang: model pipa
  const acc = nodes.map(() => 0);
  for (let i = nodes.length - 1; i > 0; i--) {
    if (!nodes[i].kids) acc[i] += 1;
    acc[nodes[i].parent] += acc[i];
  }
  return { nodes, rad: acc.map((a) => 0.035 * Math.pow(a, 0.5) + 0.015) };
}

function tube(b, p0, p1, r0, r1, seg, col) {
  const d = new THREE.Vector3().subVectors(p1, p0).normalize();
  const a = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const s = new THREE.Vector3().crossVectors(d, a).normalize(), t = new THREE.Vector3().crossVectors(d, s);
  const ring = (p, r, i) => {
    const g = (i / seg) * Math.PI * 2;
    return [p.x + (s.x * Math.cos(g) + t.x * Math.sin(g)) * r, p.y + (s.y * Math.cos(g) + t.y * Math.sin(g)) * r, p.z + (s.z * Math.cos(g) + t.z * Math.sin(g)) * r];
  };
  for (let i = 0; i < seg; i++)
    b.quad(ring(p0, r0, i), ring(p0, r0, i + 1), ring(p1, r1, i + 1), ring(p1, r1, i), [i / seg, p0.y, (i + 1) / seg, p1.y], col);
}

function card(b, x, y, z, w, h, yaw, pitch, col, nrm) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rx = cy * w / 2, rz = -sy * w / 2;
  const ux = sy * sp * h / 2, uy = cp * h / 2, uz = cy * sp * h / 2;
  const before = b.count;
  b.quad([x - rx - ux, y - uy, z - rz - uz], [x + rx - ux, y - uy, z + rz - uz], [x + rx + ux, y + uy, z + rz + uz], [x - rx + ux, y + uy, z - rz + uz], [0, 0, 1, 1], col);
  if (nrm) { // normal mengembang agar tajuk terasa bervolume
    for (let i = before; i < b.count; i++) {
      const nx = b.p[i * 3] - nrm[0], ny = b.p[i * 3 + 1] - nrm[1] + 0.6, nz = b.p[i * 3 + 2] - nrm[2], l = Math.hypot(nx, ny, nz) || 1;
      b.n[i * 3] = nx / l; b.n[i * 3 + 1] = ny / l; b.n[i * 3 + 2] = nz / l;
    }
  }
}

function broadleaf(seed) {
  const rnd = mulberry32(seed * 7);
  const { nodes, rad } = colonize(seed, { attractors: 170, radius: 3.3, height: 4.6, trunk: 2.3, step: 0.55, influence: 3, kill: 0.85 });
  const wood = new GeoBuilder(), leaves = new GeoBuilder();
  const col = C('#6d5440');
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i], p = nodes[n.parent];
    if (rad[i] > 0.05) tube(wood, p.p, n.p, rad[n.parent] * (n.parent ? 1 : 1.25), rad[i], rad[i] > 0.14 ? 7 : 4, col);
  }
  const center = [0, 4.6, 0];
  let k = 0;
  for (let i = 1; i < nodes.length; i++) {
    if (nodes[i].kids > 1 || rad[i] > 0.1 || (nodes[i].kids && k++ % 2)) continue;
    const p = nodes[i].p;
    const g = 0.75 + rnd() * 0.35 + smooth(3, 7, p.y) * 0.25;
    card(leaves, p.x + (rnd() - 0.5) * 0.5, p.y + (rnd() - 0.3) * 0.4, p.z + (rnd() - 0.5) * 0.5, 1.6, 1.5, rnd() * 6.3, (rnd() - 0.5) * 1.8, new THREE.Color(g, g, g * 0.9), center);
  }
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}

function pine(seed) {
  const rnd = mulberry32(seed);
  const wood = new GeoBuilder(), leaves = new GeoBuilder();
  wood.cylinder(0, 0, 0, 0.24, 0.05, 8.5, 6, C('#5d4533'), false);
  for (let t = 0; t < 6; t++) {
    const y = 2.0 + t * 1.15, s = 4.3 - t * 0.55;
    const tint = 0.75 + t * 0.07;
    for (let k = 0; k < 3; k++) card(leaves, 0, y + 0.4, 0, s, 2.3, (k / 3) * Math.PI + t * 0.5 + rnd() * 0.3, 0, new THREE.Color(tint, tint, tint), [0, y - 0.5, 0]);
  }
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}

function palm(seed, far = false) {
  const rnd = mulberry32(seed);
  const wood = new GeoBuilder(), leaves = new GeoBuilder();
  const lean = 0.5 + rnd() * 1.4, H = 7.5 + rnd() * 1.5;
  let prev = new THREE.Vector3();
  const trunkSeg = far ? 3 : 10, leafSeg = far ? 2 : 5;
  for (let i = 1; i <= trunkSeg; i++) {
    const t = i / trunkSeg, p = new THREE.Vector3(lean * t * t, H * t, 0);
    tube(wood, prev, p, 0.3 - t * 0.14 + 0.03, 0.3 - t * 0.14 - 0.01, far ? 4 : 8, C(i % 2 ? '#8b7258' : '#776049'));
    prev = p;
  }
  for (let f = 0; f < 9; f++) {
    const a = (f / 9) * Math.PI * 2 + rnd() * 0.4, len = 3.6 + rnd() * 0.8, lift = 0.6 + rnd() * 0.9;
    const dx = Math.cos(a), dz = Math.sin(a);
    const at = (t, side) => [
      prev.x + dx * len * t - dz * side * 0.95, prev.y + lift * Math.sin(t * Math.PI * 0.8) - t * t * 1.7 - Math.abs(side) * 0.35,
      prev.z + dz * len * t + dx * side * 0.95];
    for (let i = 0; i < leafSeg; i++) {
      const t0 = i / leafSeg, t1 = (i + 1) / leafSeg;
      leaves.quad(at(t0, 0), at(t1, 0), at(t1, 1), at(t0, 1), [t0, 0.5, t1, 1], new THREE.Color(0.95, 1, 0.9));
      leaves.quad(at(t0, -1), at(t1, -1), at(t1, 0), at(t0, 0), [t0, 0, t1, 0.5], new THREE.Color(0.95, 1, 0.9));
    }
  }
  wood.cylinder(prev.x, prev.y - 0.5, 0, 0.3, 0.2, 0.45, 8, C('#7a5a2c'));
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}

// Geometri ringan untuk jarak jauh
function lowLeaves(w, h, y, n, tint) {
  const b = new GeoBuilder();
  for (let k = 0; k < n; k++) card(b, 0, y + (k % 2) * 0.3, 0, w, h, k * Math.PI / n, 0, new THREE.Color(tint, tint, tint), [0, y - 1.5, 0]);
  return b.geometry();
}
function lowTrunk(h) {
  const b = new GeoBuilder();
  b.cylinder(0, 0, 0, 0.24, 0.1, h, 4, C('#5d4533'), false);
  return b.geometry();
}

function bushGeo() {
  const b = new GeoBuilder();
  for (let k = 0; k < 4; k++) card(b, 0, 0.55, 0, 1.7, 1.25, k * Math.PI / 4, (k % 2 ? 0.25 : -0.25), new THREE.Color(0.8, 0.85, 0.75), [0, 0, 0]);
  return b.geometry();
}

function tuftGeo(blades, h, spread, colA, colB, seed) {
  const rnd = mulberry32(seed);
  const b = new GeoBuilder();
  for (let i = 0; i < blades; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * spread, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const hh = h * (0.6 + rnd() * 0.6), w = 0.035, lx = (rnd() - 0.5) * h * 0.6, lz = (rnd() - 0.5) * h * 0.6;
    const col = C(colA).lerp(C(colB), rnd());
    b.tri([x - w, 0, z], [x + w, 0, z], [x + lx, hh, z + lz], [0, 0], [1, 0], [0.5, 1], col);
  }
  const g = b.geometry();
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

// Pohon mati: ranting hasil space colonization tanpa daun.
function deadTree(seed) {
  const { nodes, rad } = colonize(seed, { attractors: 55, radius: 2.6, height: 3.6, trunk: 2.6, step: 0.6, influence: 3.2, kill: 0.9 });
  const wood = new GeoBuilder();
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i], p = nodes[n.parent];
    tube(wood, p.p, n.p, rad[n.parent] * 1.25, rad[i] * 1.05, rad[i] > 0.14 ? 7 : 3, C('#4a4038'));
  }
  return wood.geometry();
}

// Instanced per petak. Tiap petak memakai satu varian geometri (hemat draw call).
// Kembalikan penunjuk ke setiap instance agar bisa disembunyikan.
function scatter(scene, variants, mat, list, { cast = true, name, tint = 0, lodDist = 0, cell = 400 } = {}) {
  const cells = new Map();
  for (const it of list) {
    const k = Math.floor(it.x / cell) + ':' + Math.floor(it.z / cell);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  const o = new THREE.Object3D(), c = new THREE.Color(), rnd = mulberry32(5 + list.length), meshes = [];
  for (const [key, items] of cells) {
    const [cx, cz] = key.split(':').map(Number);
    const v = variants[(((cx * 7 + cz * 13) % variants.length) + variants.length) % variants.length];
    const m = new THREE.InstancedMesh(v.geo, mat, items.length);
    items.forEach((it, i) => {
      o.position.set(it.x, it.y, it.z); o.rotation.set(0, it.rot ?? rnd() * 6.283, 0); o.scale.setScalar(it.s ?? 1); o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      if (tint) m.setColorAt(i, c.setRGB(1 - rnd() * tint, 1 - rnd() * tint * 0.6, 1 - rnd() * tint));
      (it.refs ??= []).push([m, i]);
    });
    m.computeBoundingSphere();
    m.castShadow = cast; m.receiveShadow = true; m.name = name;
    scene.add(m); meshes.push(m);
    if (v.low) { // LOD jauh berbagi matriks yang sama
      const l = new THREE.InstancedMesh(v.low, mat, items.length);
      l.instanceMatrix = m.instanceMatrix; l.instanceColor = m.instanceColor;
      l.boundingSphere = m.boundingSphere; l.castShadow = false; l.receiveShadow = false; l.name = name + '_lod';
      l.visible = false; scene.add(l);
      lods.push({ hi: m, lo: l, c: m.boundingSphere.center, r: m.boundingSphere.radius, d: lodDist });
    }
  }
  return meshes;
}

const zero = new THREE.Matrix4().makeScale(0, 0, 0);
const lods = [];
export const hideRefs = (refs) => () => refs.forEach(([m, i]) => { m.setMatrixAt(i, zero); m.instanceMatrix.needsUpdate = true; });

export function buildVegetation(scene, grid, col, extra) {
  const rnd = mulberry32(77);
  const R = (a, b) => a + rnd() * (b - a);
  const H = (x, z) => gridH(grid, x, z);
  const occ = extra.occ;
  const trees = { oak: [], pine: [], palm: [], bush: [], dead: [] };
  const slope = (x, z) => Math.hypot(H(x + 3, z) - H(x - 3, z), H(x, z + 3) - H(x, z - 3)) / 6;
  const roadClear = (x, z, m) => { const n = nearestRoad(x, z); return !n || n.dist > m; };
  const put = (kind, x, y, z, s, r) => {
    trees[kind].push({ x, y, z, s, r });
    if (kind !== 'bush') occ.disc(x, z, 1.5);
  };

  // ---------- Hutan, kebun, dan pohon di sela kampung ----------
  const step = 15;
  for (let gz = WORLD.minZ + 8; gz < WORLD.maxZ - 8; gz += step) for (let gx = WORLD.minX + 8; gx < WORLD.maxX - 8; gx += step) {
    const x = gx + R(-6.5, 6.5), z = gz + R(-6.5, 6.5);
    const land = landUse(x, z);
    if (land === LAND.WATER || land === LAND.PADDY || land === LAND.TAMBAK || land === LAND.HIGHRISE) continue;
    if (occ.at(x, z) || riverDist(x, z) < 20 || !roadClear(x, z, 3.5)) continue;
    const y = H(x, z);
    if (y < 0.8) continue;
    const coast = seaDist(x, z);
    if (coast < 60) {
      if (coast > 6 && rnd() < (land === LAND.OUTSIDE ? 0.22 : 0.08)) put('palm', x, y - 0.15, z, R(0.75, 1.15), 0.4);
      continue;
    }
    if (land === LAND.INDUSTRY) { if (rnd() < 0.03) put('bush', x, y - 0.1, z, R(0.6, 1.2)); continue; }
    if (land === LAND.URBAN || land === LAND.OLDTOWN) {
      const k = rnd();
      if (k < 0.1) put('oak', x, y - 0.15, z, R(0.55, 0.9), 0.45);
      else if (k < 0.13) put('palm', x, y - 0.15, z, R(0.65, 0.95), 0.35);
      continue;
    }
    if (slope(x, z) > 0.95) continue;
    if (land === LAND.PARK) {
      if (rnd() < 0.5) put('oak', x, y - 0.15, z, R(0.8, 1.35), 0.55); else if (rnd() < 0.2) put('bush', x, y - 0.1, z, R(0.7, 1.4));
      continue;
    }
    // pinggiran dan perbukitan
    const hill = smooth(1900, 2200, z);
    const forest = fbm(x / 140 + 3, z / 140) + hill * 0.24;
    if (forest > 0.62 && rnd() < 0.75) {
      if (hill > 0.5 && (y > 22 || rnd() < 0.3)) put('pine', x, y - 0.2, z, R(0.7, 1.3), 0.45);
      else put('oak', x, y - 0.15, z, R(0.75, 1.3), 0.55);
    } else {
      const k = rnd();
      if (k < 0.035) put('oak', x, y - 0.1, z, R(0.6, 1.0), 0.5);
      else if (k < 0.07) put('palm', x, y - 0.15, z, R(0.7, 1.05), 0.35);
      else if (k < 0.17) put('bush', x, y - 0.1, z, R(0.6, 1.4));
      else if (k < 0.178) put('dead', x, y - 0.1, z, R(0.7, 1.1), 0.35);
    }
  }
  // pohon peneduh di tepi jalan raya
  for (const [x, y, z] of extra.cityTrees) put('oak', x, y, z, R(0.55, 0.75), 0.45);
  for (const [x, y, z] of extra.deadTrees) trees.dead.push({ x, y, z, s: R(0.8, 1.2), r: 0.35 });

  const tex = { broad: leafTexture('broad', 11), pine: leafTexture('pine', 12), palm: leafTexture('palm', 13) };
  const leafMat = (map, amp, kind) => wind(new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: 0.8 }), amp, 1.3, kind);
  const barkMat = wind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 0.0025, 0, 'wood');
  const mats = { oak: leafMat(tex.broad, 0.012, 'broad'), pine: leafMat(tex.pine, 0.008, 'ever'), palm: leafMat(tex.palm, 0.02, 'ever') };
  const gens = { oak: [broadleaf(3), broadleaf(8), broadleaf(15)], pine: [pine(1), pine(2)], palm: [palm(4), palm(9)] };

  const oakLow = { wood: lowTrunk(3.5), leaves: lowLeaves(7, 6, 5, 3, 0.85) };
  const pineLow = { wood: lowTrunk(3), leaves: (() => { const b = new GeoBuilder(); for (let k = 0; k < 3; k++) card(b, 0, 5, 0, 4.4, 7, k * Math.PI / 3, 0, new THREE.Color(0.85, 0.85, 0.85), [0, 3, 0]); return b.geometry(); })() };
  const low = { oak: gens.oak.map(() => oakLow), pine: gens.pine.map(() => pineLow), palm: [palm(4, true), palm(9, true)] };
  for (const kind of ['oak', 'pine', 'palm']) {
    const list = trees[kind];
    for (const part of ['wood', 'leaves'])
      scatter(scene, gens[kind].map((g, v) => ({ geo: g[part], low: low[kind][v][part] })), part === 'wood' ? barkMat : mats[kind], list,
        { name: `${kind}_${part}`, tint: part === 'leaves' ? 0.22 : 0, lodDist: 170 });
    for (const t of list) col.circle(t.x, t.z, t.r * t.s, t.y + 9);
  }
  scatter(scene, [{ geo: deadTree(31) }, { geo: deadTree(47) }], barkMat, trees.dead, { name: 'dead_wood', cell: 600 });
  for (const t of trees.dead) col.circle(t.x, t.z, t.r * t.s, t.y + 7);
  const bushMeshes = scatter(scene, [{ geo: bushGeo() }], leafMat(tex.broad, 0.03, 'grass'), trees.bush, { name: 'bush', tint: 0.25, cast: false });

  // ---------- Pohon muda (bisa ditumbangkan) ----------
  const young = [];
  for (const [x, y, z] of extra.smallTrees) young.push({ x, y, z, s: R(0.32, 0.44) });
  let tries = 0;
  while (young.length < 1500 && tries++ < 60000) {
    const x = R(WORLD.minX + 20, WORLD.maxX - 20), z = R(WORLD.minZ + 20, WORLD.maxZ - 20);
    const n = nearestRoad(x, z);
    if (!n || n.dist < 2 || n.dist > 8 || n.road.type === 'highway' || n.road.noTraffic) continue;
    const y = H(x, z);
    if (y < 0.8 || riverDist(x, z) < 20 || occ.at(x, z)) continue;
    young.push({ x, y: y - 0.1, z, s: R(0.3, 0.46) });
    occ.disc(x, z, 1);
  }
  const yg = broadleaf(21);
  scatter(scene, [{ geo: yg.wood, low: lowTrunk(3.5) }], barkMat, young, { name: 'young_wood', lodDist: 170 });
  scatter(scene, [{ geo: yg.leaves, low: lowLeaves(6, 5, 4.6, 2, 0.9) }], mats.oak, young, { name: 'young_leaves', tint: 0.2, lodDist: 170 });
  for (const t of young) {
    col.destructible({ x: t.x, y: t.y, z: t.z, r: 0.45, top: 2.6, type: 'Pohon kecil', score: 40, colors: [C('#6d5440'), C('#4f7a2a'), C('#6a9a34'), C('#86ad3e')], pieces: 26, size: [0.45, 0.08, 0.28], hide: hideRefs(t.refs) });
  }

  // ---------- Semak liar di tepi jalan ----------
  const weeds = [];
  tries = 0;
  while (weeds.length < 30000 && tries++ < 400000) {
    const x = R(WORLD.minX + 10, WORLD.maxX - 10), z = R(WORLD.minZ + 10, WORLD.maxZ - 10);
    const n = nearestRoad(x, z);
    if (!n || n.dist < 0.9 || n.dist > 14) continue;
    const land = landUse(x, z);
    if (land !== LAND.OUTSIDE && land !== LAND.PARK) continue;
    const y = H(x, z);
    if (y < 0.8 || riverDist(x, z) < 20) continue;
    weeds.push({ x, y: y - 0.05, z, s: R(0.7, 1.5) });
  }
  const bladeMat = wind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 }), 0.16, 0.7, 'grass');
  const weedMeshes = scatter(scene, [{ geo: tuftGeo(14, 0.55, 0.45, '#3f6420', '#9aa84a', 3) }], bladeMat, weeds, { name: 'grass', cast: false, cell: 250 });

  // ---------- Sawah: petak, pematang, padi; tambak: pematang ----------
  const rice = [], water = [], bundCells = new Map();
  const bundAt = (x, z) => {
    const k = Math.floor(x / 600) + ':' + Math.floor(z / 600);
    if (!bundCells.has(k)) bundCells.set(k, new GeoBuilder());
    return bundCells.get(k);
  };
  const mud = C('#5f4a32');
  const inside = (land, x0, z0, w, d) => {
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]]) {
      const x = x0 + w * u, z = z0 + d * v;
      if (landUse(x, z) !== land || riverDist(x, z) < 20 || !roadClear(x, z, 1.5)) return false;
    }
    return true;
  };
  const CW = 18, CD = 13;
  for (let z0 = WORLD.minZ; z0 < WORLD.maxZ - CD; z0 += CD) for (let x0 = WORLD.minX; x0 < WORLD.maxX - CW; x0 += CW) {
    const cx = x0 + CW / 2, cz = z0 + CD / 2, land = landUse(cx, cz);
    if (land !== LAND.PADDY && land !== LAND.TAMBAK) continue;
    if (!inside(land, x0, z0, CW, CD)) continue;
    const b = bundAt(cx, cz);
    if (land === LAND.TAMBAK) {
      b.box(cx, -1.3, z0 + 0.5, CW, 1.65, 1.0, 0, mud, 3);
      b.box(x0 + 0.5, -1.3, cz, 1.0, 1.65, CD, 0, mud, 3);
      occ.mark(cx, cz, CW / 2, CD / 2);
      continue;
    }
    const lv = paddyLevel(cx, cz);
    b.box(cx, lv - 0.6, z0 + 0.35, CW, 0.72, 0.7, 0, mud, 3);
    b.box(x0 + 0.35, lv - 0.6, cz, 0.7, 0.72, CD, 0, mud, 3);
    water.push({ x: cx, z: cz, w: CW - 0.7, d: CD - 0.7, y: lv - 0.1 });
    occ.mark(cx, cz, CW / 2, CD / 2);
    const ripe = rnd();
    const s = ripe < 0.18 ? 0.55 : 1;
    for (let z = z0 + 1.2; z < z0 + CD - 0.6; z += 1.45) for (let x = x0 + 1.2; x < x0 + CW - 0.6; x += 1.45)
      rice.push({ x: x + R(-0.2, 0.2), y: lv - 0.2, z: z + R(-0.2, 0.2), s: s * R(0.9, 1.25), gold: ripe > 0.72 });
  }
  const bundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  for (const b of bundCells.values()) {
    const m = new THREE.Mesh(b.geometry(), bundMat);
    m.receiveShadow = true; m.name = 'paddy_bunds'; scene.add(m);
  }
  const riceMat = wind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }), 0.14, 0.9, 'ever');
  const rm = [
    ...scatter(scene, [{ geo: tuftGeo(12, 0.75, 0.4, '#4f8a22', '#a9c94a', 5) }], riceMat, rice.filter((r) => !r.gold), { name: 'rice', cast: false, cell: 200 }),
    ...scatter(scene, [{ geo: tuftGeo(12, 0.8, 0.4, '#a8912e', '#e3cb62', 6) }], riceMat, rice.filter((r) => r.gold), { name: 'rice', cast: false, cell: 200 }),
  ];

  // ---------- Batu perbukitan, tepi sungai, dan pantai ----------
  const rocks = [];
  tries = 0;
  while (rocks.length < 1600 && tries++ < 90000) {
    const hilly = rocks.length % 3 === 0;
    const x = R(WORLD.minX + 10, WORLD.maxX - 10), z = hilly ? R(2000, WORLD.maxZ - 10) : R(WORLD.minZ + 10, WORLD.maxZ - 10);
    const y = H(x, z);
    const coast = seaDist(x, z), rd = riverDist(x, z);
    if (!((hilly && y > 14) || (rd > 11 && rd < 26) || (coast < 5 && coast > -10 && rnd() < 0.5))) continue;
    if (!roadClear(x, z, 5) || occ.at(x, z) === 3) continue;
    const s = R(0.4, 1.0) + Math.pow(rnd(), 4) * 3;
    rocks.push({ x, y: y - s * 0.3, z, s });
    if (s > 1.3) col.circle(x, z, s * 0.9, y + s);
  }
  const rg = new THREE.IcosahedronGeometry(1, 2);
  const p = rg.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const k = 0.7 + fbm(vx * 2.3 + vy, vz * 2.3 - vy) * 0.65;
    p.setXYZ(i, vx * k, vy * k * 0.75, vz * k);
  }
  rg.computeVertexNormals();
  const rockMeshes = scatter(scene, [{ geo: rg }], snowPatch(new THREE.MeshStandardMaterial({ map: extra.rockMap, normalMap: extra.rockNormal, roughness: 0.9 })), rocks, { name: 'rocks', tint: 0.2 });

  return {
    water, lods, bushMeshes, rockMeshes, detail: [...weedMeshes, ...rm],
    counts: { trees: trees.oak.length + trees.pine.length + trees.palm.length + trees.dead.length, bushes: trees.bush.length, young: young.length, grass: weeds.length, rice: rice.length, paddies: water.length, rocks: rocks.length },
  };
}
