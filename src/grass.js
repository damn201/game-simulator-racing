// Bilah rumput GPU: petak instanced yang mengikuti kamera, tinggi dibaca dari tekstur medan.
// Bergoyang tertiup angin, rebah dilindas mobil, dan tembus cahaya saat melawan matahari.
import * as THREE from 'three';
import { WORLD, ZONES, ROADS, riverDist, coastZ, westX } from './layout.js';
import { gridH, uniforms } from './terrain.js';
import { mulberry32, fbm } from './util.js';

const STEP = 2;

// Tekstur R = tinggi, G = boleh ditumbuhi rumput.
function fieldTexture(grid, occupied) {
  const nx = (WORLD.maxX - WORLD.minX) / STEP + 1, nz = (WORLD.maxZ - WORLD.minZ) / STEP + 1;
  const height = new Float32Array(nx * nz), mask = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) height[j * nx + i] = gridH(grid, WORLD.minX + i * STEP, WORLD.minZ + j * STEP);
  const inR = (r, x, z, m) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i, x = WORLD.minX + i * STEP, z = WORLD.minZ + j * STEP, y = height[k];
    if (y < 0.8 || y > 82 || inR(ZONES.city, x, z, 2) || inR(ZONES.paddy, x, z, 3)) continue;
    if (Math.min(coastZ(x) - z, x - westX(z)) < 62 || riverDist(x, z) < 27) continue;
    if (Math.hypot(height[k + 1] - height[k - 1], height[k + nx] - height[k - nx]) / (2 * STEP) > 0.75) continue;
    if (fbm(x / 55, z / 55) > 0.68) continue; // bercak tanah, sama dengan medan
    mask[k] = 255;
  }
  const clearDisc = (cx, cz, r) => {
    for (let j = Math.ceil((cz - r - WORLD.minZ) / STEP); j <= (cz + r - WORLD.minZ) / STEP; j++)
      for (let i = Math.ceil((cx - r - WORLD.minX) / STEP); i <= (cx + r - WORLD.minX) / STEP; i++)
        if (i >= 0 && j >= 0 && i < nx && j < nz && Math.hypot(WORLD.minX + i * STEP - cx, WORLD.minZ + j * STEP - cz) <= r) mask[j * nx + i] = 0;
  };
  for (const road of ROADS) for (let i = 1; i < road.pts.length; i++) {
    const a = road.pts[i - 1], b = road.pts[i];
    for (let t = 0; t <= 1; t += 0.5) clearDisc(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, road.w / 2 + 1.6);
  }
  for (const [x, z, r] of occupied) clearDisc(x, z, r * 0.85);
  const data = new Uint16Array(nx * nz * 2), H = THREE.DataUtils.toHalfFloat;
  for (let k = 0; k < nx * nz; k++) { data[k * 2] = H(height[k]); data[k * 2 + 1] = H(mask[k] / 255); }
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RGFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return { tex, nx, nz };
}

