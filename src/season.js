// Jam & musim: kurva langit 24 jam dan empat musim.
import * as THREE from 'three';
import { uniforms } from './terrain.js';

export const SEASONS = [
  { key: 'semi', label: 'Musim Semi', spring: 1, autumn: 0, dry: 0, snow: 0, fall: '#ffc1d6', fallAlpha: 0.9, cover: 0, haze: 1 },
  { key: 'panas', label: 'Musim Panas', spring: 0, autumn: 0, dry: 0.65, snow: 0, fall: '#8a9a2e', fallAlpha: 0.5, cover: -0.07, haze: 0.8 },
  { key: 'gugur', label: 'Musim Gugur', spring: 0, autumn: 1, dry: 0.2, snow: 0, fall: '#d2691e', fallAlpha: 1, cover: 0.04, haze: 1.35 },
  { key: 'dingin', label: 'Musim Dingin', spring: 0, autumn: 0, dry: 0.3, snow: 1, fall: '#ffffff', fallAlpha: 0, cover: 0.1, haze: 1.5 },
];

export const PRESET_HOURS = { pagi: 6.8, siang: 10.5, senja: 17.7, malam: 22 };

// Titik kunci sepanjang hari; nilai di antaranya diinterpolasi.
const NIGHT = { color: '#8fa8e8', int: 0.55, hemi: 0.42, sky: '#3b4f86', ground: '#141823', fog: '#111a30', density: 0.0009, exposure: 1.15, night: 1, cover: 0.38, vfog: 0.007, rays: 0.25 };
const NOON = { color: '#fff1dc', int: 3.3, hemi: 0.75, sky: '#bcd6ff', ground: '#6b5a3e', fog: '#a9c4de', density: 0.0005, exposure: 0.95, night: 0, cover: 0.46, vfog: 0.0022, rays: 0.55 };
const KEYS = [
  [0, NIGHT], [4.6, NIGHT],
  [6.0, { color: '#ffb27a', int: 1.5, hemi: 0.5, sky: '#a3a0cc', ground: '#4d3a38', fog: '#c6a6a4', density: 0.0007, exposure: 1.05, night: 0.35, cover: 0.48, vfog: 0.015, rays: 1 }],
  [8.0, { color: '#ffe3c2', int: 2.9, hemi: 0.7, sky: '#b8d2ff', ground: '#66523c', fog: '#b4c8da', density: 0.0006, exposure: 0.98, night: 0, cover: 0.44, vfog: 0.009, rays: 0.8 }],
  [10.5, NOON], [14.5, NOON],
  [16.5, { color: '#ffdfb4', int: 3.15, hemi: 0.68, sky: '#aebfe8', ground: '#66503a', fog: '#c0bccb', density: 0.0006, exposure: 0.97, night: 0.05, cover: 0.49, vfog: 0.0035, rays: 0.75 }],
  [17.7, { color: '#ffa35c', int: 3.0, hemi: 0.55, sky: '#8f7fb8', ground: '#5a3d32', fog: '#c9907c', density: 0.0008, exposure: 1.0, night: 0.45, cover: 0.52, vfog: 0.006, rays: 1 }],
  [18.9, { color: '#9b86c8', int: 0.7, hemi: 0.46, sky: '#5a5a96', ground: '#2a2230', fog: '#4a3f66', density: 0.00085, exposure: 1.1, night: 0.85, cover: 0.46, vfog: 0.007, rays: 0.3 }],
  [20.5, NIGHT], [24, NIGHT],
];

const ca = new THREE.Color(), cb = new THREE.Color();
export function sampleSky(hour, out = {}) {
  let i = 0;
  while (i < KEYS.length - 2 && hour >= KEYS[i + 1][0]) i++;
  const [h0, a] = KEYS[i], [h1, b] = KEYS[i + 1];
  const t = THREE.MathUtils.clamp((hour - h0) / (h1 - h0), 0, 1);
  for (const k of ['int', 'hemi', 'density', 'exposure', 'night', 'cover', 'vfog', 'rays']) out[k] = a[k] + (b[k] - a[k]) * t;
  for (const k of ['color', 'sky', 'ground', 'fog']) out[k] = (out[k]?.isColor ? out[k] : new THREE.Color()).copy(ca.set(a[k])).lerp(cb.set(b[k]), t);

  // arah cahaya: matahari timur -> barat; malam memakai bulan
  const day = hour > 5.4 && hour < 19.1;
  out.sun ??= new THREE.Vector3();
  if (day) {
    const th = THREE.MathUtils.clamp((hour - 5.75) / 12.75, 0, 1) * Math.PI;
    out.sun.set(Math.cos(th) * 0.9 + 0.05, Math.max(0.1, Math.sin(th) * 0.8), 0.38).normalize();
  } else out.sun.set(-0.3, 0.6, -0.5).normalize();
  // redupkan cahaya saat berganti matahari <-> bulan agar bayangan tidak melompat
  out.int *= THREE.MathUtils.clamp(Math.min(Math.abs(hour - 5.4), Math.abs(hour - 19.1)) / 0.5, 0.15, 1);
  overcast(out);
  return out;
}

// Gaya gotik: matahari pucat, cahaya menyebar, kabut abu-kebiruan yang tebal.
function overcast(out) {
  out.color.lerp(ca.set('#aab6c4'), 0.65); out.int *= 0.5;
  out.sky.lerp(ca.set('#8d99a8'), 0.7); out.ground.lerp(ca.set('#3a3a38'), 0.6); out.hemi *= 1.25;
  const l = (out.fog.r * 0.3 + out.fog.g * 0.6 + out.fog.b * 0.1) * 0.62;
  out.fog.setRGB(l * 0.86, l * 0.96, l * 1.1);
  out.density *= 2.4; out.vfog = Math.max(out.vfog * 2.2, 0.0055); out.rays *= 0.35; out.cover = 0.75;
}

export function presetName(hour) {
  return hour >= 5 && hour < 9 ? 'pagi' : hour >= 9 && hour < 16.5 ? 'siang' : hour >= 16.5 && hour < 19.3 ? 'senja' : 'malam';
}

// Salju menumpuk di permukaan yang menghadap ke atas (atap, beton, dll).
export function snowPatch(mat) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uSnow = uniforms.uSnow;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if(uSnow > 0.001){ vec3 wn_ = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62,0.68,0.78), uSnow*smoothstep(0.35,0.75,wn_.y)*0.95); }`);
  };
  mat.customProgramCacheKey = () => 'snow';
  return mat;
}
