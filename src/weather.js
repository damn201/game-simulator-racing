// Material berlapis: lumur kotoran, aliran air, lumut di kaki tembok, dan salju di atas.
import { uniforms } from './terrain.js';

const NOISE = `
float gh_(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float gn_(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(gh_(i),gh_(i+vec2(1,0)),f.x), mix(gh_(i+vec2(0,1)),gh_(i+vec2(1,1)),f.x), f.y); }`;

export function weathered(mat, amount = 1, { snow = true } = {}) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uSnow = uniforms.uSnow;
    s.uniforms.uGrime = { value: amount };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 wp_ = vec4(transformed,1.0);
#ifdef USE_INSTANCING
  wp_ = instanceMatrix*wp_;
#endif
  vGW = (modelMatrix*wp_).xyz; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uSnow, uGrime; varying vec3 vGW;${NOISE}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec2 q_ = vec2((vGW.x+vGW.z)*0.9, vGW.y);
  float blot = gn_(q_*0.45)*0.6 + gn_(q_*1.9)*0.4;
  float streak = smoothstep(0.45, 0.9, gn_(vec2(q_.x*2.6, q_.y*0.22)));
  float foot = 1.0 - smoothstep(3.0, 7.0, vGW.y + gn_(q_*0.7)*2.0);
  diffuseColor.rgb *= 1.0 - uGrime*(0.34*smoothstep(0.35,0.8,blot) + 0.28*streak + 0.3*foot);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(0.62,0.82,0.5), uGrime*foot*smoothstep(0.45,0.7,blot));
  ${snow ? `if(uSnow > 0.001){ vec3 wn_ = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62,0.68,0.78), uSnow*smoothstep(0.35,0.75,wn_.y)*0.95); }` : ''} }`);
  };
  mat.customProgramCacheKey = () => `weather${snow ? 1 : 0}`;
  return mat;
}
