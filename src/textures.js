// Semua tekstur PBR dibuat prosedural di canvas: albedo, normal, roughness.
import * as THREE from 'three';
import { fbm, vnoise, mulberry32, clamp } from './util.js';

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// fn(u,v) -> [r,g,b,height,roughness]
function pbr(size, strength, fn) {
  const [ca, a] = canvas(size), [cn, n] = canvas(size), [cr, r] = canvas(size);
  const A = a.createImageData(size, size), N = n.createImageData(size, size), R = r.createImageData(size, size);
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, p = fn(x / size, y / size);
    A.data[i * 4] = p[0]; A.data[i * 4 + 1] = p[1]; A.data[i * 4 + 2] = p[2]; A.data[i * 4 + 3] = 255;
    H[i] = p[3];
    const ro = clamp(p[4] * 255, 0, 255);
    R.data[i * 4] = R.data[i * 4 + 1] = R.data[i * 4 + 2] = ro; R.data[i * 4 + 3] = 255;
  }
  const h = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const dx = (h(x + 1, y) - h(x - 1, y)) * strength, dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    N.data[i * 4] = (-dx / l * 0.5 + 0.5) * 255;
    N.data[i * 4 + 1] = (dy / l * 0.5 + 0.5) * 255;
    N.data[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255;
    N.data[i * 4 + 3] = 255;
  }
  a.putImageData(A, 0, 0); n.putImageData(N, 0, 0); r.putImageData(R, 0, 0);
  return { map: tex(ca), normalMap: tex(cn, false), roughnessMap: tex(cr, false), canvas: ca };
}

