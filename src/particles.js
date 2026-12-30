// Partikel GPU: posisi dihitung di vertex shader dari atribut kelahiran.
import * as THREE from 'three';
import { uniforms } from './terrain.js';

export class GPUParticles {
  constructor(scene, { max = 4000, additive = false, gravity = -2, drag = 1.6, shape = 'soft' } = {}) {
    this.max = max; this.next = 0; this.dirty = false;
    const g = new THREE.BufferGeometry();
    const mk = (n) => new THREE.BufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
    this.a = { position: mk(3), vel: mk(3), color: mk(3), data: mk(4) };
    for (const k in this.a) g.setAttribute(k, this.a[k]);
    this.a.data.array.fill(-100);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: uniforms.uTime, uScale: { value: 600 }, uGravity: { value: gravity }, uDrag: { value: drag }, uLight: { value: 1 } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec3 vel, color; attribute vec4 data; uniform float uTime,uScale,uGravity,uDrag; varying vec3 vC; varying float vA;
void main(){
  float age=uTime-data.x, life=data.y;
  if(age<0.0||age>life){ gl_Position=vec4(2.0,2.0,2.0,1.0); gl_PointSize=0.0; return; }
  float k=age/life;
  vec3 p=position + vel*(1.0-exp(-uDrag*age))/uDrag + vec3(0.0,0.5*uGravity*age*age,0.0);
  vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv;
  gl_PointSize=min(data.z*(1.0+data.w*k)*uScale/max(-mv.z,0.1),420.0);
  vC=color; vA=smoothstep(0.0,0.08,k)*(1.0-k)*smoothstep(0.6,3.0,-mv.z);
}`,
      fragmentShader: `uniform float uLight; varying vec3 vC; varying float vA;
void main(){ vec2 q=gl_PointCoord-0.5; float d=length(q)*2.0; if(d>1.0) discard;
  float a=${shape === 'spark' ? 'pow(1.0-d,2.0)*2.0' : '(1.0-d*d)*0.55'};
  gl_FragColor=vec4(vC*${additive ? '1.0' : 'uLight'}, a*vA); }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; this.points.name = 'particles';
    scene.add(this.points);
  }

  emit(p, v, color, life, size, grow = 1.5, delay = 0) {
    const i = this.next; this.next = (i + 1) % this.max;
    this.a.position.setXYZ(i, p.x, p.y, p.z);
    this.a.vel.setXYZ(i, v.x, v.y, v.z);
    this.a.color.setXYZ(i, color.r, color.g, color.b);
    this.a.data.setXYZW(i, uniforms.uTime.value + delay, life, size, grow);
    this.dirty = true;
  }

  flush() {
    if (!this.dirty) return;
    for (const k in this.a) this.a[k].needsUpdate = true;
    this.dirty = false;
  }
}

// Air terjun & daun/kunang-kunang: sepenuhnya prosedural di GPU.
export function loopingParticles(scene, { count, vertex, color, size, additive = false, extra = {} }) {
  const g = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uColor: { value: new THREE.Color(color) }, uScale: { value: 600 }, uAlpha: { value: 1 }, ...extra },
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `attribute vec4 seed; uniform float uTime,uScale; uniform vec3 uFocus; varying float vA;
void main(){ vec3 p; float s=${size.toFixed(3)}; float a=1.0;
${vertex}
  vec4 mv=viewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=min(s*uScale/max(-mv.z,0.1),200.0); vA=a; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying float vA;
void main(){ float d=length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard; gl_FragColor=vec4(uColor,(1.0-d*d)*vA*uAlpha); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false; pts.name = 'particles';
  scene.add(pts);
  return pts;
}
