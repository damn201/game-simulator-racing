// Langit (hamburan atmosfer), awan volumetrik ray-march, pencahayaan siang/senja/malam,
// dan air dengan refleksi planar, refraksi, serta busa pantai.
import * as THREE from 'three';
import { uniforms } from './terrain.js';
import { WORLD, RIVER, riverDist, segDist } from './layout.js';

const NOISE_GLSL = `
float hash13(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float noise3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x), mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x), mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

export function makeSky() {
  const u = {
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uTime: uniforms.uTime, uNight: { value: 0 },
    uCover: { value: 0.46 }, uSteps: { value: 24 }, uFog: { value: new THREE.Color() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.0); gl_Position=p.xyww; }`,
    fragmentShader: `
precision highp float;
uniform vec3 uSun, uFog; uniform float uTime, uNight, uCover; uniform int uSteps;
varying vec3 vDir;
${NOISE_GLSL}
float fbm3(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*noise3(p); p=p*2.13+1.7; a*=0.5; } return s; }
// hamburan tunggal Rayleigh + Mie (pendekatan analitik)
vec3 atmosphere(vec3 d, vec3 s){
  float mu=dot(d,s), up=max(d.y,0.0);
  vec3 betaR=vec3(5.5,13.0,22.4)*0.012;
  float mR=1.0/(up+0.12), mS=1.0/(max(s.y,0.0)+0.09);
  vec3 ext=exp(-betaR*mS*0.55);
  vec3 ray=(1.0-exp(-betaR*mR*0.75))*ext*(0.75*(1.0+mu*mu))*1.05;
  float g=0.76; float mie=(1.0-g*g)/pow(1.0+g*g-2.0*g*mu,1.5)*0.028;
  vec3 col=ray + vec3(1.0,0.86,0.66)*ext*mie*(0.4+mR*0.12);
  col+=vec3(0.35,0.16,0.06)*pow(1.0-up,6.0)*smoothstep(0.35,0.0,s.y)*(0.4+0.6*max(mu,0.0));
  return col;
}
float density(vec3 p){
  float h=(p.y-900.0)/520.0;
  vec3 q=p*0.00135+vec3(uTime*0.006,0.0,uTime*0.0025);
  float d=fbm3(q)-(1.0-uCover)*0.92;
  d-= (1.0-noise3(q*7.0))*0.07;
  return clamp(d*4.2,0.0,1.0)*smoothstep(0.0,0.18,h)*smoothstep(1.0,0.45,h);
}
void main(){
  vec3 d=normalize(vDir), s=normalize(uSun);
  vec3 col=atmosphere(d,s);
  float nk=smoothstep(0.5,0.92,uNight);
  float m=dot(d,s);
  col+=vec3(1.0,0.85,0.6)*smoothstep(0.99965,0.9999,m)*22.0*smoothstep(-0.02,0.08,d.y)*(1.0-nk);
  if(nk>0.0){
    vec3 nc=mix(vec3(0.014,0.022,0.055), vec3(0.002,0.004,0.016), clamp(d.y*1.6,0.0,1.0));
    vec3 sp=d*260.0; float st=hash13(floor(sp));
    nc+=vec3(0.9,0.95,1.0)*step(0.9965,st)*smoothstep(0.5,0.1,length(fract(sp)-0.5))*(0.6+0.4*sin(uTime*3.0+st*900.0))*step(0.02,d.y);
    nc+=vec3(0.8,0.86,1.0)*(smoothstep(0.99955,0.9997,m)*(0.75+0.35*noise3(d*220.0))*1.6 + pow(max(m,0.0),350.0)*0.12);
    col=mix(col,nc,nk);
  }
  if(d.y>0.015 && uSteps>0){
    float t0=900.0/d.y, t1=1420.0/d.y;
    t1=min(t1,t0+2600.0);
    float dt=(t1-t0)/float(uSteps);
    float jit=hash13(vec3(gl_FragCoord.xy,fract(uTime)));
    float T=1.0; vec3 L=vec3(0.0);
    vec3 sunC = mix(mix(vec3(1.5,0.62,0.3), vec3(1.25,1.18,1.08), smoothstep(0.05,0.5,s.y)), vec3(0.08,0.1,0.18), nk);
    vec3 amb = mix(mix(vec3(0.3,0.24,0.36), vec3(0.45,0.56,0.74), smoothstep(0.05,0.5,s.y)), vec3(0.012,0.018,0.04), nk);
    float phase=0.55+0.9*pow(max(dot(d,s),0.0),6.0);
    for(int i=0;i<64;i++){
      if(i>=uSteps || T<0.03) break;
      vec3 p=d*(t0+dt*(float(i)+jit));
      float dn=density(p);
      if(dn>0.005){
        float shade=density(p+s*90.0)+density(p+s*230.0);
        float light=exp(-shade*1.5);
        float a=1.0-exp(-dn*dt*0.011);
        L+=T*a*(sunC*light*phase + amb*(0.55+0.45*(p.y-900.0)/520.0));
        T*=1.0-a;
      }
    }
    float fade=exp(-t0*0.00011);
    col=mix(col, col*T+L, fade);
  }
  col=mix(col, uFog, smoothstep(0.075,-0.01,d.y));
  gl_FragColor=vec4(col,1.0);
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
  mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.name = 'sky';
  return { mesh, uniforms: u };
}

export function makeLights(scene) {
  const sun = new THREE.DirectionalLight('#ffffff', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera;
  c.left = c.bottom = -110; c.right = c.top = 110; c.near = 1; c.far = 700;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5; sun.shadow.radius = 2.5;
  const hemi = new THREE.HemisphereLight('#ffffff', '#444444', 0.7);
  scene.add(sun, sun.target, hemi);
  return { sun, hemi };
}

// ---------------- Air ----------------
function waterNormals() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  const waves = [];
  let seed = 9;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 22; i++) {
    const kx = Math.round((r() - 0.5) * 16) || 1, ky = Math.round((r() - 0.5) * 16);
    waves.push([kx, ky, r() * 6.3, 1 / Math.hypot(kx, ky)]);
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let dx = 0, dy = 0;
    for (const [kx, ky, ph, a] of waves) {
      const d = Math.cos((kx * x + ky * y) / S * Math.PI * 2 + ph) * a;
      dx += d * kx; dy += d * ky;
    }
    const nx = -dx * 0.16, ny = -dy * 0.16, l = Math.hypot(nx, ny, 1), i = (y * S + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

export function makeWater(grid, paddies) {
  // peta tinggi medan sebagai tekstur, untuk kedalaman & busa
  const data = new Uint8Array(grid.nx * grid.nz * 4);
  for (let i = 0; i < grid.h.length; i++) {
    const v = THREE.MathUtils.clamp((grid.h[i] + 16) / 32, 0, 1) * 255;
    // G,B = arah arus sungai (hulu -> hilir) untuk animasi normal
    const x = WORLD.minX + (i % grid.nx) * grid.step, z = WORLD.minZ + Math.floor(i / grid.nx) * grid.step;
    let fx = 0, fz = 0;
    const rd = riverDist(x, z);
    if (rd < 40) {
      let best = 1e9;
      for (let s = 0; s < RIVER.length - 1; s++) {
        const [d] = segDist(x, z, RIVER[s][0], RIVER[s][1], RIVER[s + 1][0], RIVER[s + 1][1]);
        if (d < best) { best = d; const l = Math.hypot(RIVER[s + 1][0] - RIVER[s][0], RIVER[s + 1][1] - RIVER[s][1]); fx = (RIVER[s + 1][0] - RIVER[s][0]) / l; fz = (RIVER[s + 1][1] - RIVER[s][1]) / l; }
      }
      const k = THREE.MathUtils.clamp((40 - rd) / 14, 0, 1) * THREE.MathUtils.clamp((600 - z) / 60, 0, 1);
      fx *= k; fz *= k;
    }
    data[i * 4] = v; data[i * 4 + 1] = 128 + fx * 127; data[i * 4 + 2] = 128 + fz * 127; data[i * 4 + 3] = 255;
  }
  const hmap = new THREE.DataTexture(data, grid.nx, grid.nz);
  hmap.magFilter = hmap.minFilter = THREE.LinearFilter; hmap.needsUpdate = true;

  const base = {
    tScene: { value: null }, tDepth: { value: null }, tRefl: { value: null }, tNormal: { value: waterNormals() }, tHeight: { value: hmap },
    uRes: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(0.3, 4000) }, uTime: uniforms.uTime,
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uDensity: { value: 0.0005 },
    uTexMat: { value: new THREE.Matrix4() }, uUseRefl: { value: 1 }, uDeep: { value: new THREE.Color('#053240') }, uNight: { value: 0 },
  };
  const mk = (paddy) => new THREE.ShaderMaterial({
    uniforms: { ...base, uPaddy: { value: paddy ? 1 : 0 } },
    vertexShader: `uniform float uTime, uPaddy; uniform mat4 uTexMat; uniform sampler2D tHeight;
