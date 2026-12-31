// Properti hidup: lampu jalan + kerucut cahaya, perahu, burung, air terjun, daun & kunang-kunang.
import * as THREE from 'three';
import { GeoBuilder, C, mulberry32 } from './util.js';
import { uniforms, gridH } from './terrain.js';
import { LAKE } from './layout.js';
import { loopingParticles } from './particles.js';
import { chunked } from './lod.js';

export function buildProps(scene, grid, col, built) {
  const rnd = mulberry32(99);
  const o = new THREE.Object3D();

  // ---------- Lampu jalan ----------
  const pg = new GeoBuilder();
  pg.cylinder(0, 0, 0, 0.14, 0.09, 7.4, 8, C('#8b9197'));
  pg.box(0.85, 7.3, 0, 1.8, 0.1, 0.1, 0, C('#8b9197'));
  const headGeo = new THREE.BoxGeometry(0.75, 0.16, 0.34); headGeo.translate(1.7, 7.24, 0);
  const coneGeo = new THREE.ConeGeometry(3.6, 7.1, 20, 1, true); coneGeo.translate(1.7, 3.6, 0);
  const headMat = new THREE.MeshStandardMaterial({ color: '#cfd6dc', emissive: '#ffcf8a', emissiveIntensity: 0 });
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying float vH; varying vec3 vN; varying vec3 vV;
void main(){ vec4 w=instanceMatrix*vec4(position,1.0); vec4 mv=modelViewMatrix*w; vH=position.y/7.2; vN=normalize(normalMatrix*mat3(instanceMatrix)*normal); vV=-mv.xyz; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float uOpacity; varying float vH; varying vec3 vN; varying vec3 vV;
void main(){ float rim=pow(abs(dot(normalize(vN),normalize(vV))),2.0); float d=length(vV);
  gl_FragColor=vec4(1.0,0.76,0.45, uOpacity*rim*(0.15+0.85*vH*vH)*smoothstep(3.0,14.0,d)*(1.0-smoothstep(250.0,520.0,d))); }`,
  });
  const poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.4 });
  const poleGeo = pg.geometry();
  const lampPos = [], lampGroups = [], coneMeshes = [];
  for (const cell of chunked(built.lamps, ([x, , z]) => [x, z])) {
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, cell.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, cell.length), cones = new THREE.InstancedMesh(coneGeo, coneMat, cell.length);
    cell.forEach(([[x, y, z, rot]], i) => {
      o.position.set(x, y - 0.1, z); o.rotation.set(0, rot, 0); o.scale.setScalar(1); o.updateMatrix();
      poles.setMatrixAt(i, o.matrix); heads.setMatrixAt(i, o.matrix); cones.setMatrixAt(i, o.matrix);
      lampPos.push(new THREE.Vector3(x + Math.cos(rot) * 1.7, y + 6.9, z - Math.sin(rot) * 1.7));
      col.circle(x, z, 0.22, y + 7);
    });
    for (const m of [poles, heads, cones]) m.computeBoundingSphere();
    poles.castShadow = true; poles.name = 'lamp_poles'; heads.name = 'lamp_heads'; cones.name = 'lamp_cones';
    cones.visible = false;
    const group = new THREE.Group(); group.add(poles, heads, cones);
    scene.add(group);
    lampGroups.push({ group, sphere: poles.boundingSphere });
    coneMeshes.push(cones);
  }
  const lights = Array.from({ length: 4 }, () => { const l = new THREE.PointLight('#ffc27a', 0, 34, 1.6); scene.add(l); return l; });

  // ---------- Perahu nelayan ----------
  const hull = new GeoBuilder();
  const sec = [[-3.1, 0.05, 0.9], [-2.4, 0.7, 0.62], [-0.8, 1.05, 0.55], [0.8, 1.05, 0.55], [2.2, 0.75, 0.65], [3.3, 0.04, 1.15]];
  const white = new THREE.Color(1, 1, 1), wood = C('#8a6440');
  for (let i = 0; i < sec.length - 1; i++) {
    const [z0, w0, t0] = sec[i], [z1, w1, t1] = sec[i + 1];
    for (const s of [-1, 1]) {
      const a = [s * w0 * 0.45, -0.25, z0], b = [s * w1 * 0.45, -0.25, z1], c = [s * w1, t1, z1], d = [s * w0, t0, z0];
      if (s > 0) hull.quad(b, a, d, c, [0, 0, 1, 1], white); else hull.quad(a, b, c, d, [0, 0, 1, 1], white);
    }
    hull.quad([-w0 * 0.85, t0 - 0.25, z0], [-w1 * 0.85, t1 - 0.25, z1], [w1 * 0.85, t1 - 0.25, z1], [w0 * 0.85, t0 - 0.25, z0], [0, 0, 1, 1], wood);
  }
  hull.box(0, 0.3, -1.3, 1.3, 0.85, 1.4, 0, C('#e9e2cf'));
  hull.box(0, 1.15, -1.3, 1.6, 0.1, 1.7, 0, C('#35608a'));
  hull.cylinder(0, 0.3, 0.6, 0.06, 0.05, 3.2, 6, wood);
  hull.box(0, 3.0, 0.95, 0.04, 0.5, 0.7, 0, C('#c0261c'));
  const boatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  const boats = new THREE.InstancedMesh(hull.geometry(), boatMat, built.boats.length);
  const palette = ['#2e7fb0', '#c8452e', '#e8b23a', '#3f8f5a', '#f0ede4', '#7a4f9e'];
  built.boats.forEach(([x, z], i) => { boats.setColorAt(i, C(palette[i % palette.length])); col.circle(x, z, 1.8, 2); });
  boats.castShadow = true; boats.name = 'boats'; boats.frustumCulled = false;
  scene.add(boats);

  // ---------- Burung ----------
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.35, -1, 0, -0.15, 0, 0, -0.2, 0, 0, 0.35, 0, 0, -0.2, 1, 0, -0.15], 3));
  const birdMat = new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime }, side: THREE.DoubleSide,
    vertexShader: `uniform float uTime; void main(){ vec3 p=position; float ph=instanceMatrix[3].x*0.7+instanceMatrix[3].z*0.3;
  p.y += abs(p.x)*sin(uTime*7.0+ph)*0.55; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.0); }`,
    fragmentShader: `void main(){ gl_FragColor=vec4(0.02,0.022,0.028,1.0); }`,
  });
  const flocks = [[-600, 650, 30], [-200, -470, 75], [500, 150, 85], [-620, 200, 34], [650, -550, 160]];
  const birds = new THREE.InstancedMesh(bg, birdMat, flocks.length * 14);
  const birdData = [];
  flocks.forEach(([x, z, y]) => { for (let i = 0; i < 14; i++) birdData.push({ x, z, y: y + rnd() * 9, r: 25 + rnd() * 35, a: rnd() * 1.6, s: 0.2 + rnd() * 0.08 }); });
  birds.frustumCulled = false; birds.name = 'birds';
  scene.add(birds);

  // ---------- Air terjun di danau hulu ----------
  let top = null;
  for (let d = LAKE.r - 14; d < LAKE.r + 90; d += 2) {
    const h = gridH(grid, LAKE.x, LAKE.z - d);
    if (h > 16) { top = new THREE.Vector3(LAKE.x, h + 0.5, LAKE.z - d); break; }
  }
  if (!top) top = new THREE.Vector3(LAKE.x, 18, LAKE.z - LAKE.r);
  loopingParticles(scene, {
    count: 5200, color: '#dcecf2', size: 1.0, extra: { uFocus: { value: top } },
    vertex: `float t=fract(seed.x+uTime*0.42);
  float fall=t*t;
  float lane=(seed.y-0.5)*(seed.y<0.5?1.0:1.4);
  p=uFocus+vec3(lane*8.0*(1.0+t*0.8)+sin(t*9.0+seed.w*20.0)*0.5, -(uFocus.y)*fall, t*13.0+(seed.z-0.5)*2.5+sin(seed.y*31.0)*1.2);
  s=0.3+seed.w*seed.w*1.3+t*1.2; a=(0.16+0.3*step(0.8,fract(seed.y*17.0)))*(1.0-smoothstep(0.85,1.0,t))*smoothstep(0.0,0.06,t);`,
  });
  loopingParticles(scene, {
    count: 500, color: '#eaf4f8', size: 5, extra: { uFocus: { value: new THREE.Vector3(top.x, 0, top.z + 13) } },
    vertex: `float t=fract(seed.x+uTime*0.28); float ang=seed.y*6.283;
  p=uFocus+vec3(cos(ang)*(2.0+t*10.0)*seed.z, t*5.0*seed.w+0.3, sin(ang)*(1.0+t*7.0)*seed.z);
  s=2.0+t*6.0; a=0.2*(1.0-t);`,
  });

  // ---------- Daun gugur & kunang-kunang di sekitar pemain ----------
  const focus = { value: new THREE.Vector3() };
  const leaves = loopingParticles(scene, {
    count: 420, color: '#8a9a2e', size: 0.14, extra: { uFocus: focus },
    vertex: `vec3 base=seed.xyz*vec3(90.0,14.0,90.0); base.y-=uTime*(0.6+seed.w); base.x+=uTime*1.7+sin(uTime*1.5+seed.w*20.0);
  p=mod(base-uFocus+vec3(45.0,0.0,45.0), vec3(90.0,14.0,90.0))+uFocus-vec3(45.0,1.0,45.0); a=0.9;`,
  });
  const flies = loopingParticles(scene, {
    count: 360, color: '#d8ff6a', size: 0.22, additive: true, extra: { uFocus: focus },
    vertex: `vec3 base=seed.xyz*vec3(80.0,4.0,80.0); base+=vec3(sin(uTime*0.6+seed.w*30.0),sin(uTime+seed.x*20.0)*0.4,cos(uTime*0.5+seed.y*25.0))*1.5;
  p=mod(base-uFocus+vec3(40.0,0.0,40.0), vec3(80.0,4.0,80.0))+uFocus-vec3(40.0,-0.3,40.0); a=pow(0.5+0.5*sin(uTime*2.5+seed.w*40.0),3.0);`,
  });

  const snow = loopingParticles(scene, {
    count: 3400, color: '#f4f8ff', size: 0.085, extra: { uFocus: focus },
    vertex: `vec3 base=seed.xyz*vec3(64.0,22.0,64.0); base.y-=uTime*(1.1+seed.w); base.x+=uTime*0.7+sin(uTime*1.1+seed.w*30.0)*0.8; base.z+=cos(uTime*0.9+seed.x*40.0)*0.8;
  p=mod(base-uFocus+vec3(32.0,0.0,32.0), vec3(64.0,22.0,64.0))+uFocus-vec3(32.0,2.0,32.0); a=0.9;`,
  });
  snow.visible = false;

  let lampTimer = 0, night = 0, season = null;
  const fliesOn = () => night > 0.8 && !season?.snow;
  return {
    lampGroups,
    lamps: lights,
    setSeason(sn) {
      season = sn;
      leaves.material.uniforms.uColor.value.set(sn.fall);
      leaves.material.uniforms.uAlpha.value = sn.fallAlpha;
      snow.visible = !!sn.snow;
      flies.visible = fliesOn();
    },
    setNight(v) {
      night = v;
      headMat.emissiveIntensity = v * 5;
      coneMat.uniforms.uOpacity.value = v > 0.8 ? 0.09 : v * 0.05;
      for (const c of coneMeshes) c.visible = v > 0.2;
      flies.visible = fliesOn(); leaves.visible = v < 0.8;
    },
    update(t, dt, playerPos) {
      focus.value.copy(playerPos);
      for (const [i, [x, z, rot]] of built.boats.entries()) {
        o.position.set(x, 0.05 + Math.sin(t * 1.2 + i) * 0.12, z);
        o.rotation.set(Math.sin(t * 0.9 + i * 2.1) * 0.035, rot, Math.sin(t * 1.4 + i) * 0.07);
        o.scale.setScalar(1); o.updateMatrix(); boats.setMatrixAt(i, o.matrix);
      }
      boats.instanceMatrix.needsUpdate = true;
      birdData.forEach((b, i) => {
        const a = b.a + t * b.s + (i % 14) * 0.02;
        o.position.set(b.x + Math.cos(a) * b.r, b.y + Math.sin(t * 0.7 + i) * 2, b.z + Math.sin(a) * b.r);
        o.rotation.set(0, -a, 0); o.scale.setScalar(0.9); o.updateMatrix(); birds.setMatrixAt(i, o.matrix);
      });
      birds.instanceMatrix.needsUpdate = true;
      birds.visible = night < 0.8;
      lampTimer -= dt;
      if (lampTimer <= 0) {
        lampTimer = 0.25;
        const near = lampPos.map((p) => [p.distanceToSquared(playerPos), p]).sort((a, b) => a[0] - b[0]);
        lights.forEach((l, i) => { if (near[i]) l.position.copy(near[i][1]); l.intensity = night > 0.3 ? 95 * night : 0; });
      }
    },
  };
}
