// Pipeline: refleksi planar -> scene HDR + depth -> air (refraksi) -> AO, volumetric light,
// motion blur, bloom, tone mapping.
import * as THREE from 'three';

const VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;

function pass(fragmentShader, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false });
}

export class Pipeline {
  constructor(renderer, scene, camera, water) {
    Object.assign(this, { renderer, scene, camera, water });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const hdr = { type: THREE.HalfFloatType };
    this.rtScene = new THREE.WebGLRenderTarget(4, 4, { ...hdr, samples: 4 });
    this.rtScene.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.rtComp = new THREE.WebGLRenderTarget(4, 4, hdr);
    this.rtRefl = new THREE.WebGLRenderTarget(4, 4, hdr);
    this.rtAO = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.rtFog = new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false });
    this.bloom = Array.from({ length: 5 }, () => new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false }));
    this.mirror = new THREE.PerspectiveCamera();
    this.prevVP = new THREE.Matrix4();
    this.opts = { refl: true, ao: true, rays: true, blur: true, vfog: true };

    this.fog = pass(`
precision highp sampler2DShadow;
uniform sampler2D tDepth; uniform sampler2DShadow tShadow; uniform mat4 uInvVP, uShadowMat;
uniform vec3 uCamPos, uSunDir, uSunCol, uAmb, uHeadPos, uHeadDir; uniform vec4 uLights[4];
uniform float uDensity, uBase, uTime, uHead; varying vec2 vUv;
float h13(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x), mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x), mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){
  float d=texture2D(tDepth,vUv).x;
  vec4 wp=uInvVP*vec4(vUv*2.0-1.0,d*2.0-1.0,1.0); wp/=wp.w;
  vec3 rv=wp.xyz-uCamPos; float len=length(rv); vec3 rd=rv/len;
  float maxD = d>=0.99999 ? 170.0 : min(len,170.0);
  float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
  float mu=dot(rd,uSunDir), g=0.6;
  float phase=(1.0-g*g)/pow(1.0+g*g-2.0*g*mu,1.5)*0.28;
  vec3 S=vec3(0.0); float T=1.0;
  const float N=20.0;
  for(float i=0.0;i<N;i+=1.0){
    float a0=i/N, a1=(i+1.0)/N, am=(i+jit)/N;
    float t=maxD*am*am, ds=maxD*(a1*a1-a0*a0);
    vec3 p=uCamPos+rd*t;
    float dens=uDensity*exp(-max(p.y-uBase,0.0)*0.11)*(0.25+1.5*n3(p*0.05+vec3(uTime*0.12,0.0,uTime*0.05)));
    vec4 sc=uShadowMat*vec4(p,1.0); sc.xyz/=sc.w;
    float lit=1.0;
    if(sc.x>0.0&&sc.x<1.0&&sc.y>0.0&&sc.y<1.0&&sc.z<1.0) lit=texture(tShadow, vec3(sc.xy, sc.z-0.0015));
    vec3 L=uSunCol*phase*lit + uAmb;
    for(int j=0;j<4;j++){ vec3 dl=uLights[j].xyz-p; float r2=dot(dl,dl);
      L+=vec3(1.0,0.68,0.36)*uLights[j].w*9.0/(3.0+r2) * smoothstep(0.35,0.8,dl.y/sqrt(r2+0.01)); }
    if(uHead>0.0){ vec3 hp=p-uHeadPos; float hl=length(hp);
      L+=vec3(0.75,0.85,1.0)*uHead*smoothstep(0.88,0.985,dot(hp/max(hl,0.01),uHeadDir))*14.0/(6.0+hl*hl*0.12); }
    float a=1.0-exp(-dens*ds);
    S+=T*a*L; T*=1.0-a;
  }
  gl_FragColor=vec4(S,T);
}`, {
      tDepth: { value: null }, tShadow: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uShadowMat: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() },
      uHeadPos: { value: new THREE.Vector3() }, uHeadDir: { value: new THREE.Vector3(0, 0, 1) }, uHead: { value: 0 },
      uLights: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uDensity: { value: 0 }, uBase: { value: 5 }, uTime: { value: 0 },
    });

    this.copy = pass(`uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor=texture2D(t,vUv); }`, { t: { value: null } });

    this.ao = pass(`
uniform sampler2D tDepth; uniform mat4 uInvProj, uProj; uniform vec2 uRes; varying vec2 vUv;
vec3 vpos(vec2 uv){ float d=texture2D(tDepth,uv).x; vec4 p=uInvProj*vec4(uv*2.0-1.0,d*2.0-1.0,1.0); return p.xyz/p.w; }
void main(){
  float d=texture2D(tDepth,vUv).x; if(d>=0.99999){ gl_FragColor=vec4(1.0); return; }
  vec3 p=vpos(vUv);
  if(-p.z>220.0){ gl_FragColor=vec4(1.0); return; }
  vec2 e=1.0/uRes;
  vec3 dx=vpos(vUv+vec2(e.x,0.0))-p, dx2=p-vpos(vUv-vec2(e.x,0.0));
  vec3 dy=vpos(vUv+vec2(0.0,e.y))-p, dy2=p-vpos(vUv-vec2(0.0,e.y));
  if(abs(dx2.z)<abs(dx.z)) dx=dx2; if(abs(dy2.z)<abs(dy.z)) dy=dy2;
  vec3 n=normalize(cross(dx,dy));
  float rnd=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
  float radius=1.3, occ=0.0;
  for(int i=0;i<12;i++){
    float a=(float(i)+rnd)*2.39996, r=sqrt((float(i)+0.5)/12.0);
    vec2 off=vec2(cos(a),sin(a))*r*radius*vec2(uProj[0][0],uProj[1][1])*0.5/-p.z;
    off=clamp(off,vec2(-0.08),vec2(0.08));
    vec3 v=vpos(vUv+off)-p; float l=length(v);
    occ+=max(dot(n,v/(l+1e-4))-0.08,0.0)*smoothstep(radius*2.0,radius*0.3,l);
  }
  float ao=clamp(1.0-occ/12.0*2.2,0.0,1.0);
  gl_FragColor=vec4(vec3(mix(ao,1.0,smoothstep(120.0,220.0,-p.z))),1.0);
}`, { tDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() } });

    this.down = pass(`uniform sampler2D t; uniform vec2 uTexel; uniform float uThresh; varying vec2 vUv;
void main(){ vec3 c=vec3(0.0); float w=0.0;
  for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ float k=(i==0?2.0:1.0)*(j==0?2.0:1.0); c+=min(texture2D(t,vUv+vec2(i,j)*uTexel*1.5).rgb,vec3(30.0))*k; w+=k; }
  c/=w;
  if(uThresh>0.0){ float l=max(c.r,max(c.g,c.b)); c*=max(l-uThresh,0.0)/(l+1e-4); }
  gl_FragColor=vec4(c,1.0); }`, { t: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 0 } });

    this.final = pass(`
uniform sampler2D tColor,tDepth,tAO,tFog,tB0,tB1,tB2,tB3,tB4; uniform float uFogOn;
uniform mat4 uInvVP, uPrevVP; uniform vec2 uSunUv, uRes; uniform float uRays, uBlur, uExposure, uTime, uBoost, uAO, uUnder;
uniform vec3 uRayColor; varying vec2 vUv;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
void main(){
  float d=texture2D(tDepth,vUv).x;
  // motion blur dari reproyeksi kamera
  vec4 w=uInvVP*vec4(vUv*2.0-1.0,d*2.0-1.0,1.0); w/=w.w;
  vec4 pp=uPrevVP*w; vec2 vel=(vUv-(pp.xy/pp.w*0.5+0.5))*uBlur;
  float focus=smoothstep(0.12,0.5,distance(vUv,vec2(0.5,0.36)));
  vel*=focus; float vl=length(vel); if(vl>0.035) vel*=0.035/vl;
  vec3 col=vec3(0.0);
  float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
  if(vl>0.0008){ for(int i=0;i<8;i++) col+=texture2D(tColor,vUv-vel*((float(i)+jit)/8.0-0.5)).rgb; col/=8.0; }
  else col=texture2D(tColor,vUv).rgb;
  // aberasi halus saat nitro
  if(uBoost>0.01){ vec2 o=(vUv-0.5)*0.008*uBoost; col.r=mix(col.r,texture2D(tColor,vUv+o).r,0.7); col.b=mix(col.b,texture2D(tColor,vUv-o).b,0.7); }
  // AO
  if(uAO>0.5){ vec2 e=1.0/uRes; float a=0.0;
    for(int i=-1;i<=2;i++) for(int j=-1;j<=2;j++) a+=texture2D(tAO,vUv+(vec2(i,j)-0.5)*e*1.6).r;
    col*=a/16.0; }
  // volumetric fog (setengah resolusi, dihaluskan)
  if(uFogOn>0.5){ vec2 e=1.0/uRes; vec4 f=vec4(0.0);
    for(int i=-1;i<=2;i++) for(int j=-1;j<=2;j++) f+=texture2D(tFog,vUv+(vec2(i,j)-0.5)*e);
    f/=16.0; col=col*f.a+f.rgb; }
  // volumetric light (god rays) dari piksel langit menuju matahari
  if(uRays>0.001){
    vec2 delta=(uSunUv-vUv)/32.0; vec2 uv=vUv+delta*jit; float acc=0.0, dec=1.0;
    for(int i=0;i<32;i++){
      uv+=delta;
      if(uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0) break;
      float sky=step(0.999995,texture2D(tDepth,uv).x);
      float lum=dot(texture2D(tColor,uv).rgb,vec3(0.3,0.6,0.1));
      acc+=sky*smoothstep(0.55,2.5,lum)*dec; dec*=0.945;
    }
    col+=uRayColor*acc*0.045*uRays;
  }
  vec3 bl=texture2D(tB0,vUv).rgb*0.55+texture2D(tB1,vUv).rgb*0.7+texture2D(tB2,vUv).rgb*0.8+texture2D(tB3,vUv).rgb*0.7+texture2D(tB4,vUv).rgb*0.6;
  col+=bl*0.2;
  col*=uExposure;
  if(uUnder>0.0) col=mix(col,vec3(0.02,0.16,0.2),uUnder);
  col=aces(col);
  // grading gotik: warna pudar dan bayangan kebiruan, warna hangat (api, lampu) tetap hidup
  float l=dot(col,vec3(0.299,0.587,0.114));
  col=mix(vec3(l),col,mix(0.55,1.08,smoothstep(0.1,0.42,col.r-col.b)));
  col*=mix(vec3(0.86,0.98,1.13), vec3(1.04,1.0,0.94), smoothstep(0.06,0.6,l));
  col=mix(col, col*col*(3.0-2.0*col), 0.28);
  col*=1.0-0.46*pow(distance(vUv,vec2(0.5))*1.35,2.6);
  col=pow(col,vec3(1.0/2.2));
  col+=(fract(sin(dot(gl_FragCoord.xy+uTime,vec2(12.9898,78.233)))*43758.5453)-0.5)/55.0;
  gl_FragColor=vec4(col,1.0);
}`, {
      tColor: { value: null }, tDepth: { value: null }, tAO: { value: null }, tFog: { value: null }, uFogOn: { value: 0 }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tB4: { value: null },
      uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uSunUv: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() },
      uRays: { value: 0 }, uBlur: { value: 0.5 }, uExposure: { value: 1 }, uTime: { value: 0 }, uBoost: { value: 0 }, uAO: { value: 1 }, uRayColor: { value: new THREE.Color() }, uUnder: { value: 0 },
    });
  }

  setSize(w, h, ratio) {
    const W = Math.max(4, Math.round(w * ratio)), H = Math.max(4, Math.round(h * ratio));
    this.w = W; this.h = H;
    this.rtScene.setSize(W, H); this.rtComp.setSize(W, H);
    this.rtRefl.setSize(W >> 1, H >> 1);
    this.rtAO.setSize(W >> 1, H >> 1);
    this.rtFog.setSize(W >> 1, H >> 1);
    this.bloom.forEach((b, i) => b.setSize(Math.max(2, W >> (i + 1)), Math.max(2, H >> (i + 1))));
  }

  draw(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  reflection(hidden) {
    const { camera: cam, mirror: m, renderer } = this;
    cam.updateMatrixWorld();
    const pos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    m.position.set(pos.x, -pos.y, pos.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(pos.x + dir.x, -pos.y - dir.y, pos.z + dir.z);
    m.projectionMatrix.copy(cam.projectionMatrix);
    m.updateMatrixWorld();
    this.water.uniforms.uTexMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // bidang klip miring di permukaan air (metode Lengyel)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.05).applyMatrix4(m.matrixWorldInverse);
    const c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = m.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + p[8]) / p[0], (Math.sign(c.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    c.multiplyScalar(2 / c.dot(q));
    p[2] = c.x; p[6] = c.y; p[10] = c.z + 1; p[14] = c.w;
    const vis = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    const sh = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rtRefl);
    renderer.clear();
    renderer.render(this.scene, m);
    renderer.shadowMap.autoUpdate = sh;
    hidden.forEach((o, i) => (o.visible = vis[i]));
  }

  render({ time, sunDir, sunColor, rays, exposure, blur, boost, hidden, under, fog }) {
    const { renderer, camera } = this;
    const wu = this.water.uniforms;
    wu.uUseRefl.value = this.opts.refl ? 1 : 0;
    if (this.opts.refl && camera.position.y > 0.2) this.reflection(hidden);

    renderer.setRenderTarget(this.rtScene);
    renderer.clear();
    renderer.render(this.scene, camera);

    // air: refraksi dari buffer scene
    this.copy.uniforms.t.value = this.rtScene.texture;
    renderer.setRenderTarget(this.rtComp);
    renderer.clear();
    this.draw(this.copy, this.rtComp);
    wu.tScene.value = this.rtScene.texture;
    wu.tDepth.value = this.rtScene.depthTexture;
    wu.tRefl.value = this.rtRefl.texture;
    wu.uRes.value.set(this.w, this.h);
    wu.uNearFar.value.set(camera.near, camera.far);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.water.scene, camera);
    renderer.autoClear = true;

    if (this.opts.ao) {
      const u = this.ao.uniforms;
      u.tDepth.value = this.rtScene.depthTexture;
      u.uInvProj.value.copy(camera.projectionMatrixInverse);
      u.uProj.value.copy(camera.projectionMatrix);
      u.uRes.value.set(this.w >> 1, this.h >> 1);
      this.draw(this.ao, this.rtAO);
    }

    const fogOn = this.opts.vfog && fog && fog.density > 0.0004 && !under;
    if (fogOn) {
      const u = this.fog.uniforms, l = fog.light;
      u.tDepth.value = this.rtScene.depthTexture;
      u.tShadow.value = l.shadow.map?.depthTexture ?? null;
      u.uShadowMat.value.copy(l.shadow.matrix);
      u.uInvVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
      u.uCamPos.value.copy(camera.position);
      u.uSunDir.value.copy(sunDir);
      u.uSunCol.value.copy(fog.sunCol); u.uAmb.value.copy(fog.amb);
      u.uDensity.value = fog.density; u.uTime.value = time;
      fog.lamps.forEach((lamp, i) => u.uLights.value[i].set(lamp.position.x, lamp.position.y, lamp.position.z, lamp.intensity / 95));
      u.uHeadPos.value.copy(fog.headPos); u.uHeadDir.value.copy(fog.headDir); u.uHead.value = fog.head;
      this.draw(this.fog, this.rtFog);
    }

    let src = this.rtComp;
    this.bloom.forEach((b, i) => {
      const u = this.down.uniforms;
      u.t.value = src.texture; u.uTexel.value.set(1 / src.width, 1 / src.height); u.uThresh.value = i ? 0 : 1.25;
      this.draw(this.down, b); src = b;
    });

    const u = this.final.uniforms;
    u.tColor.value = this.rtComp.texture; u.tDepth.value = this.rtScene.depthTexture; u.tAO.value = this.rtAO.texture;
    this.bloom.forEach((b, i) => (u['tB' + i].value = b.texture));
    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uInvVP.value.copy(vp).invert();
    u.uPrevVP.value.copy(this.prevVP);
    this.prevVP.copy(vp);
    const sp = camera.position.clone().addScaledVector(sunDir, 1000).project(camera);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const facing = THREE.MathUtils.smoothstep(fwd.dot(sunDir), 0.2, 0.7);
    u.uSunUv.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    u.uRays.value = this.opts.rays ? rays * facing : 0;
    u.uRayColor.value.copy(sunColor);
    u.uBlur.value = this.opts.blur ? blur : 0;
    u.uExposure.value = exposure; u.uTime.value = time % 10; u.uBoost.value = boost; u.uAO.value = this.opts.ao ? 1 : 0;
    u.uRes.value.set(this.w >> 1, this.h >> 1);
    u.uUnder.value = under;
    u.tFog.value = this.rtFog.texture; u.uFogOn.value = fogOn ? 1 : 0;
    this.draw(this.final, null);
  }
}
