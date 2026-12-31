// Vegetasi: pohon space colonization, pinus, palem, semak, rumput, padi. Semua di-instancing.
import * as THREE from 'three';
import { mulberry32, GeoBuilder, C, fbm, smooth } from './util.js';
import { leafTexture } from './textures.js';
import { WORLD, ZONES, nearestRoad, riverDist, coastZ, westX, paddyLevel, LAKE } from './layout.js';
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

// Instanced per petak 300 m. Kembalikan penunjuk ke setiap instance agar bisa disembunyikan.
function scatter(scene, geo, mat, list, { cast = true, name, tint = 0, low = null, lodDist = 0 } = {}) {
  const cells = new Map();
  for (const it of list) {
    const k = Math.floor(it.x / 300) + ':' + Math.floor(it.z / 300);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  const o = new THREE.Object3D(), c = new THREE.Color(), rnd = mulberry32(5 + list.length), meshes = [];
  for (const items of cells.values()) {
    const m = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((it, i) => {
      o.position.set(it.x, it.y, it.z); o.rotation.set(0, it.rot ?? rnd() * 6.283, 0); o.scale.setScalar(it.s ?? 1); o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      if (tint) m.setColorAt(i, c.setRGB(1 - rnd() * tint, 1 - rnd() * tint * 0.6, 1 - rnd() * tint));
      (it.refs ??= []).push([m, i]);
    });
    m.computeBoundingSphere();
    m.castShadow = cast; m.receiveShadow = true; m.name = name;
    scene.add(m); meshes.push(m);
    if (low) { // LOD jauh berbagi matriks yang sama
      const l = new THREE.InstancedMesh(low, mat, items.length);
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
  const trees = { oak: [[], [], []], pine: [[], []], palm: [[], []], bush: [], grass: [], flower: [] };

  const inRect = (r, x, z, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
  const slope = (x, z) => Math.hypot(H(x + 3, z) - H(x - 3, z), H(x, z + 3) - H(x, z - 3)) / 6;
  const clear = (x, z, r) => {
    const n = nearestRoad(x, z);
    if (n && n.dist < r) return false;
    return extra.occupied.every((o) => Math.hypot(o[0] - x, o[1] - z) > o[2]);
  };

  const step = 11.5;
  for (let gz = WORLD.minZ + 5; gz < WORLD.maxZ; gz += step) for (let gx = WORLD.minX + 5; gx < WORLD.maxX; gx += step) {
    const x = gx + R(-5, 5), z = gz + R(-5, 5);
    if (inRect(ZONES.city, x, z, 6) || inRect(ZONES.paddy, x, z, 5)) continue;
    const y = H(x, z);
    const coast = Math.min(coastZ(x) - z, x - westX(z));
    if (y < 0.7 || riverDist(x, z) < 24 || slope(x, z) > 0.95 || !clear(x, z, 4)) continue;
    const forest = fbm(x / 140 + 3, z / 140) + smooth(-260, -420, z) * 0.22 + smooth(850, 950, x) * 0.15;
    if (coast < 85) {
      if (coast > 8 && rnd() < 0.13) trees.palm[rnd() < 0.5 ? 0 : 1].push({ x, y: y - 0.15, z, s: R(0.75, 1.15), r: 0.4 });
      continue;
    }
    if (inRect(ZONES.village, x, z, 10) && rnd() < 0.55) continue;
    if (forest > 0.56 && rnd() < 0.8) {
      const high = y > 30 || z < -330;
      if (y > 100 && rnd() < 0.7) continue;
      if (high || rnd() < 0.3) trees.pine[rnd() < 0.5 ? 0 : 1].push({ x, y: y - 0.2, z, s: R(0.7, 1.3), r: 0.45 });
      else trees.oak[Math.floor(rnd() * 3)].push({ x, y: y - 0.15, z, s: R(0.75, 1.3), r: 0.55 });
    } else if (rnd() < 0.045) trees.oak[Math.floor(rnd() * 3)].push({ x, y: y - 0.1, z, s: R(0.6, 1.0), r: 0.5 });
    else if (rnd() < 0.2 && y < 95) trees.bush.push({ x, y: y - 0.1, z, s: R(0.6, 1.4) });
  }
  // pohon kota
  for (const [x, y, z] of extra.cityTrees) trees.oak[Math.floor(rnd() * 3)].push({ x, y, z, s: R(0.55, 0.75), r: 0.45 });
  // palem pantai selatan
  for (let x = -1000; x < 1050; x += 17) {
    const z = coastZ(x) - R(14, 40);
    if (x > ZONES.fishing.x0 - 15 && x < ZONES.fishing.x1 + 15 && rnd() < 0.7) continue;
    if (clear(x, z, 3) && riverDist(x, z) > 24 && H(x, z) > 0.5) trees.palm[rnd() < 0.5 ? 0 : 1].push({ x: x + R(-6, 6), y: H(x, z) - 0.15, z, s: R(0.75, 1.15), r: 0.4 });
  }

  const tex = { broad: leafTexture('broad', 11), pine: leafTexture('pine', 12), palm: leafTexture('palm', 13) };
  const leafMat = (map, amp, kind) => wind(new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: 0.8 }), amp, 1.3, kind);
  const barkMat = wind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 0.0025, 0, 'wood');
  const mats = { oak: leafMat(tex.broad, 0.012, 'broad'), pine: leafMat(tex.pine, 0.008, 'ever'), palm: leafMat(tex.palm, 0.02, 'ever') };
  const gens = { oak: [broadleaf(3), broadleaf(8), broadleaf(15)], pine: [pine(1), pine(2)], palm: [palm(4), palm(9)] };

  const low = {
    palm: [palm(4, true), palm(9, true)],
    oak: { wood: lowTrunk(3.5), leaves: lowLeaves(7, 6, 5, 3, 0.85) },
    pine: { wood: lowTrunk(3), leaves: (() => { const b = new GeoBuilder(); for (let k = 0; k < 3; k++) card(b, 0, 5, 0, 4.4, 7, k * Math.PI / 3, 0, new THREE.Color(0.85, 0.85, 0.85), [0, 3, 0]); return b.geometry(); })() },
  };
  for (const kind of ['oak', 'pine', 'palm']) gens[kind].forEach((g, v) => {
    const list = trees[kind][v];
    scatter(scene, g.wood, barkMat, list, { name: kind + '_wood', low: kind === 'palm' ? low.palm[v].wood : low[kind].wood, lodDist: 190 });
    scatter(scene, g.leaves, mats[kind], list, { name: kind + '_leaves', tint: 0.22, low: kind === 'palm' ? low.palm[v].leaves : low[kind].leaves, lodDist: 190 });
    for (const t of list) col.circle(t.x, t.z, t.r * (t.s ?? 1), t.y + 9);
  });
  const bushMeshes = scatter(scene, bushGeo(), leafMat(tex.broad, 0.03, 'grass'), trees.bush, { name: 'bush', tint: 0.25, cast: false });

  // ---------- Pohon muda (bisa ditumbangkan) ----------
  const young = [];
  for (const [x, y, z] of extra.smallTrees) young.push({ x, y, z, s: R(0.32, 0.44) });
  let tries = 0;
  while (young.length < 620 && tries++ < 20000) {
    const x = R(WORLD.minX + 140, WORLD.maxX - 100), z = R(-420, 540);
    if (inRect(ZONES.city, x, z, 8) || inRect(ZONES.paddy, x, z, 5)) continue;
    const n = nearestRoad(x, z);
    if (!n || n.dist < 2 || n.dist > 9 || n.road.type === 'highway') continue;
    const y = H(x, z);
    if (y < 0.7 || riverDist(x, z) < 24 || !extra.occupied.every((o) => Math.hypot(o[0] - x, o[1] - z) > o[2])) continue;
    young.push({ x, y: y - 0.1, z, s: R(0.3, 0.46) });
  }
  const yg = broadleaf(21);
  scatter(scene, yg.wood, barkMat, young, { name: 'young_wood', low: lowTrunk(3.5), lodDist: 190 });
  scatter(scene, yg.leaves, mats.oak, young, { name: 'young_leaves', tint: 0.2, low: lowLeaves(6, 5, 4.6, 2, 0.9), lodDist: 190 });
  for (const t of young) {
    col.destructible({ x: t.x, y: t.y, z: t.z, r: 0.45, top: 2.6, type: 'Pohon kecil', score: 40, colors: [C('#6d5440'), C('#4f7a2a'), C('#6a9a34'), C('#86ad3e')], pieces: 26, size: [0.45, 0.08, 0.28], hide: hideRefs(t.refs) });
  }

  // ---------- Rumput & bunga di tepi jalan dan lapangan ----------
  const grass = [];
  tries = 0;
  while (grass.length < 26000 && tries++ < 120000) {
    const x = R(WORLD.minX + 100, WORLD.maxX - 60), z = R(-520, 600);
    if (inRect(ZONES.city, x, z, 0) || inRect(ZONES.paddy, x, z, 0)) continue;
    const n = nearestRoad(x, z);
    if (!n || n.dist < 0.8 || n.dist > 22) continue;
    const y = H(x, z);
    if (y < 0.8 || riverDist(x, z) < 25 || Math.min(coastZ(x) - z, x - westX(z)) < 70) continue;
    grass.push({ x, y: y - 0.05, z, s: R(0.7, 1.5) });
  }
  const bladeMat = wind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 }), 0.16, 0.7, 'grass');
  const grassMeshes = scatter(scene, tuftGeo(14, 0.55, 0.45, '#3f6420', '#9aa84a', 3), bladeMat, grass, { name: 'grass', cast: false });

  // ---------- Sawah: petak, pematang, padi ----------
  const P = ZONES.paddy, rice = [], bunds = new GeoBuilder(), water = [];
  // petak dibagi rapi di antara jalan sawah (x = -622, z = 221) dan batas undakan (tiap 58 m)
  const cells = [];
  const split = (a, b, size) => { const n = Math.max(1, Math.round((b - a) / size)); return Array.from({ length: n }, (_, i) => [a + (b - a) * i / n, (b - a) / n]); };
  const zEdges = [P.z0, P.z0 + 58, P.z0 + 116, 216, 226, P.z0 + 174, P.z0 + 232, P.z1].sort((a, b) => a - b);
  for (const [xa, xb] of [[P.x0, -627], [-617, P.x1]]) for (let k = 0; k < zEdges.length - 1; k++) {
    const za = zEdges[k], zb = zEdges[k + 1];
    if (za >= 216 && zb <= 226) continue;
    for (const [z0, cd] of split(za, zb, 15)) for (const [x0, cw] of split(xa, xb, 29)) cells.push([x0, z0, cw, cd]);
  }
  for (const [x0, z0, cw, cd] of cells) {
    const cx = x0 + cw / 2, cz = z0 + cd / 2, lv = paddyLevel(cz);
    const mud = C('#6b5236');
    bunds.box(cx, lv - 0.6, z0 + 0.35, cw, 0.72, 0.7, 0, mud, 3);
    bunds.box(x0 + 0.35, lv - 0.6, cz, 0.7, 0.72, cd, 0, mud, 3);
    water.push({ x: cx, z: cz, w: cw - 0.7, d: cd - 0.7, y: lv - 0.1 });
    const ripe = rnd();
    const s = ripe < 0.18 ? 0.55 : 1;
    for (let z = z0 + 1.2; z < z0 + cd - 0.6; z += 1.1) for (let x = x0 + 1.2; x < x0 + cw - 0.6; x += 1.1)
      rice.push({ x: x + R(-0.15, 0.15), y: lv - 0.2, z: z + R(-0.15, 0.15), s: s * R(0.85, 1.15), gold: ripe > 0.72 });
  }
  const bm = new THREE.Mesh(bunds.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  bm.receiveShadow = true; bm.name = 'paddy_bunds'; scene.add(bm);
  const riceMat = wind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }), 0.14, 0.9, 'ever');
  const rm = [
    ...scatter(scene, tuftGeo(12, 0.75, 0.3, '#4f8a22', '#a9c94a', 5), riceMat, rice.filter((r) => !r.gold), { name: 'rice', cast: false }),
    ...scatter(scene, tuftGeo(12, 0.8, 0.3, '#a8912e', '#e3cb62', 6), riceMat, rice.filter((r) => r.gold), { name: 'rice', cast: false }),
  ];

  // ---------- Batu gunung & pantai ----------
  const rocks = [];
  tries = 0;
  while (rocks.length < 900 && tries++ < 30000) {
    const x = R(WORLD.minX + 100, WORLD.maxX - 40), z = R(WORLD.minZ + 40, 660);
    const y = H(x, z);
    const coast = Math.min(coastZ(x) - z, x - westX(z));
    const rd = riverDist(x, z);
    if (!((z < -430 && y > 12) || (rd > 12 && rd < 34) || (coast < 6 && coast > -14 && rnd() < 0.35))) continue;
    if (inRect(ZONES.city, x, z, 6) || !clear(x, z, 5)) continue;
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
  const rockMeshes = scatter(scene, rg, snowPatch(new THREE.MeshStandardMaterial({ map: extra.rockMap, normalMap: extra.rockNormal, roughness: 0.9 })), rocks, { name: 'rocks', tint: 0.2 });

  return { water, lods, bushMeshes, rockMeshes, detail: [...grassMeshes, ...rm], counts: { trees: Object.values(trees).flat(2).length, young: young.length, grass: grass.length, rice: rice.length }, lake: LAKE };
}
