// Medan berlapis (rumput/tanah/pasir/batu/paving), kaustik bawah air, jalan, jembatan.
import * as THREE from 'three';
import { WORLD, LAND, terrainH, nearestRoad, riverDist, seaDist, landUse, isBridge, designH, ROADS, ROAD_TYPES } from './layout.js';
import { smooth, fbm, ridged, clamp, C } from './util.js';
import { chunked } from './lod.js';

// seragam global: waktu, musim, dan cahaya tembus (dipakai medan, daun, rumput, bangunan)
export const uniforms = {
  uTime: { value: 0 }, uSnow: { value: 0 }, uAutumn: { value: 0 }, uSpring: { value: 1 }, uDry: { value: 0 },
  uSunTrans: { value: new THREE.Color(1, 0.95, 0.85) }, uSunDirV: { value: new THREE.Vector3(0, 1, 0) },
};

export function sampleGrid(step) {
  const nx = Math.round((WORLD.maxX - WORLD.minX) / step) + 1;
  const nz = Math.round((WORLD.maxZ - WORLD.minZ) / step) + 1;
  const h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++)
    h[j * nx + i] = terrainH(WORLD.minX + i * step, WORLD.minZ + j * step);
  return { nx, nz, step, h };
}

// Interpolasi sesuai pembagian segitiga mesh, agar roda menempel tepat di permukaan.
export function gridH(g, x, z) {
  const fx = clamp((x - WORLD.minX) / g.step, 0, g.nx - 1.001), fz = clamp((z - WORLD.minZ) / g.step, 0, g.nz - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * g.nx + i;
  const a = g.h[k], b = g.h[k + 1], c = g.h[k + g.nx], d = g.h[k + g.nx + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

export function terrainMaterial(T) {
  const mat = new THREE.MeshStandardMaterial({ map: T.grass.map, normalMap: T.grass.normalMap, roughness: 0.93, vertexColors: true });
  mat.onBeforeCompile = (s) => {
    s.uniforms.tDirt = { value: T.dirt.map };
    s.uniforms.tSand = { value: T.sand.map };
    s.uniforms.tRock = { value: T.rock.map };
    s.uniforms.tRockN = { value: T.rock.normalMap };
    s.uniforms.uTime = uniforms.uTime;
    s.uniforms.tPave = { value: T.concrete.map };
    Object.assign(s.uniforms, { uSnow: uniforms.uSnow, uAutumn: uniforms.uAutumn, uDry: uniforms.uDry });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 splat; varying vec4 vSplat; varying vec3 vW; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat=splat; vW=(modelMatrix*vec4(position,1.0)).xyz; vWN=normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tDirt,tSand,tRock,tRockN,tPave; uniform float uTime, uSnow, uAutumn, uDry;
varying vec4 vSplat; varying vec3 vW; varying vec3 vWN;
vec3 triRock(vec3 p, vec3 n){ vec3 w=pow(abs(n),vec3(4.0)); w/=w.x+w.y+w.z;
  return texture2D(tRock,p.zy/14.0).rgb*w.x + texture2D(tRock,p.xz/14.0).rgb*w.y + texture2D(tRock,p.xy/14.0).rgb*w.z; }
float caus(vec2 p, float t){ vec2 i=p; float c=1.0;
  for(int n=0;n<4;n++){ float tt=t*(1.0-3.5/float(n+1));
    i=p+vec2(cos(tt-i.x)+sin(tt+i.y), sin(tt-i.y)+cos(tt+i.x));
    c+=1.0/length(vec2(p.x/(sin(i.x+tt)/0.005), p.y/(cos(i.y+tt)/0.005))); }
  c/=4.0; c=1.17-pow(c,1.4); return pow(abs(c),8.0); }`)
      .replace('#include <map_fragment>', `
vec2 wuv = vW.xz/7.0;
vec3 cG = texture2D(map, wuv).rgb * mix(0.75,1.3, texture2D(map, vW.xz/93.0).g*3.0);
float lumG = dot(cG, vec3(0.3,0.6,0.1));
cG = mix(cG, lumG*vec3(1.9,1.45,0.55), clamp(uDry*0.75 + uAutumn*0.45, 0.0, 1.0));
vec3 cD = texture2D(tDirt, wuv).rgb;
vec3 cS = texture2D(tSand, vW.xz/6.0).rgb;
vec3 cR = triRock(vW, normalize(vWN));
float hg = texture2D(tRock, vW.xz/31.0).r;
float rock = clamp(vSplat.z + (hg-0.2)*0.8*step(0.02,vSplat.z),0.0,1.0);
vec3 col = mix(cG, cD, clamp(vSplat.x,0.0,1.0));
col = mix(col, cS, clamp(vSplat.y,0.0,1.0));
col = mix(col, cR, smoothstep(0.2,0.75,rock));
if(vSplat.w > 0.001){ // pelataran paving basah dengan noda dan lumut
  vec3 pv = texture2D(tPave, vW.xz/5.0).rgb;
  float grime = texture2D(tRock, vW.xz/23.0).g, moss = smoothstep(0.52, 0.72, texture2D(tRock, vW.xz/61.0).r);
  pv *= 0.34 + grime*0.45;
  pv = mix(pv, pv*vec3(0.7,0.82,0.55), moss*0.6);
  vec2 slab = abs(fract(vW.xz/2.4)-0.5);
  pv *= 1.0 - 0.25*step(0.478, max(slab.x, slab.y))*(1.0-smoothstep(40.0,90.0,length(vViewPosition)));
  col = mix(col, pv, clamp(vSplat.w,0.0,1.0));
}
if(vW.y < 0.6) col *= mix(vec3(1.0), vec3(0.55,0.62,0.6), clamp((0.6-vW.y)*0.8,0.0,1.0));
if(uSnow > 0.001){
  float flatness = smoothstep(0.5, 0.82, normalize(vWN).y);
  float patchy = texture2D(tRock, vW.xz/47.0).g;
  float snow = clamp(uSnow*1.5 - patchy*0.9, 0.0, 1.0) * flatness * smoothstep(0.1, 1.4, vW.y);
  col = mix(col, vec3(0.62,0.68,0.78) * (0.92 + texture2D(tSand, vW.xz/9.0).r*0.25), snow);
}
diffuseColor.rgb *= col;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, vSplat.w*(1.0-uSnow));')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if(vW.y < -0.15){ vec2 cp = mod(vW.xz*0.9, 6.2831853) - 250.0;
  float k = caus(cp, uTime*0.55) * smoothstep(-9.0,-0.3,vW.y);
  totalEmissiveRadiance += vec3(0.5,0.75,0.7) * min(k,1.0) * 0.45 * diffuseColor.rgb * 3.0; }`);
  };
  return mat;
}

export function buildTerrain(scene, T, grid) {
  const mat = terrainMaterial(T);
  const { nx, nz, step, h } = grid;
  const H = (i, j) => h[clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
  const TILE = 60;
  const meshes = [];

  // atribut permukaan di satu titik grid
  function vertex(gi, gj) {
    const x = WORLD.minX + gi * step, z = WORLD.minZ + gj * step, y = H(gi, gj);
    const dx = (H(gi + 1, gj) - H(gi - 1, gj)) / (2 * step), dz = (H(gi, gj + 1) - H(gi, gj - 1)) / (2 * step);
    const l = Math.hypot(dx, 1, dz);
    const slope = Math.hypot(dx, dz);
    const land = landUse(x, z), sea = seaDist(x, z), rd = riverDist(x, z);
    let rock = smooth(0.55, 1.05, slope), sand = y < -0.4 ? 1 : 0, pave = 0, tint = 1;
    let dirt = smooth(0.56, 0.75, fbm(x / 55, z / 55)) * 0.8;
    const built = land === LAND.URBAN || land === LAND.INDUSTRY || land === LAND.HIGHRISE || land === LAND.OLDTOWN;
    const r = nearestRoad(x, z);
    if (built) {
      // kota: paving, diselingi halaman tanah dan rumput
      const yard = fbm(x / 47 + 11, z / 47);
      pave = land === LAND.URBAN ? 1 - smooth(0.55, 0.66, yard) : 1;
      dirt = land === LAND.URBAN ? smooth(0.5, 0.62, yard) * 0.6 : 0.2;
      tint = land === LAND.HIGHRISE ? 1.05 : land === LAND.OLDTOWN ? 0.82 : 0.9;
    }
    if (r && r.dist < 6) {
      if (built) pave = Math.max(pave, smooth(6, 2, r.dist));
      else dirt = Math.max(dirt, smooth(6, 1, r.dist) * (r.road.type === 'highway' ? 0.5 : 0.85));
    }
    if (land === LAND.PADDY || land === LAND.TAMBAK) { dirt = 0.85; rock = 0; pave = 0; }
    if (rd < 22) { pave = Math.max(pave, smooth(22, 16, rd) * (built ? 1 : 0.4)); rock = built ? 0 : rock; if (y < 0.4) { sand = 0.3; dirt = 0.9; pave = 0; } }
    if (sea < 16 && land !== LAND.WATER) { if (built) pave = 1; else sand = Math.max(sand, smooth(16, 3, sea)); }
    if (y > 88) rock = Math.max(rock, smooth(88, 112, y));
    const e = grid.ero ? grid.ero[clamp(gj, 0, nz - 1) * nx + clamp(gi, 0, nx - 1)] : 0;
    if (e < -0.5) { dirt = Math.max(dirt, smooth(0.5, 3, -e) * 0.75); rock = Math.max(rock, smooth(2.5, 7, -e) * 0.7); } // alur gerusan
    else if (e > 0.4) { dirt = Math.max(dirt, smooth(0.4, 2.5, e) * 0.6); sand = Math.max(sand, smooth(1.2, 4, e) * 0.45); } // endapan
    const t = tint * (0.9 + fbm(x / 210, z / 210) * 0.22);
    return { x, y, z, n: [-dx / l, 1 / l, -dz / l], splat: [dirt, sand, rock, pave], t, road: r ? r.dist : 1e9 };
  }

  // Satu geometri petak dengan jarak antarsampel "stride". Skirt menutup celah antar-LOD.
  function tileGeometry(ti, tj, w, d, stride) {
    const axis = (len) => { const a = []; for (let i = 0; i < len; i += stride) a.push(i); a.push(len); return a; };
    const xs = axis(w), zs = axis(d);
    const pos = [], nor = [], uv = [], col = [], spl = [];
    const heightFor = (gi, gj, v) => {
      // pada LOD kasar, tanah dekat jalan diturunkan agar tidak menembus jalan
      if (stride === 1 || v.road > stride * step * 1.2) return v.y;
      let m = v.y;
      for (let b = -stride; b <= stride; b++) for (let a = -stride; a <= stride; a++) m = Math.min(m, H(gi + a, gj + b));
      return Math.max(m, v.y - 1.2) - 0.15;
    };
    for (const j of zs) for (const i of xs) {
      const v = vertex(ti + i, tj + j);
      pos.push(v.x, heightFor(ti + i, tj + j, v), v.z); nor.push(...v.n); uv.push(v.x / 7, v.z / 7); col.push(v.t, v.t, v.t); spl.push(...v.splat);
    }
    return finish(pos, nor, uv, col, spl, xs.length, zs.length, 3 + stride * 1.5);
  }

  function finish(pos, nor, uv, col, spl, W, D, drop) {
    const idx = [];
    for (let j = 0; j < D - 1; j++) for (let i = 0; i < W - 1; i++) {
      const a = j * W + i, b = a + 1, c = a + W, e = c + 1;
      idx.push(a, c, b, b, c, e);
    }
    const xi = Array.from({ length: W }, (_, i) => i), zi = Array.from({ length: D }, (_, j) => j);
    const edges = [xi, xi.map((i) => (D - 1) * W + i), zi.map((j) => j * W), zi.map((j) => j * W + W - 1)];
    for (const edge of edges) {
      const base = pos.length / 3;
      for (const k of edge) {
        pos.push(pos[k * 3], pos[k * 3 + 1] - drop, pos[k * 3 + 2]);
        nor.push(nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]); uv.push(uv[k * 2], uv[k * 2 + 1]);
        col.push(col[k * 3], col[k * 3 + 1], col[k * 3 + 2]); spl.push(spl[k * 4], spl[k * 4 + 1], spl[k * 4 + 2], spl[k * 4 + 3]);
      }
      for (let i = 0; i < edge.length - 1; i++) {
        const a = edge[i], b = edge[i + 1], c = base + i, e = c + 1;
        idx.push(a, c, b, b, c, e, a, b, c, b, e, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('splat', new THREE.Float32BufferAttribute(spl, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  for (let tj = 0; tj < nz - 1; tj += TILE) for (let ti = 0; ti < nx - 1; ti += TILE) {
    const w = Math.min(TILE, nx - 1 - ti), d = Math.min(TILE, nz - 1 - tj);
    const cache = [null, null, tileGeometry(ti, tj, w, d, 6)];
    const m = new THREE.Mesh(cache[2], mat);
    // tingkat detail dibuat saat pertama kali didekati kamera
    m.userData.level = (level) => (cache[level] ??= tileGeometry(ti, tj, w, d, [1, 2, 6][level]));
    let top = 0;
    for (let j = 0; j <= d; j += 6) for (let i = 0; i <= w; i += 6) top = Math.max(top, H(ti + i, tj + j) - designH(0, 0));
    m.receiveShadow = true;
    m.castShadow = top > 8; // hanya bukit yang perlu melempar bayangan
    m.name = 'terrain';
    scene.add(m);
    meshes.push(m);
  }
  return meshes;
}

// Aspal basah dengan genangan: lebih gelap, licin, dan memantulkan langit.
// shortcut: pantulan hanya dari peta lingkungan; tambah screen-space reflection bila gedung dan api harus terpantul.
function wet(mat) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWet;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet=(modelMatrix*vec4(transformed,1.0)).xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vWet;
float wn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  #define WH(q) fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453)
  return mix(mix(WH(i),WH(i+vec2(1,0)),f.x), mix(WH(i+vec2(0,1)),WH(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float puddle_ = smoothstep(0.52, 0.66, wn(vWet/6.5)*0.65 + wn(vWet/1.7)*0.35);
roughnessFactor = mix(roughnessFactor*0.55, 0.05, puddle_);
diffuseColor.rgb *= mix(0.7, 0.4, puddle_);`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, puddle_));');
  };
  mat.customProgramCacheKey = () => 'wet';
  return mat;
}