const P = 8; // periode noise agar tileable
const nz = (u, v, f, o = 4) => fbm(u * P * f, v * P * f, o, P * f);
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function makeTextures() {
  const T = {};
  T.grass = pbr(256, 3, (u, v) => {
    const a = nz(u, v, 1), b = nz(u + 0.3, v, 6, 3);
    const c = mix3([44, 70, 24], [108, 128, 46], clamp(a * 1.5 - 0.25 + (b - 0.5) * 0.9, 0, 1));
    return [...c, b, 0.95];
  });
  T.dirt = pbr(256, 4, (u, v) => {
    const a = nz(u, v, 1), b = nz(u, v + 0.5, 8, 3), s = vnoise(u * 64, v * 64, 64);
    const c = mix3([92, 62, 40], [150, 112, 76], a + (b - 0.5));
    return [...c, a * 0.5 + b * 0.5 + (s > 0.75 ? 0.4 : 0), 0.92];
  });
  T.sand = pbr(256, 2, (u, v) => {
    const a = nz(u, v, 2), b = vnoise(u * 128, v * 128, 128);
    const rip = Math.sin((v * 14 + nz(u, v, 1) * 3) * Math.PI * 2) * 0.5 + 0.5;
    const c = mix3([188, 164, 122], [224, 204, 164], a * 0.7 + b * 0.3);
    return [...c, rip * 0.35 + b * 0.2, 0.9];
  });
  T.rock = pbr(256, 7, (u, v) => {
    const a = nz(u, v, 1, 5), b = nz(u * 1, v * 3, 2, 4);
    const crack = Math.abs(nz(u + 0.2, v + 0.7, 2) - 0.5) < 0.025 ? 1 : 0;
    const c = mix3([74, 68, 62], [142, 134, 122], b * 1.3 - 0.2);
    return [c[0] - crack * 30, c[1] - crack * 30, c[2] - crack * 28, a + b * 0.6 - crack * 0.5, 0.85];
  });

  const road = (kind) => pbr(512, kind === 'dirt' ? 3 : 2, (u, v) => {
    // u = melintang jalan (0..1), v = sepanjang jalan
    const g = vnoise(u * 256, v * 256, 256), a = nz(u, v, 1);
    if (kind === 'dirt') {
      const rut = Math.exp(-((u - 0.28) ** 2) / 0.006) + Math.exp(-((u - 0.72) ** 2) / 0.006);
      let c = mix3([104, 74, 48], [158, 122, 84], a + (g - 0.5) * 0.5);
      c = mix3(c, [80, 56, 38], clamp(rut * 0.7, 0, 1));
      if (Math.abs(u - 0.5) < 0.07 && nz(u, v, 6) > 0.55) c = [78, 98, 42];
      return [...c, g * 0.4 + a - rut * 0.5, 0.95 - rut * 0.1];
    }
    let base = 46 + g * 34 + a * 16;
    if (kind === 'village') base += 26;
    let c = [base, base, base + 3];
    const wear = Math.exp(-((u - 0.3) ** 2) / 0.004) + Math.exp(-((u - 0.7) ** 2) / 0.004);
    c = c.map((x) => x - wear * 7);
    let rough = 0.8 - wear * 0.22;
    const dash = (v * 4) % 1 < 0.55;
    const near = (x, w) => Math.abs(u - x) < w;
    let paint = null;
    if (kind === 'highway') {
      if (near(0.035, 0.006) || near(0.965, 0.006)) paint = [225, 225, 218];
      if (near(0.488, 0.005) || near(0.512, 0.005)) paint = [232, 186, 40];
      if (dash && (near(0.265, 0.005) || near(0.735, 0.005))) paint = [225, 225, 218];
    } else if (kind === 'asphalt') {
      if (near(0.05, 0.01) || near(0.95, 0.01)) paint = [218, 218, 210];
      if (dash && near(0.5, 0.009)) paint = [228, 190, 52];
    } else {
      const crack = Math.abs(nz(u, v, 3) - 0.5) < 0.012;
      if (crack) c = c.map((x) => x - 34);
      if (u < 0.06 || u > 0.94 || (nz(u, v, 2) > 0.7)) c = mix3(c, [124, 100, 70], 0.6);
    }
    let h = g * 0.5;
    if (paint && nz(u, v, 7) > 0.3) { c = paint; rough = 0.55; h += 0.15; }
    return [...c, h, rough];
  });
  T.highway = road('highway');
  T.asphalt = road('asphalt');
  T.village = road('village');
  T.dirtroad = road('dirt');

  T.wood = pbr(256, 3, (u, v) => {
    const plank = Math.floor(u * 8), edge = Math.abs((u * 8) % 1 - 0.5) > 0.45;
    const g = fbm(u * 64 + plank * 7, v * 6, 4);
    let c = mix3([108, 76, 48], [188, 146, 102], g + ((plank * 37) % 8) / 30 - 0.1);
    if (edge) c = c.map((x) => x * 0.5);
    return [...c, edge ? 0 : 0.5 + g * 0.3, 0.82];
  });
  T.roofTile = pbr(256, 5, (u, v) => {
    const row = Math.floor(v * 10), fx = (u * 12 + (row % 2) * 0.5) % 1, fy = (v * 10) % 1;
    const bump = Math.sin(fx * Math.PI) * 0.6 + (1 - fy) * 0.5;
    const t = vnoise(Math.floor(u * 12) * 3.1, row * 1.7);
    let c = mix3([150, 66, 42], [190, 96, 60], t);
    c = c.map((x) => x * (0.65 + bump * 0.35));
    return [...c, bump, 0.75];
  });
  T.metalRoof = pbr(256, 4, (u, v) => {
    const s = Math.sin(u * Math.PI * 2 * 20) * 0.5 + 0.5, rust = clamp((nz(u, v, 2) - 0.5) * 3, 0, 1);
    const c = mix3([170, 176, 180], [140, 84, 50], rust);
    return [...c.map((x) => x * (0.8 + s * 0.2)), s, 0.45 + rust * 0.4];
  });
  T.concrete = pbr(256, 2, (u, v) => {
    const a = nz(u, v, 2), g = vnoise(u * 128, v * 128, 128);
    const b = 148 + a * 50 + g * 20;
    return [b, b - 2, b - 6, a * 0.4 + g * 0.3, 0.88];
  });
  // batu blok lapuk: nat gelap, retak, dan noda
  T.stone = pbr(256, 5, (u, v) => {
    const row = Math.floor(v * 6), uu = u * 3 + (row % 2) * 0.5, col = Math.floor(uu) % 3;
    const fx = uu - Math.floor(uu), fy = v * 6 - row;
    const edge = Math.min(fx * 2, (1 - fx) * 2, fy, 1 - fy) + (nz(u, v, 9, 3) - 0.5) * 0.14;
    const mortar = edge < 0.07;
    const tone = vnoise(col * 7.31 + 0.5, row * 3.17 + 0.5);
    const a = nz(u, v, 3), g = vnoise(u * 128, v * 128, 128);
    const crack = Math.abs(nz(u + 0.21, v + 0.63, 4, 4) - 0.5) < 0.012 ? 1 : 0;
    let b = mortar ? 88 + g * 24 : 132 + tone * 56 + (a - 0.5) * 90 + g * 22;
    if (crack) b *= 0.6;
    const h = mortar ? 0.05 : 0.45 + Math.min(edge, 0.25) * 1.4 + a * 0.35 + g * 0.12 - crack * 0.3;
    return [b, b - 4, b - 11, h, 0.9];
  });
  return T;
}