function bladeGeometry(count, size) {
  const g = new THREE.InstancedBufferGeometry();
  // 4 tingkat: melebar di pangkal, meruncing di ujung
  const p = [], idx = [], SEG = 3;
  for (let s = 0; s < SEG; s++) { const t = s / SEG, w = 0.5 * (1 - t * t * 0.8); p.push(-w, t, 0, w, t, 0); }
  p.push(0, 1, 0);
  for (let s = 0; s < SEG - 1; s++) { const a = s * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  idx.push((SEG - 1) * 2, (SEG - 1) * 2 + 1, SEG * 2);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(p.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  const seed = new Float32Array(count * 4), rnd = mulberry32(555);
  // rumpun: bilah bergerombol di sekitar pusat acak
  for (let i = 0; i < count; i += 7) {
    const cx = rnd(), cz = rnd(), tall = rnd();
    for (let k = 0; k < 7 && i + k < count; k++) seed.set([(cx + (rnd() - 0.5) * 0.6 / size + 1) % 1, (cz + (rnd() - 0.5) * 0.6 / size + 1) % 1, tall * 0.6 + rnd() * 0.4, rnd()], (i + k) * 4);
  }
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = count;
  return g;
}

export class GrassField {
  constructor(scene, grid, occupied) {
    const SIZE = 70;
    this.max = 90000;
    const field = fieldTexture(grid, occupied);
    this.u = {
      tField: { value: field.tex }, uDim: { value: new THREE.Vector2(field.nx, field.nz) }, uMin: { value: new THREE.Vector2(WORLD.minX, WORLD.minZ) },
      uCenter: { value: new THREE.Vector2() }, uSize: { value: SIZE }, uCar: { value: new THREE.Vector3(0, -999, 0) },
    };
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.78, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u, {
        uTime: uniforms.uTime, uSnow: uniforms.uSnow, uDry: uniforms.uDry, uAutumn: uniforms.uAutumn, uSpring: uniforms.uSpring,
        uSunTrans: uniforms.uSunTrans, uSunDirV: uniforms.uSunDirV,
      });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 aSeed; uniform sampler2D tField; uniform vec2 uDim, uMin, uCenter; uniform float uSize, uTime, uSnow, uSpring; uniform vec3 uCar;
varying float vT; varying vec2 vRnd;
float gnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=fract(sin(dot(i,vec2(127.1,311.7)))*43758.5453), b=fract(sin(dot(i+vec2(1,0),vec2(127.1,311.7)))*43758.5453);
  float c=fract(sin(dot(i+vec2(0,1),vec2(127.1,311.7)))*43758.5453), d=fract(sin(dot(i+vec2(1,1),vec2(127.1,311.7)))*43758.5453);
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }`)
        .replace('#include <beginnormal_vertex>', `
vec2 base = aSeed.xy*uSize;
vec2 wp = base + floor((uCenter-base)/uSize+0.5)*uSize;
vec4 fld = texture2D(tField, ((wp-uMin)/${STEP.toFixed(1)}+0.5)/uDim);
float far_ = distance(wp,uCenter)/(uSize*0.5);
float patchN = gnoise(wp*0.11);
float grow = smoothstep(0.55,0.95,fld.g) * (1.0-smoothstep(0.62,1.0,far_)) * (1.0-uSnow*0.7);
float bh = (0.16 + aSeed.z*0.34) * (0.55 + patchN*0.95) * grow;
float ang = aSeed.w*6.2831853;
vec2 side = vec2(cos(ang), sin(ang)), fwd = vec2(-side.y, side.x);
vec3 objectNormal = normalize(vec3(fwd.x*0.35 + side.x*position.x*0.5, 1.0, fwd.y*0.35 + side.y*position.x*0.5));`)
        .replace('#include <begin_vertex>', `
float t = position.y;
float gust = gnoise(wp*0.045 + vec2(uTime*0.55, uTime*0.21));
vec2 wind = vec2(0.8,0.45)*(gust*0.55 + sin(uTime*2.3 + wp.x*0.7 + wp.y*0.45 + aSeed.w*3.0)*0.12*(0.4+gust));
vec2 away = wp - uCar.xz; float dc = length(away);
float press = (1.0-smoothstep(1.3,2.8,dc)) * (1.0-smoothstep(0.8,2.0,abs(fld.r-uCar.y)));
vec2 bend = fwd*(aSeed.w-0.5)*0.7 + wind + (away/max(dc,0.01))*press*1.8;
vec3 transformed;
transformed.xz = wp + side*position.x*0.055 + bend*t*t*bh;
transformed.y = fld.r - 0.02 + t*bh*(1.0 - 0.28*t*min(length(bend),1.0))*(1.0-press*0.7);
if(bh < 0.03) transformed = vec3(0.0,-1000.0,0.0);
vT = t; vRnd = vec2(aSeed.z, fract(aSeed.w*7.31 + aSeed.x*13.0));`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float uSnow, uDry, uAutumn, uSpring; uniform vec3 uSunTrans, uSunDirV; varying float vT; varying vec2 vRnd;`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
normal = normalize(vNormal);`)
        .replace('#include <map_fragment>', `
vec3 bc = mix(vec3(0.022,0.052,0.010), vec3(0.17,0.29,0.045), vT) * (0.7 + vRnd.y*0.6);
float bl = dot(bc, vec3(0.3,0.6,0.1));
bc = mix(bc, bl*vec3(2.1,1.5,0.5), clamp(uDry*0.8 + uAutumn*0.6, 0.0, 1.0)*(0.5+0.5*vRnd.x));
bc = mix(bc, vec3(0.6,0.66,0.76), uSnow*smoothstep(0.35,1.0,vT));
if(uSpring > 0.01 && vRnd.y > 0.975 && vT > 0.7) bc = mix(bc, vRnd.x > 0.5 ? vec3(0.75,0.62,0.08) : vec3(0.75,0.72,0.8), uSpring);
diffuseColor.rgb = bc;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float back = pow(max(dot(-normalize(vViewPosition), uSunDirV), 0.0), 4.0);
totalEmissiveRadiance += diffuseColor.rgb * uSunTrans * vec3(1.0,1.0,0.55) * (back*2.2 + 0.07) * vT;`);
    };
    this.mesh = new THREE.Mesh(bladeGeometry(this.max, SIZE), mat);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.name = 'grass_blades';
    this.grid = grid; this.dir = new THREE.Vector3();
    scene.add(this.mesh);
  }

  setCount(n) { this.count = Math.min(n, this.max); this.mesh.geometry.instanceCount = this.count; }

  update(camera, carPos) {
    camera.getWorldDirection(this.dir);
    const p = camera.position;
    this.u.uCenter.value.set(p.x + this.dir.x * 20, p.z + this.dir.z * 20);
    this.u.uCar.value.copy(carPos);
    this.mesh.visible = this.count > 0 && p.y - gridH(this.grid, p.x, p.z) < 35;
  }
}