varying vec3 vW; varying vec4 vRefl; varying float vViewZ; varying vec3 vWave; varying float vCrest;
void main(){ vec4 w=modelMatrix*vec4(position,1.0);
  vWave=vec3(0.0); vCrest=0.0;
  if(uPaddy<0.5){
    vec4 hm=texture2D(tHeight, (w.xz-vec2(${WORLD.minX}.0,${WORLD.minZ}.0))/vec2(${WORLD.maxX - WORLD.minX}.0,${WORLD.maxZ - WORLD.minZ}.0));
    float depth=max(16.0-hm.r*32.0, 0.0), river=length(hm.gb*2.0-1.0);
    float amp=smoothstep(0.4,7.0,depth)*(1.0-clamp(river,0.0,1.0))*(1.0-smoothstep(150.0,520.0,distance(w.xz,cameraPosition.xz)));
    vec2 p0=w.xz; vec2 grad=vec2(0.0); float hgt=0.0; vec2 shift=vec2(0.0);
    // tiga gelombang Gerstner
    for(int i=0;i<3;i++){
      vec2 dir = i==0 ? vec2(0.33,-0.944) : i==1 ? vec2(0.8,-0.6) : vec2(-0.35,-0.937);
      float L = i==0 ? 34.0 : i==1 ? 19.0 : 11.0;
      float A = (i==0 ? 0.3 : i==1 ? 0.15 : 0.075)*amp;
      float k=6.2831853/L, ph=k*dot(dir,p0) - sqrt(9.8*k)*uTime;
      hgt+=A*sin(ph); shift+=dir*A*0.8*cos(ph); grad+=dir*A*k*cos(ph);
    }
    w.xz+=shift; w.y+=hgt + sin(p0.x*0.21+uTime*1.6)*0.015;
    vWave=vec3(grad.x, hgt, grad.y); vCrest=smoothstep(0.16,0.45,hgt);
  }
  vW=w.xyz; vRefl=uTexMat*vec4(w.x,0.0,w.z,1.0); vec4 v=viewMatrix*w; vViewZ=-v.z; gl_Position=projectionMatrix*v; }`,
    fragmentShader: `