// Fasad gedung: 1 ubin = 4 jendela x 4 lantai, plus peta emisif (lampu jendela).
export function facade(style, seed) {
  const rnd = mulberry32(seed);
  const [ca, a] = canvas(256), [ce, e] = canvas(256), [cr, r] = canvas(256);
  const walls = ['#b9b2a6', '#8d99a6', '#a86f55', '#d8d4cc'];
  a.fillStyle = walls[style]; a.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    a.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},0.06)`;
    a.fillRect(rnd() * 256, rnd() * 256, 2, 2);
  }
  e.fillStyle = '#000'; e.fillRect(0, 0, 256, 256);
  r.fillStyle = '#ddd'; r.fillRect(0, 0, 256, 256);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    let x = i * 64 + 10, y = j * 64 + 12, w = 44, h = 40;
    if (style === 1) { x = i * 64 + 2; w = 60; y = j * 64 + 6; h = 52; }
    if (style === 2) { x = i * 64 + 16; w = 32; h = 36; }
    const g = a.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#9ab8d0'); g.addColorStop(0.45, '#33485e'); g.addColorStop(1, '#1c2733');
    a.fillStyle = g; a.fillRect(x, y, w, h);
    a.strokeStyle = style === 1 ? '#c9d2da' : '#4a4540'; a.lineWidth = 3; a.strokeRect(x, y, w, h);
    a.beginPath(); a.moveTo(x + w / 2, y); a.lineTo(x + w / 2, y + h); a.stroke();
    r.fillStyle = '#222'; r.fillRect(x, y, w, h);
    if (rnd() < 0.42) {
      e.fillStyle = rnd() < 0.7 ? '#ffc56e' : '#cfe6ff';
      e.globalAlpha = 0.55 + rnd() * 0.45;
      e.fillRect(x + 2, y + 2, w - 4, h - 4);
      e.globalAlpha = 1;
    }
    if (style !== 1) { a.fillStyle = 'rgba(0,0,0,0.3)'; a.fillRect(x - 3, y + h + 1, w + 6, 4); }
  }
  return { map: tex(ca), emissiveMap: tex(ce), roughnessMap: tex(cr, false) };
}

export function signTexture(text, bg, fg = '#ffffff', w = 512, h = 128) {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let s = h * 0.55;
  do { g.font = `900 ${s}px sans-serif`; s -= 2; } while (g.measureText(text).width > w - 40 && s > 10);
  g.fillText(text, w / 2, h / 2 + 3);
  const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Gugus daun dengan alpha untuk kartu daun.
export function leafTexture(kind, seed) {
  const rnd = mulberry32(seed);
  const [c, g] = canvas(256);
  const leaf = (x, y, len, wid, ang, col) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = col;
    g.beginPath(); g.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(230,240,160,0.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-len, 0); g.lineTo(len, 0); g.stroke();
    g.restore();
  };
  if (kind === 'broad') {
    for (let i = 0; i < 230; i++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 108;
      const l = 45 + rnd() * 40;
      leaf(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 14 + rnd() * 6, 6 + rnd() * 3, rnd() * 6.3,
        `hsl(${82 + rnd() * 34},${45 + rnd() * 25}%,${l * 0.6}%)`);
    }
  } else if (kind === 'pine') {
    g.lineCap = 'round';
    for (let i = 0; i < 520; i++) {
      const y = rnd() * 240 + 8, half = (y / 256) * 116 + 6, x = 128 + (rnd() * 2 - 1) * half;
      g.strokeStyle = `hsl(${120 + rnd() * 35},${35 + rnd() * 20}%,${16 + rnd() * 18}%)`;
      g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (x - 128) * 0.12 + (rnd() - 0.5) * 12, y + 10 + rnd() * 10); g.stroke();
    }
  } else { // pelepah palem
    g.strokeStyle = '#8a7a30'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 128); g.quadraticCurveTo(128, 118, 250, 128); g.stroke();
    for (let i = 0; i < 46; i++) {
      const x = 8 + i * 5.2, len = 58 * Math.sin((i / 46) * Math.PI * 0.85 + 0.35);
      for (const s of [-1, 1]) leaf(x + len * 0.35, 128 + s * len * 0.75, len * 0.8, 5, s * 1.05, `hsl(${88 + rnd() * 30},55%,${24 + rnd() * 16}%)`);
    }
  }
  const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