export function buildRoads(scene, T) {
  const tex = { highway: T.highway, asphalt: T.asphalt, village: T.village, dirt: T.dirtroad };
  const offs = { highway: -4, asphalt: -3, village: -2, dirt: -1 };
  const mats = {};
  for (const k in tex) {
    mats[k] = wet(new THREE.MeshStandardMaterial({
      map: tex[k].map, normalMap: tex[k].normalMap, roughnessMap: tex[k].roughnessMap, roughness: 1, envMapIntensity: 1.15, normalScale: new THREE.Vector2(0.6, 0.6),
      polygonOffset: true, polygonOffsetFactor: offs[k], polygonOffsetUnits: offs[k] * 2,
    }));
  }
  const deckMat = new THREE.MeshStandardMaterial({ map: T.concrete.map, normalMap: T.concrete.normalMap, roughness: 0.85 });
  const railMat = new THREE.MeshStandardMaterial({ color: C('#b9bec4'), metalness: 0.8, roughness: 0.35 });
  const meshes = [], pillars = [], rails = [];
  for (const road of ROADS) {
    const { pts, w, type, closed } = road;
    const pos = [], uv = [], idx = [], dpos = [], duv = [], didx = [];
    let dist = 0, prevBridge = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const a = pts[i === 0 ? (closed ? pts.length - 2 : 0) : i - 1], b = pts[i === pts.length - 1 ? (closed ? 1 : i) : i + 1];
      let tx = b.x - a.x, tz = b.z - a.z;
      const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const sx = -tz, sz = tx; // ke kanan
      if (i) dist += p.distanceTo(pts[i - 1]);
      for (let k = 0; k <= 4; k++) {
        const u = k / 4, o = (u - 0.5) * w;
        const camber = (0.25 - (u - 0.5) ** 2) * 0.12;
        pos.push(p.x + sx * o, p.y + camber, p.z + sz * o);
        uv.push(u, dist / 24);
      }
      if (i) for (let k = 0; k < 4; k++) {
        const q = (i - 1) * 5 + k, r = i * 5 + k;
        idx.push(q, q + 1, r, r, q + 1, r + 1);
      }
      const bridge = isBridge(p.x, p.z);
      const hw = w / 2 + 0.7;
      const n0 = dpos.length / 3;
      for (const [o, y] of [[-hw, 0.05], [-hw, -1.3], [hw, -1.3], [hw, 0.05]]) {
        dpos.push(p.x + sx * o, p.y - 0.12 + y, p.z + sz * o);
        duv.push(dist / 5, y);
      }
      if (i && bridge && prevBridge) {
        const m = n0 - 4;
        for (const [a0, a1] of [[0, 1], [1, 2], [2, 3]]) didx.push(m + a0, m + a1, n0 + a0, n0 + a0, m + a1, n0 + a1);
      }
      if (bridge && i % 4 === 0) pillars.push([p.x, p.y - 1.3, p.z, Math.atan2(tx, tz), w]);
      if (bridge && i % 1 === 0) for (const o of [-hw + 0.2, hw - 0.2]) rails.push([p.x + sx * o, p.y, p.z + sz * o, Math.atan2(tx, tz)]);
      prevBridge = bridge;
    }
    const make = (P, U, I, mat, name) => {
      if (!I.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setIndex(I);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.name = name;
      scene.add(m);
      meshes.push(m);
    };
    make(pos, uv, idx, mats[type], 'road_' + road.id);
    deckMat.side = THREE.DoubleSide;
    make(dpos, duv, didx, deckMat, 'bridge_' + road.id);
  }
  const pg = new THREE.BoxGeometry(1, 1, 1); pg.translate(0, -0.5, 0);
  const o = new THREE.Object3D();
  for (const cell of chunked(pillars, (p) => [p[0], p[2]])) {
    const pm = new THREE.InstancedMesh(pg, deckMat, cell.length);
    cell.forEach(([p], i) => {
      o.position.set(p[0], p[1], p[2]); o.rotation.set(0, p[3], 0);
      o.scale.set(p[4] * 0.55, p[1] + 6, 1.6); o.updateMatrix(); pm.setMatrixAt(i, o.matrix);
    });
    pm.computeBoundingSphere();
    pm.castShadow = pm.receiveShadow = true; pm.name = 'pillars'; scene.add(pm);
  }
  const rg = new THREE.BoxGeometry(0.18, 0.18, 4.2); rg.translate(0, 0.95, 0);
  const post = new THREE.BoxGeometry(0.14, 1, 0.14); post.translate(0, 0.5, 0);
  const railMeshes = [];
  for (const g of [rg, post]) for (const cell of chunked(rails, (r) => [r[0], r[2]])) {
    const m = new THREE.InstancedMesh(g, railMat, cell.length);
    cell.forEach(([r], i) => {
      o.position.set(r[0], r[1], r[2]); o.rotation.set(0, r[3], 0); o.scale.set(1, 1, 1); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
    });
    m.computeBoundingSphere();
    m.castShadow = true; m.name = 'rails'; scene.add(m); railMeshes.push(m);
  }
  return { meshes, railMeshes };
}

export function surfaceAt(grid, x, z) {
  const r = nearestRoad(x, z);
  if (r && r.dist < 0.6) {
    const t = ROAD_TYPES[r.road.type];
    return { y: r.y, grip: t.grip, type: r.road.type, label: t.label, road: true };
  }
  const y = gridH(grid, x, z);
  const land = landUse(x, z);
  if (land === LAND.PADDY) return { y, grip: 0.5, type: 'dirt', label: 'Sawah', road: false };
  if (land === LAND.URBAN || land === LAND.HIGHRISE || land === LAND.INDUSTRY || land === LAND.OLDTOWN)
    return { y, grip: 0.82, type: 'paving', label: 'Pelataran', road: false };
  return { y, grip: 0.66, type: 'grass', label: 'Off-road', road: false };
}