uniform sampler2D tScene,tDepth,tRefl,tNormal,tHeight; uniform vec2 uRes,uNearFar; uniform float uTime,uDensity,uPaddy,uUseRefl,uNight;
uniform vec3 uSun,uSunColor,uFog,uDeep; varying vec3 vW; varying vec4 vRefl; varying float vViewZ; varying vec3 vWave; varying float vCrest;
float linZ(float d){ float n=uNearFar.x,f=uNearFar.y; return n*f/(f-d*(f-n)); }
void main(){
  vec2 suv=gl_FragCoord.xy/uRes;
  float sceneZ=linZ(texture2D(tDepth,suv).x);
  if(sceneZ < vViewZ-0.02) discard;
  vec2 p=vW.xz;
  vec3 n1=texture2D(tNormal,p/23.0+vec2(uTime*0.022,uTime*0.013)).xyz*2.0-1.0;
  vec3 n2=texture2D(tNormal,p/7.3+vec2(-uTime*0.031,uTime*0.027)).xyz*2.0-1.0;
  float strength = uPaddy>0.5 ? 0.08 : 0.55;
  vec4 hm=texture2D(tHeight, (p-vec2(${WORLD.minX}.0,${WORLD.minZ}.0))/vec2(${WORLD.maxX - WORLD.minX}.0,${WORLD.maxZ - WORLD.minZ}.0));
  vec2 flow = uPaddy>0.5 ? vec2(0.0) : hm.gb*2.0-1.0;
  float fk=clamp(length(flow),0.0,1.0);
  float streak=0.0;
  if(fk>0.03){ // normal mengalir dua fase mengikuti arus
    float ph1=fract(uTime*0.45), ph2=fract(uTime*0.45+0.5), wgt=abs(1.0-2.0*ph1);
    vec3 a=texture2D(tNormal,p/6.0-flow*ph1*0.9).xyz*2.0-1.0;
    vec3 b=texture2D(tNormal,p/6.0-flow*ph2*0.9+0.37).xyz*2.0-1.0;
    vec3 f=mix(a,b,wgt);
    n2=mix(n2,f*1.5,fk);
    streak=smoothstep(0.35,0.75,abs(f.x)+abs(f.y))*fk;
  }
  vec3 N=normalize(vec3((n1.x+n2.x)*strength - vWave.x*1.6, 1.6, (n1.y+n2.y)*strength - vWave.z*1.6));
  vec3 V=normalize(cameraPosition-vW);
  float thick=max(sceneZ-vViewZ,0.0);
  // refraksi
  vec2 ruv=suv+N.xz*0.028*clamp(thick*0.25,0.0,1.0);
  if(linZ(texture2D(tDepth,ruv).x)<vViewZ) ruv=suv;
  thick=max(linZ(texture2D(tDepth,ruv).x)-vViewZ,0.0);
  vec3 refr=texture2D(tScene,ruv).rgb;
  float depthY = uPaddy>0.5 ? 0.2 : vW.y - (hm.r*32.0-16.0);
  float absorb=1.0-exp(-max(depthY,0.0)*0.28-thick*0.025);
  vec3 deep=uDeep*(1.0-uNight*0.85);
  if(uPaddy>0.5){ deep=vec3(0.09,0.075,0.035); absorb=0.45; }
  refr=mix(refr*vec3(0.72,0.95,0.93), deep, absorb);
  // refleksi planar
  vec3 R=reflect(-V,N); R.y=abs(R.y);
  vec3 refl=mix(uFog*1.05, uFog*vec3(0.45,0.62,0.95), clamp(R.y*2.2,0.0,1.0));
  if(uUseRefl>0.5 && uPaddy<0.5){ vec2 q=vRefl.xy/vRefl.w + N.xz*0.035; refl=texture2D(tRefl,clamp(q,0.001,0.999)).rgb; }
  float F=0.025+0.975*pow(1.0-max(dot(N,V),0.0),5.0);
  vec3 col=mix(refr,refl,clamp(F,0.0,1.0));
  // subsurface: cahaya menembus puncak ombak saat melawan matahari
  float sss = pow(max(dot(V, -normalize(vec3(uSun.x,-0.25,uSun.z))),0.0),3.0)*vCrest + vCrest*0.12;
  col += vec3(0.03,0.32,0.26)*uSunColor*sss*(1.0-uNight*0.9)*1.4;
  col = mix(col, vec3(0.7,0.8,0.82)*(1.0-uNight*0.8), streak*0.22);
  vec3 H=normalize(uSun+V);
  col+=uSunColor*pow(max(dot(N,H),0.0),420.0)*mix(5.0,0.6,smoothstep(0.5,0.9,uNight));
  if(uPaddy<0.5){
    float foamN=texture2D(tNormal,p/5.0+uTime*0.04).x;
    float band=smoothstep(1.1,0.05,depthY)*(0.5+0.5*sin(depthY*9.0-uTime*2.2));
    float foam=clamp(band*smoothstep(0.42,0.62,foamN)+smoothstep(0.18,0.0,depthY),0.0,1.0);
    col=mix(col, vec3(0.82,0.86,0.88)*(1.0-uNight*0.82), foam*0.85);
  }
  float fog=1.0-exp(-pow(vViewZ*uDensity,2.0));
  col=mix(col,uFog,fog);
  gl_FragColor=vec4(col,1.0);
}`,
  });
  const group = new THREE.Scene();
  const sea = new THREE.PlaneGeometry(2, 2, 230, 230); sea.rotateX(-Math.PI / 2);
  const sp = sea.attributes.position; // rapat di dekat kamera, renggang di kejauhan
  const warp = (u) => Math.sign(u) * (0.06 * Math.abs(u) + 0.94 * Math.abs(u) ** 3) * 2600;
  for (let i = 0; i < sp.count; i++) sp.setXYZ(i, warp(sp.getX(i)), 0, warp(sp.getZ(i)));
  const sm = new THREE.Mesh(sea, mk(false)); sm.name = 'water_sea'; sm.frustumCulled = false; group.add(sm);
  if (paddies.length) {
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
    const pos = [], idx = [];
    for (const p of paddies) {
      const n = pos.length / 3;
      const x0 = p.x - p.w / 2, x1 = p.x + p.w / 2, z0 = p.z - p.d / 2, z1 = p.z + p.d / 2;
      pos.push(x0, p.y, z0, x1, p.y, z0, x1, p.y, z1, x0, p.y, z1);
      idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pg.setIndex(idx);
    const pm = new THREE.Mesh(pg, mk(true)); pm.name = 'water_paddy'; group.add(pm);
  }
  return { scene: group, uniforms: base, follow: (p) => sm.position.set(Math.round(p.x / 1.5) * 1.5, 0, Math.round(p.z / 1.5) * 1.5) };
}
