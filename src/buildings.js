// Dunia Jakarta: gedung tinggi, ruko, kampung, gudang, pelabuhan, landmark, SPBU, gerbang tol, dan desa kayu.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, Batcher, GeoBuilder, C, fbm } from './util.js';
import { facade, signTexture } from './textures.js';
import { WORLD, LAND, ROADS, roadById, nearestRoad, riverDist, seaDist, landUse, highriseAt, mapX, mapZ, HI, FISHING, PORT } from './layout.js';
import { gridH } from './terrain.js';
import { hideRange } from './destruct.js';
import { weathered } from './weather.js';
import { Occupancy, OCC } from './occupancy.js';
import { PREFABS } from './prefabs.js';

export function buildStructures(scene, T, grid, col) {
  const rnd = mulberry32(2026);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const R = (a, b) => a + rnd() * (b - a);
  const gy = (x, z) => gridH(grid, x, z);
  const occ = new Occupancy(3);

  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const night = { windows: [], glow: [] };
  const mats = {
    wood: std({ map: T.wood.map, normalMap: T.wood.normalMap, roughnessMap: T.wood.roughnessMap, roughness: 1 }),
    tile: std({ map: T.roofTile.map, normalMap: T.roofTile.normalMap, roughness: 0.75 }),
    metal: std({ map: T.metalRoof.map, normalMap: T.metalRoof.normalMap, roughness: 0.5, metalness: 0.55 }),
    concrete: std({ map: T.concrete.map, normalMap: T.concrete.normalMap, roughness: 0.88 }),
    stone: std({ map: T.stone.map, normalMap: T.stone.normalMap, roughness: 0.92 }),
    paint: std({ roughness: 0.45, metalness: 0.2 }),
    glass: std({ color: C('#1a2733'), roughness: 0.08, metalness: 0.9 }),
    lit: std({ color: C('#33414f'), roughness: 0.2, metalness: 0.4, emissive: C('#ffb864'), emissiveIntensity: 0 }),
    gold: std({ color: C('#ffd27a'), roughness: 0.22, metalness: 1, emissive: C('#ff9a20'), emissiveIntensity: 2.4 }),
    neon: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
  night.windows.push([mats.lit, 2.2]);
  for (const k of ['wood', 'tile', 'metal', 'paint']) weathered(mats[k], 0.55);
  for (const k of ['concrete', 'stone']) weathered(mats[k], 0.9);
  for (let s = 0; s < 4; s++) {
    const f = facade(s, 40 + s);
    mats['fac' + s] = std({ map: f.map, emissiveMap: f.emissiveMap, emissive: C('#ffffff'), emissiveIntensity: 0, roughnessMap: f.roughnessMap, roughness: 1, metalness: s === 1 ? 0.45 : 0.1 });
    weathered(mats['fac' + s], 0.5, { snow: false });
    night.windows.push([mats['fac' + s], 1.7]);
  }

  const batch = new Batcher(320);
  const white = C('#ffffff');
  const later = []; // destructibles menunggu mesh jadi

  // Rekam rentang vertex yang ditambahkan fn, agar bisa dihapus saat hancur.
  function record(fn) {
    const before = new Map();
    for (const b of batch.map.values()) before.set(b, b.count);
    fn();
    const ranges = [];
    for (const b of batch.map.values()) {
      const s = before.get(b) ?? 0;
      if (b.count > s) ranges.push({ b, s, e: b.count });
    }
    return ranges;
  }
  function breakable(o, fn) {
    o.ranges = record(fn);
    later.push(o);
    return col.destructible(o);
  }

  function facadeBox(style, x, y, z, w, h, d, tint, rot) {
    const b = batch.get('fac' + style, x, z);
    const tv = 13.6, hw = w / 2, hd = d / 2, cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (lx, ly, lz) => [x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs];
    const q = (a, bb, c, dd, len) => b.quad(a, bb, c, dd, [0, 0, Math.max(1, Math.round(len / 3.2)) / 4, h / tv], tint);
    q(P(-hw, y, hd), P(hw, y, hd), P(hw, y + h, hd), P(-hw, y + h, hd), w);
    q(P(hw, y, -hd), P(-hw, y, -hd), P(-hw, y + h, -hd), P(hw, y + h, -hd), w);
    q(P(hw, y, hd), P(hw, y, -hd), P(hw, y + h, -hd), P(hw, y + h, hd), d);
    q(P(-hw, y, -hd), P(-hw, y, hd), P(-hw, y + h, hd), P(-hw, y + h, -hd), d);
  }
  const roofKit = (x, y, z, w, d, rot) => {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
    const c = batch.get('concrete', x, z);
    c.box(x, y, z, w, 0.35, d, rot, C('#77746e'), 4, 'Y');
    for (const [ox, oz, ww, dd] of [[0, d / 2, w, 0.4], [0, -d / 2, w, 0.4], [w / 2, 0, 0.4, d], [-w / 2, 0, 0.4, d]]) {
      const [px, pz] = P(ox, oz);
      c.box(px, y, pz, ww, 1.1, dd, rot, C('#9b968e'), 4);
    }
    for (let i = 0; i < 2; i++) {
      const [px, pz] = P(R(-w / 3, w / 3), R(-d / 3, d / 3));
      batch.get('metal', x, z).box(px, y + 0.35, pz, R(1.5, 3), R(0.8, 1.8), R(1.5, 3), rot, white, 2);
    }
    if (rnd() < 0.4) {
      const [ax, az] = P(R(-w / 4, w / 4), R(-d / 4, d / 4));
      batch.get('paint', x, z).cylinder(ax, y, az, 0.18, 0.05, R(6, 12), 6, C('#bbbbbb'));
      batch.get('neon', x, z).box(ax, y + 10, az, 0.35, 0.35, 0.35, 0, C('#ff2a1a').multiplyScalar(3));
    }
  };
  // ---------- Neon (emissive + bloom) ----------
  const nrnd = mulberry32(88);
  const neonColors = ['#ff2f86', '#1fe0ff', '#ffc51f', '#63ff6e', '#b25cff'];
  function neonTexture(text, color, vertical) {
    const c = document.createElement('canvas'); c.width = vertical ? 128 : 512; c.height = vertical ? 512 : 128;
    const g = c.getContext('2d');
    g.fillStyle = '#0a0712'; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = color; g.lineWidth = 7; g.strokeRect(8, 8, c.width - 16, c.height - 16);
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (vertical) {
      const step = (c.height - 40) / text.length;
      g.font = `900 ${Math.min(84, step * 0.95)}px sans-serif`;
      [...text].forEach((ch, i) => g.fillText(ch, 64, 20 + step * (i + 0.5)));
    } else {
      let s = 80;
      do { g.font = `900 ${s}px sans-serif`; s -= 2; } while (g.measureText(text).width > 460 && s > 20);
      g.fillText(text, 256, 68);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  const neonDefs = [['NUSA BANK', 0], ['KOPI 24 JAM', 2], ['TELUK PLAZA', 1], ['BIOSKOP RIA', 4], ['RAMEN SARI', 3], ['HOTEL', 0, true], ['KARAOKE', 4, true], ['BENGKEL', 1, true]];
  const neon = neonDefs.map(([text, ci, vertical]) => {
    const t = neonTexture(text, neonColors[ci], vertical);
    const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.8, roughness: 0.4 });
    night.glow.push([m, 5, 0.8]);
    return { m, vertical, geos: [] };
  });
  const tubeMat = new THREE.MeshBasicMaterial({ vertexColors: true }); // pipa neon di tepi atap
  const tubes = [];
  function neonTower(x, z, w, d, top, cw, cd, base, rot) {
    const place = (g) => { g.translate(-x, 0, -z); g.rotateY(rot); g.translate(x, 0, z); return g; };
    if (nrnd() < 0.75) {
      const def = neon[Math.floor(nrnd() * neon.length)];
      const face = Math.floor(nrnd() * 4), nx = [0, 0, 1, -1][face], nz = [1, -1, 0, 0][face];
      const span = nx ? d : w;
      const g = def.vertical ? new THREE.PlaneGeometry(1.9, 6.2) : new THREE.PlaneGeometry(Math.min(span - 2, 11), 2.3);
      g.rotateY(Math.atan2(nx, nz));
      const along = def.vertical ? (nrnd() < 0.5 ? -1 : 1) * (span / 2 - 1.6) : 0;
      g.translate(x + nx * (w / 2 + 0.14) + (nz ? along : 0), base + (def.vertical ? 4.4 : 5.4), z + nz * (d / 2 + 0.14) + (nx ? along : 0));
      def.geos.push(place(g));
    }
    if (nrnd() < 0.55) {
      const col_ = C(neonColors[Math.floor(nrnd() * neonColors.length)]);
      for (const [ox, oz, ww, dd] of [[0, cd / 2 + 0.34, cw + 0.7, 0.12], [0, -cd / 2 - 0.34, cw + 0.7, 0.12], [cw / 2 + 0.34, 0, 0.12, cd + 0.7], [-cw / 2 - 0.34, 0, 0.12, cd + 0.7]]) {
        const g = new THREE.BoxGeometry(ww, 0.16, dd);
        g.translate(x + ox, top - 0.2, z + oz);
        g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => col_.toArray()).flat(), 3));
        tubes.push(place(g));
      }
    }
  }
  function tower(x, z, w, d, core, rot) {
    const style = Math.floor(rnd() * 4), tint = C(pick(['#d8dde2', '#c8cfd8', '#d9d0c2', '#c6cdc8']));
    const base = gy(x, z) - 0.25;
    let y = base;
    facadeBox(pick([2, 3]), x, y, z, w, 6.8, d, tint, rot); // podium
    batch.get('concrete', x, z).box(x, y + 6.8, z, w + 0.8, 0.5, d + 0.8, rot, C('#7d7972'), 4);
    y += 7.3;
    let cw = w - 4, cd = d - 4;
    const floors = Math.round(R(4, 9) + core * core * R(5, 26));
    const tiers = floors > 14 ? 3 : floors > 8 ? 2 : 1;
    for (let t = 0; t < tiers; t++) {
      const h = Math.max(2, Math.round(floors / tiers)) * 3.4;
      facadeBox(style, x, y, z, cw, h, cd, tint, rot);
      y += h;
      batch.get('concrete', x, z).box(x, y, z, cw + 0.6, 0.4, cd + 0.6, rot, C('#a8a39a'), 4);
      y += 0.4;
      if (t < tiers - 1) { cw -= R(2, 4); cd -= R(2, 4); }
    }
    roofKit(x, y, z, cw, cd, rot);
    if (nrnd() < 0.6) neonTower(x, z, w, d, y, cw, cd, base, rot);
    col.box(x, z, w / 2, d / 2, rot);
  }

  const shopNames = ['WARUNG KOPI', 'BENGKEL JAYA', 'TOKO SEMBAKO', 'BAKSO PAK DE', 'NASI PADANG', 'APOTEK SEHAT', 'PULSA 24 JAM', 'MARTABAK MANIS', 'TAMBAL BAN', 'ES CAMPUR'];
  const signMats = shopNames.map((n, i) => {
    const t = signTexture(n, ['#b3261e', '#14508f', '#146b3a', '#7a2d83', '#a35a00'][i % 5]);
    const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: white, emissiveIntensity: 0.15, roughness: 0.6 });
    night.glow.push([m, 1.4, 0.15]);
    return m;
  });
  // ---------- Rumah kayu (desa) ----------
  const debrisCols = { wood: [C('#8a6440'), C('#a98259'), C('#6b4a2e')], tile: C('#a4503a'), zinc: C('#9aa2a8'), thatch: C('#9a834c') };

  function house(x, z, rot, stilt = 0, baseY = null) {
    const w = R(6.5, 9), d = R(5, 7), h = R(2.7, 3.2);
    const y = (baseY ?? gy(x, z)) + stilt;
    const roofType = pick(['tile', 'tile', 'zinc', 'thatch']);
    const wall = C(pick(['#ffffff', '#cfe0cf', '#d8c3a5', '#bcd3e0', '#e8d9b0']));
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
    breakable({
      x, y: y - stilt, z, r: Math.max(w, d) * 0.48, top: h + 1.5 + stilt, type: 'Rumah kayu', score: 250,
      colors: [...debrisCols.wood, debrisCols[roofType]], pieces: 70, size: [1.8, 0.14, 0.35],
    }, () => {
      const wd = batch.get('wood', x, z);
      if (stilt > 0.1) {
        for (const lx of [-w / 2 + 0.3, 0, w / 2 - 0.3]) for (const lz of [-d / 2 + 0.3, d / 2 - 0.3]) {
          const [px, pz] = P(lx, lz);
          const floor = Math.min(y, gy(px, pz)) - 0.5;
          wd.cylinder(px, floor, pz, 0.18, 0.18, y - floor, 7, C('#6e5138'), false);
        }
      }
      wd.box(x, y, z, w + 0.6, 0.25, d + 2.6, rot, C('#b59a78'), 3);
      wd.box(x, y + 0.25, z, w, h, d - 0.6, rot, wall, 3);
      const [dx, dz] = P(-w * 0.18, d / 2 - 0.26);
      wd.box(dx, y + 0.25, dz, 1.1, 2.1, 0.1, rot, C('#5c3a22'), 2);
      for (const lx of [w * 0.22, -w * 0.39]) {
        const [px, pz] = P(lx, d / 2 - 0.28);
        batch.get('lit', x, z).box(px, y + 1.15, pz, 1.1, 1.0, 0.08, rot, white, 2);
        wd.box(px, y + 1.1, pz, 1.25, 0.1, 0.16, rot, C('#4a2e1b'), 2);
      }
      for (const lx of [-w / 2, 0, w / 2]) {
        const [px, pz] = P(lx, d / 2 + 0.9);
        wd.box(px, y + 0.25, pz, 0.18, h - 0.1, 0.18, rot, C('#7a583a'), 2);
      }
      const roofMat = roofType === 'zinc' ? 'metal' : roofType === 'thatch' ? 'wood' : 'tile';
      const roofCol = roofType === 'thatch' ? C('#c9ab62') : white;
      batch.get(roofMat, x, z).gable(x, y + h + 0.25, z, w, d, R(1.6, 2.4), rot, roofCol, C('#8a6a48').clone(), 0.9);
      const [ax, az] = P(0, d / 2 + 0.55);
      batch.get(roofMat, x, z).box(ax, y + h + 0.05, az, w + 0.8, 0.1, 1.9, rot, roofCol, 2);
    });
    occ.mark(x, z, w / 2 + 0.6, d / 2 + 1.2, rot);
  }

  // ---------- Pagar ----------
  function fence(x, z, rot) {
    const y = gy(x, z);
    if (y < 0.5 || riverDist(x, z) < 20 || occ.at(x, z)) return;
    const n = nearestRoad(x, z);
    if (n && n.dist < 1.2) return;
    breakable({ x, y, z, r: 1.4, top: 1.1, type: 'Pagar', score: 15, colors: debrisCols.wood, pieces: 6, size: [0.9, 0.08, 0.14] }, () => {
      const b = batch.get('wood', x, z);
      const cs = Math.cos(rot), sn = Math.sin(rot);
      for (let k = -1; k <= 1; k++) b.box(x + k * 1.2 * cs, y - 0.1, z - k * 1.2 * sn, 0.14, 1.15, 0.14, rot, C('#b08a60'), 2);
      for (const hh of [0.45, 0.85]) b.box(x, y + hh, z, 2.9, 0.1, 0.07, rot, C('#c29c70'), 2);
    });
  }

  // Tempatkan sepanjang jalan
  function along(ids, step, fn) {
    for (const r of ROADS) {
      if (!ids.includes(r.id)) continue;
      let acc = step / 2;
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i], len = a.distanceTo(b);
        while (acc < len) {
          const t = acc / len;
          const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          const tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
          fn(x, z, tx, tz, r);
          acc += step;
        }
        acc -= len;
      }
    }
  }

  // ---------- Pom bensin ----------
  const stationSign = signTexture('PERTAMAS', '#0d5cab', '#ffffff', 512, 160);
  const stationMat = new THREE.MeshStandardMaterial({ map: stationSign, emissiveMap: stationSign, emissive: white, emissiveIntensity: 0.3 });
  night.glow.push([stationMat, 1.8, 0.3]);
  const canopies = [];
  function gasStation(x, z, rot) {
    const y = gy(x, z) + 0.05;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
    batch.get('concrete', x, z).box(x, y - 0.6, z, 30, 0.65, 22, rot, C('#8f8b84'), 6, 'xXzZY');
    const canopy = { x, y, z, r: 8, top: 6, type: 'Kanopi SPBU', score: 500, colors: [C('#d8dde2'), C('#c0261c'), C('#eeeeee')], pieces: 80, size: [2.2, 0.15, 0.7], lost: 0 };
    canopy.ranges = record(() => {
      batch.get('paint', x, z).box(x, y + 5.2, z, 19, 0.7, 11, rot, C('#e9edf0'), 4);
      batch.get('paint', x, z).box(x, y + 5.45, z, 19.3, 0.25, 11.3, rot, C('#c0261c'), 4);
      batch.get('neon', x, z).box(x, y + 5.14, z, 16, 0.05, 1.0, rot, C('#fff3d6').multiplyScalar(1.5));
    });
    canopies.push(canopy);
    for (const lx of [-7, 7]) for (const lz of [-3.6, 3.6]) {
      const [px, pz] = P(lx, lz);
      breakable({ x: px, y, z: pz, r: 0.5, top: 5, type: 'Tiang SPBU', score: 80, colors: [C('#d8dde2')], pieces: 10, size: [0.9, 0.3, 0.3],
        onBreak: () => (++canopy.lost === 2 ? canopy : null) }, () => batch.get('paint', px, pz).cylinder(px, y, pz, 0.28, 0.28, 5.2, 10, C('#dfe3e7')));
    }
    for (const lx of [-3.6, 3.6]) for (const lz of [-2, 2]) {
      const [px, pz] = P(lx, lz);
      breakable({ x: px, y, z: pz, r: 0.7, top: 2, type: 'Pompa bensin', score: 150, explode: true, colors: [C('#c0261c'), C('#eeeeee'), C('#222222')], pieces: 22, size: [0.6, 0.2, 0.3] }, () => {
        batch.get('paint', px, pz).box(px, y, pz, 0.9, 1.7, 0.55, rot, C('#c0261c'), 2);
        batch.get('paint', px, pz).box(px, y + 1.7, pz, 1.0, 0.45, 0.65, rot, C('#f2f2f2'), 2);
        batch.get('neon', px, pz).box(px, y + 1.15, pz, 0.6, 0.35, 0.58, rot, C('#8fd8ff'));
      });
    }
    const [sx, sz] = P(0, -8.5);
    breakable({ x: sx, y, z: sz, r: 4, top: 3.6, type: 'Toko SPBU', score: 300, colors: [C('#e9e2d0'), C('#c0261c'), C('#6b7f8f')], pieces: 60, size: [1.4, 0.2, 0.5] }, () => {
      batch.get('concrete', sx, sz).box(sx, y, sz, 11, 3.4, 4.6, rot, C('#efe8d8'), 3);
      batch.get('paint', sx, sz).box(sx, y + 3.4, sz, 11.5, 0.35, 5.1, rot, C('#c0261c'), 3);
      const [gx, gz] = P(0, -6.15);
      batch.get('lit', sx, sz).box(gx, y + 0.5, gz, 8.5, 2.1, 0.1, rot, white, 3);
    });
    const [tx, tz] = P(13, 6);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.5, 0.3), stationMat);
    sign.position.set(tx, y + 6, tz); sign.rotation.y = rot; sign.name = 'spbu_sign'; scene.add(sign);
    breakable({ x: tx, y, z: tz, r: 0.6, top: 6, type: 'Papan SPBU', score: 90, colors: [C('#0d5cab'), C('#cccccc')], pieces: 18, size: [1.1, 0.2, 0.4],
      onBreak: () => { sign.visible = false; } }, () => batch.get('paint', tx, tz).cylinder(tx, y, tz, 0.22, 0.22, 5.4, 8, C('#c8ccd0')));
  }
  // ---------- Gerbang tol ----------
  const tollSign = signTexture('GERBANG TOL JAKARTA', '#0f6b3c', '#ffffff', 1024, 128);
  const tollMat = new THREE.MeshStandardMaterial({ map: tollSign, emissiveMap: tollSign, emissive: white, emissiveIntensity: 0.25 });
  night.glow.push([tollMat, 1.5, 0.25]);
  const arms = [];
  function tollGate(tol, bi) {
    const p = tol.pts[bi], a = tol.pts[bi - 1], b = tol.pts[bi + 1];
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz);
    const rot = Math.atan2(tx / l, tz / l); // sumbu z lokal = arah jalan
    const sx = Math.cos(rot), sz = -Math.sin(rot);
    const at = (o, f = 0) => [p.x + sx * o + (tx / l) * f, p.z + sz * o + (tz / l) * f];
    const roof = { x: p.x, y: p.y, z: p.z, r: 9, top: 7, type: 'Atap tol', score: 600, colors: [C('#d8dde2'), C('#0f6b3c'), C('#999999')], pieces: 90, size: [2.6, 0.2, 0.8], lost: 0 };
    const signs = [];
    roof.ranges = record(() => {
      batch.get('paint', p.x, p.z).box(p.x, p.y + 6, p.z, 23, 0.8, 7, rot, C('#dfe4e8'), 4);
      batch.get('paint', p.x, p.z).box(p.x, p.y + 6.25, p.z, 23.3, 0.3, 7.3, rot, C('#0f6b3c'), 4);
    });
    roof.onBreak = () => { signs.forEach((s) => (s.visible = false)); };
    for (const f of [-3.7, 3.7]) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(16, 2), tollMat);
      const [x, z] = at(0, f);
      s.position.set(x, p.y + 7.9, z); s.rotation.y = rot + (f < 0 ? Math.PI : 0); s.name = 'toll_sign'; scene.add(s); signs.push(s);
    }
    for (const o of [-9, 0, 9]) {
      const [x, z] = at(o);
      breakable({ x, y: p.y, z, r: 1.0, top: 3, type: 'Gardu tol', score: 200, colors: [C('#f0c419'), C('#eeeeee'), C('#2c3e50')], pieces: 36, size: [0.9, 0.14, 0.4],
        onBreak: () => (++roof.lost === 2 ? roof : null) }, () => {
        batch.get('concrete', x, z).box(x, p.y - 0.1, z, 1.7, 0.45, 5.5, rot, C('#d0cabc'), 2);
        batch.get('paint', x, z).box(x, p.y + 0.35, z, 1.35, 1.1, 2.4, rot, C('#f0c419'), 2);
        batch.get('lit', x, z).box(x, p.y + 1.45, z, 1.3, 1.1, 2.3, rot, white, 2);
        batch.get('paint', x, z).box(x, p.y + 2.55, z, 1.6, 0.2, 2.7, rot, C('#2c3e50'), 2);
        batch.get('paint', x, z).cylinder(x, p.y + 2.7, z, 0.22, 0.22, 3.4, 8, C('#c8ccd0'));
      });
    }
    for (const side of [-1, 1]) {
      const [x, z] = at(side * 8.2, side * -0.5);
      const pivot = new THREE.Group();
      pivot.position.set(x, p.y + 1.05, z); pivot.rotation.y = rot + (side > 0 ? Math.PI : 0);
      const arm = new THREE.Group();
      for (let k = 0; k < 7; k++) {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.14, 0.14), new THREE.MeshStandardMaterial({ color: k % 2 ? '#ffffff' : '#d3251b', emissive: k % 2 ? '#222222' : '#3a0000' }));
        seg.position.x = 0.5 + k; arm.add(seg);
      }
      pivot.add(arm); scene.add(pivot);
      const [mx, mz] = at(side * 4.6, side * -0.5);
      const d = col.destructible({ x: mx, y: p.y, z: mz, r: 3.0, top: 1.4, type: 'Palang tol', score: 60, colors: [C('#d3251b'), C('#ffffff')], pieces: 12, size: [1.0, 0.14, 0.14], ranges: [], open: 0, onBreak: () => { pivot.visible = false; } });
      arms.push({ d, arm, pivot });
    }
    occ.disc(p.x, p.z, 16);
  }
  // ---------- Pembantu penempatan ----------
  const boats = [], fishingDecks = [], cityTrees = [], lamps = [], smallTrees = [], deadTrees = [], fires = [], fountains = [];
  const pointOn = (id, frac) => {
    const r = roadById(id), i = Math.max(1, Math.min(r.pts.length - 2, Math.floor(r.pts.length * frac)));
    const p = r.pts[i], a = r.pts[i - 1], b = r.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { r, i, p, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l };
  };
  const inBuilt = (l) => l === LAND.URBAN || l === LAND.HIGHRISE || l === LAND.OLDTOWN || l === LAND.INDUSTRY;
  // kotak bertingkat miring (alas setengah-lebar a, puncak b)
  function frustum(key, x, y, z, a, b, h, tint) {
    const g = batch.get(key, x, z);
    const c = (s, yy) => [[x - s, yy, z + s], [x + s, yy, z + s], [x + s, yy, z - s], [x - s, yy, z - s]];
    const lo = c(a, y), hi = c(b, y + h);
    for (let i = 0; i < 4; i++) g.quad(lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i], [0, 0, a / 2, h / 4], tint);
    g.quad(hi[0], hi[1], hi[2], hi[3], [0, 0, b / 2, b / 2], tint);
  }
  const brazier = (x, y, z) => {
    const s = batch.get('stone', x, z);
    s.cylinder(x, y, z, 0.35, 0.22, 1.1, 8, C('#6e6a62'), false);
    s.cylinder(x, y + 1.1, z, 0.35, 0.7, 0.45, 10, C('#4c4842'));
    batch.get('neon', x, z).box(x, y + 1.52, z, 0.75, 0.06, 0.75, 0.6, C('#ff7a18').multiplyScalar(2.6));
    fires.push([x, y + 1.6, z]);
    col.circle(x, z, 0.7, y + 2);
  };

  // ---------- Monas ----------
  {
    const x = mapX(863), z = mapZ(1108), y = gy(x, z) - 0.2;
    const pale = C('#d9d4c6');
    batch.get('stone', x, z).box(x, y, z, 52, 1.2, 52, 0, C('#8f8a7e'), 4);
    batch.get('stone', x, z).box(x, y + 1.2, z, 40, 3, 40, 0, C('#b8b2a4'), 4);
    frustum('stone', x, y + 4.2, z, 7, 13, 7, pale);
    batch.get('stone', x, z).box(x, y + 11.2, z, 27, 0.8, 27, 0, pale, 4);
    frustum('stone', x, y + 12, z, 4.4, 2.3, 62, C('#e6e1d4'));
    frustum('stone', x, y + 74, z, 2.6, 4.8, 2.4, pale);
    const g = batch.get('gold', x, z);
    g.cylinder(x, y + 76.4, z, 2.6, 3.1, 2.2, 12, white);
    g.cylinder(x, y + 78.6, z, 3.1, 1.2, 4, 12, white, false);
    g.cylinder(x, y + 82.6, z, 1.2, 0.05, 3.5, 12, white, false);
    col.box(x, z, 26, 26);
    occ.mark(x, z, 34, 34, 0, OCC.RESERVED);
    for (const [ox, oz] of [[-31, -31], [31, -31], [31, 31], [-31, 31]]) brazier(x + ox, y, z + oz);
  }

  // ---------- Bundaran HI: kolam air mancur ----------
  {
    const { x, z } = HI, y = gy(x, z) - 0.1;
    batch.get('stone', x, z).cylinder(x, y, z, 14.6, 14.2, 1.1, 32, C('#a8a296'), false);
    batch.get('glass', x, z).cylinder(x, y, z, 13.6, 13.6, 0.8, 32, C('#6fb7c4'));
    batch.get('stone', x, z).cylinder(x, y, z, 3.2, 2.2, 3.4, 16, C('#b9b3a6'));
    batch.get('stone', x, z).cylinder(x, y + 3.4, z, 1.1, 0.7, 8, 12, C('#d2ccbe'));
    batch.get('gold', x, z).cylinder(x, y + 11.4, z, 1.0, 0.1, 2.4, 10, white, false);
    fountains.push([x, y + 1.4, z]);
    col.circle(x, z, 15, y + 14);
    occ.disc(x, z, 19);
  }

  // ---------- Stadion Gelora Bung Karno ----------
  {
    const x = mapX(712), z = mapZ(1345), y = gy(x, z) - 0.2, n = 40;
    const c = batch.get('concrete', x, z), roof = batch.get('metal', x, z), st = batch.get('stone', x, z);
    const at = (a, r, h) => [x + Math.cos(a) * r, y + h, z - Math.sin(a) * r * 0.86];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
      c.quad(at(b, 42, 1), at(a, 42, 1), at(a, 60, 15), at(b, 60, 15), [0, 0, 2, 5], C(i % 10 < 5 ? '#8c877f' : '#9b5a50'));
      st.quad(at(a, 61, 0), at(b, 61, 0), at(b, 61, 15), at(a, 61, 15), [0, 0, 2, 4], C('#b6b0a2'));
      roof.quad(at(a, 67, 20.5), at(b, 67, 20.5), at(b, 47, 19), at(a, 47, 19), [0, 0, 2, 4], C('#b6bcc0'));
      roof.quad(at(b, 67, 20.2), at(a, 67, 20.2), at(a, 47, 18.7), at(b, 47, 18.7), [0, 0, 2, 4], C('#6f757a'));
      const p = at(a, 64, 0);
      st.box(p[0], y, p[2], 1.4, 20.4, 1.4, a, C('#c4beb0'), 4);
      if (i % 2 === 0) { const q = at(a, 60, 0); col.circle(q[0], q[2], 5, y + 20); }
    }
    batch.get('paint', x, z).cylinder(x, y, z, 42, 42, 1.0, 40, C('#33602c'));
    batch.get('paint', x, z).box(x, y + 1.0, z, 0.5, 0.05, 60, 0, C('#dddddd'), 4);
    occ.mark(x, z, 74, 66, 0, OCC.RESERVED);
  }

  // ---------- SPBU & gerbang tol ----------
  const stations = [['daanmogot', 0.5, 1], ['panjang', 0.3, -1], ['salemba', 0.62, 1], ['ahmadyani', 0.4, -1], ['pasarminggu', 0.35, 1], ['mampang', 0.55, -1], ['ciledug', 0.4, 1], ['martadinata', 0.5, -1], ['rayabogor', 0.6, 1], ['puncak', 0.08, -1], ['kalimalang', 0.5, 1]];
  for (const [id, frac, side] of stations) {
    for (let k = 0; k < 40; k++) {
      const f = frac + ((k % 2 ? 1 : -1) * Math.ceil(k / 2)) * 0.012, s = k % 4 < 2 ? side : -side;
      if (f < 0.04 || f > 0.96) continue;
      const q = pointOn(id, f), off = q.r.w / 2 + 14;
      const x = q.p.x - q.tz * off * s, z = q.p.z + q.tx * off * s;
      const rot = Math.atan2(q.tz * s, -q.tx * s);
      if (!occ.free(x, z, 15, 11, rot)) continue;
      occ.mark(x, z, 16, 12, rot, OCC.RESERVED);
      gasStation(x, z, rot);
      break;
    }
  }
  const otherNear = (road, p, max) => ROADS.some((r) => r !== road && r.pts.some((q) => Math.abs(q.x - p.x) < max && Math.abs(q.z - p.z) < max));
  for (const [id, frac] of [['tol_bandara', 0.14], ['tol_merak', 0.2], ['jagorawi', 0.72], ['tol_cikampek', 0.6], ['jorr_selatan', 0.4], ['tol_pelabuhan', 0.48], ['tol_dalam', 0.66], ['tol_cacing', 0.35], ['jorr_barat', 0.25]]) {
    for (let k = 0; k < 40; k++) {
      const f = frac + ((k % 2 ? 1 : -1) * Math.ceil(k / 2)) * 0.015;
      if (f < 0.05 || f > 0.95) continue;
      const q = pointOn(id, f);
      if (otherNear(q.r, q.p, 26) || riverDist(q.p.x, q.p.z) < 40 || seaDist(q.p.x, q.p.z) < 30) continue;
      tollGate(q.r, q.i);
      break;
    }
  }

  // ---------- Gedung tinggi ----------
  for (let gz = mapZ(860); gz < mapZ(1830); gz += 25) for (let gx = mapX(600); gx < mapX(1320); gx += 25) {
    const x = gx + R(-7, 7), z = gz + R(-7, 7);
    const core = highriseAt(x, z);
    if (!core || landUse(x, z) !== LAND.HIGHRISE || rnd() > 0.35 + core * 0.55) continue;
    const r = nearestRoad(x, z);
    const rot = r ? Math.atan2(r.dx, r.dz) : 0;
    const w = R(12, 20), d = R(12, 20);
    if (!occ.claim(x, z, w / 2 + 0.8, d / 2 + 0.8, rot)) continue;
    tower(x, z, w, d, core, rot);
  }

  // ---------- Prefab ber-instancing ----------
  const placed = []; // {v, x, y, z, rot, wall, roof}
  const WALLS = ['#cfc8ba', '#b7ac99', '#aab4b0', '#bda68c', '#969da4', '#c6bca9', '#a58c78', '#8f9e8c', '#d5d0c4'];
  const ROOFS = { tile: ['#b8735c', '#93594a', '#a96a50', '#7d625a'], metal: ['#aeb4b8', '#8a9196', '#998270'] };
  function prefab(v, x, z, rot, opt = {}) {
    const P = PREFABS[v];
    if (!occ.claim(x, z, P.w / 2 - 0.2, P.d / 2 - 0.2, rot)) return false;
    const y = Math.min(gy(x, z), gy(x + P.w / 3, z + P.d / 3), gy(x - P.w / 3, z - P.d / 3)) - 0.15;
    placed.push({ v, x, y, z, rot, wall: C(opt.wall ?? pick(WALLS)), roof: pick(ROOFS.tile), metal: pick(ROOFS.metal) });
    col.box(x, z, P.w / 2, P.d / 2, rot, y + P.h + P.rh);
    return true;
  }

  // ---------- Kota Tua: alun-alun, gedung tua, reruntuhan ----------
  {
    const cx = mapX(806), cz = mapZ(893), y = gy(cx, cz) - 0.1;
    batch.get('stone', cx, cz).box(cx, y - 0.3, cz, 34, 0.42, 30, 0, C('#8a857a'), 3, 'xXzZY');
    occ.mark(cx, cz, 18, 16, 0, OCC.RESERVED);
    for (const [ox, oz] of [[-15, -13], [15, -13], [15, 13], [-15, 13]]) brazier(cx + ox, y + 0.1, cz + oz);
    // tembok runtuh berlengkung
    const ruin = (x, z, rot, len) => {
      const s = batch.get('stone', x, z), cs = Math.cos(rot), sn = Math.sin(rot), base = gy(x, z) - 0.2;
      for (let t = -len / 2; t < len / 2; t += 1.6) {
        const arch = Math.abs(((t + 100) % 6.4) - 3.2) < 1.3;
        const h = R(2.2, 6.5), px = x + t * cs, pz = z - t * sn;
        if (arch) { if (h > 4) s.box(px, base + 3.4, pz, 1.65, h - 3.4, 0.9, rot, C('#8d877b'), 2); }
        else s.box(px, base, pz, 1.65, h, 1.0, rot, C(pick(['#8d877b', '#787267', '#9a9385'])), 2);
      }
      for (let k = 0; k < 16; k++) s.box(x + R(-len / 2, len / 2), base, z + R(-4, 4), R(0.3, 1.3), R(0.2, 0.8), R(0.3, 1.1), R(0, 6.3), C('#7e786d'), 2);
      col.box(x, z, len / 2, 0.8, rot, base + 7);
      occ.mark(x, z, len / 2, 2, rot);
    };
    for (const [ox, oz, rot, len] of [[-44, 10, 0.15, 19], [40, 44, 1.7, 13], [-8, 52, 3.0, 16], [52, -40, 0.9, 13]]) {
      if (occ.free(cx + ox, cz + oz, len / 2, 2, rot)) ruin(cx + ox, cz + oz, rot, len);
    }
    for (let k = 0; k < 26; k++) {
      const x = cx + R(-70, 70), z = cz + R(-55, 70);
      if (occ.free(x, z, 1.5, 1.5)) { deadTrees.push([x, gy(x, z) - 0.1, z]); occ.disc(x, z, 2); }
    }
    for (let z = mapZ(866); z < mapZ(932); z += 15) for (let x = mapX(755); x < mapX(860); x += 17)
      prefab(6, x + R(-2, 2), z + R(-2, 2), Math.atan2(cx - x, cz - z) > 0 ? Math.PI / 2 : -Math.PI / 2, { wall: pick(['#c2bcae', '#a9a294', '#b7a48e']) });
  }

  // ---------- Pelabuhan Tanjung Priok ----------
  const boxes = [];
  {
    const colors = ['#8c3b30', '#2f5775', '#3e6b4a', '#b07c2a', '#7a7f86', '#5a3f6b'];
    for (let z = PORT.z0 + 12; z < PORT.z1 - 6; z += 13) for (let x = PORT.x0 + 8; x < PORT.x1 - 8; x += 17) {
      if (rnd() < 0.35 || landUse(x, z) !== LAND.INDUSTRY || !occ.claim(x, z, 6.4, 3, 0)) continue;
      const y = gy(x, z) - 0.05, n = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) boxes.push({ x: x + R(-0.3, 0.3), y: y + k * 2.65, z: z + R(-0.3, 0.3), color: pick(colors) });
      col.box(x, z, 6.1, 2.5, 0, y + n * 2.65);
    }
    for (let i = 0, made = 0; i < 60 && made < 5; i++) { // derek gantry di tepi dermaga
      const x = PORT.x0 + 30 + i * 37 % (PORT.x1 - PORT.x0 - 60);
      let z = PORT.z1;
      while (z > PORT.z0 - 80 && seaDist(x, z) > 9) z -= 4;
      z += 8;
      if (!occ.claim(x, z, 8, 7, 0)) continue;
      made++;
      const y = gy(x, z) - 0.2, b = batch.get('paint', x, z), red = C('#a8432c');
      for (const ox of [-7, 7]) for (const oz of [-5, 5]) { b.box(x + ox, y, z + oz, 1.1, 26, 1.1, 0, red, 4); col.circle(x + ox, z + oz, 0.8, y + 26); }
      b.box(x, y + 26, z, 17, 1.6, 12, 0, red, 4);
      b.box(x, y + 27.6, z - 14, 2.4, 1.6, 46, 0, red, 4);
      b.box(x, y + 27.6, z + 5, 5, 3.4, 5, 0, C('#d5d8da'), 4);
      batch.get('neon', x, z).box(x, y + 29.4, z - 36, 0.5, 0.5, 0.5, 0, C('#ff2a1a').multiplyScalar(3));
    }
    for (const [ox, oz] of [[60, 40], [220, 55], [370, 40]]) if (occ.free(PORT.x0 + ox, PORT.z0 + oz, 1, 1)) brazier(PORT.x0 + ox, gy(PORT.x0 + ox, PORT.z0 + oz), PORT.z0 + oz);
  }

  // ---------- Bandara Halim: pesawat dan hanggar ----------
  {
    const a = { x: mapX(1158), z: mapZ(1642) }, b = { x: mapX(1298), z: mapZ(1574) };
    const l = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
    const rot = Math.atan2(tx, tz);
    for (const [t, off] of [[0.3, 34], [0.62, 34], [0.45, -34]]) {
      const x = a.x + tx * l * t - tz * off, z = a.z + tz * l * t + tx * off;
      if (!occ.claim(x, z, 12, 14, rot)) continue;
      const y = gy(x, z), m = batch.get('paint', x, z);
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const P = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
      for (let i = -6; i <= 6; i++) { const [px, pz] = P(0, i * 1.9); const r = i > 4 ? 1.7 - (i - 4) * 0.55 : i < -4 ? 1.7 - (-4 - i) * 0.4 : 1.7; m.box(px, y + 3.4 - r, pz, r * 2, r * 2, 2, rot, C('#dde1e4'), 4); }
      m.box(x, y + 2.4, z, 26, 0.35, 3.6, rot, C('#c9ced2'), 4);
      const [tx2, tz2] = P(0, -11.5);
      m.box(tx2, y + 4, tz2, 10, 0.25, 2, rot, C('#c9ced2'), 4);
      m.box(tx2, y + 4, tz2, 0.3, 4.5, 2.4, rot, C('#a8432c'), 4);
      for (const ox of [-5, 5]) { const [ex, ez] = P(ox, 0.6); m.box(ex, y + 1.2, ez, 1.3, 1.3, 2.8, rot, C('#8f969c'), 2); }
      col.box(x, z, 2, 13, rot, y + 6);
    }
  }

  // ---------- Kampung nelayan Muara Angke ----------
  const debrisFree = (x, z, r) => { for (const [ox, oz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) { const v = occ.at(x + ox, z + oz); if (v === OCC.ROAD || v >= OCC.BUILDING) return false; } return true; };
  for (let z = FISHING.z0; z < FISHING.z1; z += 13) for (let x = FISHING.x0; x < FISHING.x1; x += 13) {
    const hx = x + R(-2, 2), hz = z + R(-2, 2), d = seaDist(hx, hz);
    if (d < -14 || d > 55 || riverDist(hx, hz) < 20 || !debrisFree(hx, hz, 4) || rnd() < 0.2) continue;
    if (d < 5) house(hx, hz, Math.PI + R(-0.3, 0.3), 0.8, 0.5);
    else house(hx, hz, Math.PI + R(-0.3, 0.3), 0.3);
  }
  for (const px of [560, 590, 622]) {
    const jx = mapX(px);
    let z = FISHING.z1;
    while (z > FISHING.z0 - 120 && seaDist(jx, z) > 2) z -= 3;
    const b = batch.get('wood', jx, z);
    for (let k = 0; k < 36; k++) b.box(jx, 1.0, z - k * 1.05, 3.4, 0.18, 0.95, 0, C(pick(['#a98a66', '#8d7152', '#b99b78'])), 2);
    for (let k = 0; k < 36; k += 6) for (const s of [-1.6, 1.6]) b.cylinder(jx + s, -6, z - k * 1.05, 0.18, 0.18, 7.6, 7, C('#5d4632'));
    fishingDecks.push([jx, z - 36, 36]);
    for (let k = 0; k < 4; k++) { const bx = jx + (k % 2 ? 4.5 : -4.5) + R(-1, 1), bz = z - 12 - k * 8; if (seaDist(bx, bz) < -3) boats.push([bx, bz, R(-0.3, 0.3)]); }
  }
  for (const [px, py, n] of [[775, 745, 30], [590, 690, 40], [940, 765, 14], [1450, 660, 16]]) for (let k = 0, made = 0; k < n * 6 && made < n / 2; k++) {
    const x = mapX(px) + R(-110, 110), z = mapZ(py) + R(-100, 60);
    if (seaDist(x, z) < -9) { boats.push([x, z, R(0, 6.3)]); made++; }
  }

  // ---------- Pohon kota & lampu jalan ----------
  along(ROADS.filter((r) => r.type === 'asphalt' && !r.noTraffic).map((r) => r.id), 21, (x, z, tx, tz, r) => {
    for (const s of [-1, 1]) {
      if (rnd() < 0.5) continue;
      const off = r.w / 2 + 2.4, px = x - tz * off * s, pz = z + tx * off * s;
      if (occ.at(px, pz) || !inBuilt(landUse(px, pz))) continue;
      cityTrees.push([px, gy(px, pz) - 0.05, pz]);
      occ.disc(px, pz, 1.6);
    }
  });
  let lampSide = 1;
  along(ROADS.filter((r) => (r.type === 'highway' || r.type === 'asphalt') && !r.noTraffic).map((r) => r.id), 52, (x, z, tx, tz, r) => {
    lampSide = -lampSide;
    const off = r.w / 2 + 1.3, lx = x - tz * off * lampSide, lz = z + tx * off * lampSide;
    if (r.type !== 'highway' && !inBuilt(landUse(lx, lz))) return;
    const n = nearestRoad(lx, lz);
    if ((n && n.dist < 0.5) || riverDist(lx, lz) < 19 || seaDist(lx, lz) < 3 || occ.at(lx, lz) >= OCC.BUILDING) return;
    lamps.push([lx, gy(lx, lz), lz, Math.atan2(tx * lampSide, tz * lampSide)]);
    occ.disc(lx, lz, 0.8);
  });
  along(ROADS.filter((r) => r.type === 'village' || r.type === 'dirt').map((r) => r.id), 27, (x, z, tx, tz, r) => {
    if (smallTrees.length >= 1000 || rnd() < 0.35) return;
    const s = rnd() < 0.5 ? 1 : -1, off = r.w / 2 + R(2, 3.5), px = x - tz * off * s, pz = z + tx * off * s;
    if (occ.at(px, pz) || gy(px, pz) < 0.5) return;
    smallTrees.push([px, gy(px, pz) - 0.05, pz]);
    occ.disc(px, pz, 1.6);
  });

  // ---------- Gerobak kaki lima (bisa ditabrak) ----------
  let carts = 0;
  function cart(x, z, rot) {
    const y = gy(x, z);
    const tint = C(pick(['#2f6f8f', '#a8432c', '#3f7f4a', '#c59a2a']));
    breakable({ x, y, z, r: 1.1, top: 2, type: 'Gerobak', score: 35, colors: [tint, C('#a98a66'), C('#d8d8d8')], pieces: 14, size: [0.6, 0.1, 0.22] }, () => {
      const w = batch.get('wood', x, z), p = batch.get('paint', x, z);
      w.box(x, y + 0.35, z, 1.9, 0.6, 1.0, rot, C('#b08a60'), 2);
      p.box(x, y + 0.95, z, 1.95, 0.12, 1.05, rot, tint, 2);
      p.box(x, y + 1.9, z, 2.1, 0.08, 1.25, rot, tint, 2);
      const cs = Math.cos(rot), sn = Math.sin(rot);
      for (const s of [-0.9, 0.9]) {
        w.box(x + s * cs, y + 1.05, z - s * sn, 0.07, 0.86, 0.07, rot, C('#8d7152'), 2);
        batch.get('glass', x, z).box(x + s * 0.65 * cs, y, z - s * 0.65 * sn, 0.16, 0.5, 0.5, rot, C('#222222'), 2);
      }
    });
    occ.disc(x, z, 1.4);
  }
  along(ROADS.filter((r) => r.type === 'village' || r.type === 'asphalt').map((r) => r.id), 58, (x, z, tx, tz, r) => {
    if (carts >= 260 || rnd() < 0.55 || r.noTraffic) return;
    const s = rnd() < 0.5 ? 1 : -1, off = r.w / 2 + 1.9, px = x - tz * off * s, pz = z + tx * off * s;
    if (occ.at(px, pz) || !inBuilt(landUse(px, pz))) return;
    carts++;
    cart(px, pz, Math.atan2(tz, -tx));
  });

  // ---------- Ruko & rumah berderet di tepi jalan ----------
  const signCells = new Map();
  for (const road of ROADS) {
    if (road.type === 'highway' || road.type === 'dirt' || road.noTraffic) continue;
    const main = road.type === 'asphalt';
    for (const side of [-1, 1]) {
      let acc = 6;
      let v = main ? pick([4, 4, 5, 3, 2]) : pick([2, 3, 0, 1, 4]);
      for (let i = 1; i < road.pts.length; i++) {
        const a = road.pts[i - 1], b = road.pts[i], len = a.distanceTo(b);
        acc -= len;
        if (acc > 0) continue;
        const P = PREFABS[v];
        acc = P.w + 1.4;
        const tx = (b.x - a.x) / len, tz = (b.z - a.z) / len, off = road.w / 2 + 3 + P.d / 2;
        const x = b.x - tz * off * side, z = b.z + tx * off * side;
        const land = landUse(x, z);
        if (land === LAND.URBAN || land === LAND.HIGHRISE) {
          const fx = tz * side, fz = -tx * side, rot = Math.atan2(fx, fz);
          if (rnd() < 0.93 && prefab(v, x, z, rot) && v >= 4) {
            const y = placed[placed.length - 1].y;
            if (rnd() < 0.22) {
              const si = Math.floor(rnd() * shopNames.length), sg = new THREE.PlaneGeometry(P.w - 1.6, 1.15);
              sg.rotateY(rot); sg.translate(x + fx * (P.d / 2 + 0.22), y + 3.9, z + fz * (P.d / 2 + 0.22));
              const k = `${si}|${Math.floor(x / 320)}|${Math.floor(z / 320)}`;
              if (!signCells.has(k)) signCells.set(k, [si, []]);
              signCells.get(k)[1].push(sg);
            }
            if (nrnd() < 0.035) {
              const def = neon[Math.floor(nrnd() * neon.length)];
              const g = def.vertical ? new THREE.PlaneGeometry(1.5, 5) : new THREE.PlaneGeometry(P.w - 1, 1.8);
              g.rotateY(rot); g.translate(x + fx * (P.d / 2 + 0.3), y + 7.4, z + fz * (P.d / 2 + 0.3));
              def.geos.push(g);
            }
          }
        }
        v = main ? pick([4, 4, 5, 3, 2]) : pick([2, 3, 0, 1, 4]);
      }
    }
  }

  // ---------- Desa pinggiran: rumah kayu & pagar (bisa dihancurkan) ----------
  const rural = ['ke_banten', 'ke_ciledug', 'ke_serpong', 'ke_bekasi', 'ke_kranji', 'ke_jatiwarna', 'ke_pondokgede', 'bogor_lama', 'jalur_hutan', 'puncak', 'kebun_teh', 'jagakarsa'];
  along(rural, 26, (x, z, tx, tz, r) => {
    for (const s of [-1, 1]) {
      if (rnd() < 0.5) continue;
      const off = r.w / 2 + R(8, 12), hx = x - tz * off * s, hz = z + tx * off * s;
      if (landUse(hx, hz) !== LAND.OUTSIDE || !occ.free(hx, hz, 5, 5, 0) || riverDist(hx, hz) < 24) continue;
      const y = gy(hx, hz);
      if (y < 0.7 || Math.abs(gy(hx + 4, hz) - gy(hx - 4, hz)) > 1.6 || Math.abs(gy(hx, hz + 4) - gy(hx, hz - 4)) > 1.6) continue;
      house(hx, hz, Math.atan2(x - hx, z - hz));
    }
    for (const s of [-1, 1]) if (rnd() < 0.45 && landUse(x, z) === LAND.OUTSIDE) for (const k of [0, 3]) fence(x - tz * s * (r.w / 2 + 2.4) + tx * k, z + tx * s * (r.w / 2 + 2.4) + tz * k, Math.atan2(-tz, tx));
  });

  // ---------- Gudang kawasan industri ----------
  for (let gz = WORLD.minZ + 100; gz < mapZ(1700); gz += 31) for (let gx = WORLD.minX + 100; gx < WORLD.maxX - 100; gx += 25) {
    const x = gx + R(-2, 2), z = gz + R(-2, 2);
    if (landUse(x, z) !== LAND.INDUSTRY) continue;
    const r = nearestRoad(x, z);
    prefab(7, x, z, r ? Math.atan2(r.dx, r.dz) : 0, { wall: pick(['#b9b5aa', '#9fa6a8', '#b0a290']) });
  }

  // ---------- Kampung padat ----------
  let woodHouses = 0;
  for (let gz = WORLD.minZ + 100; gz < WORLD.maxZ - 100; gz += 12.6) for (let gx = WORLD.minX + 100; gx < WORLD.maxX - 100; gx += 12.6) {
    const x = gx + R(-1.5, 1.5), z = gz + R(-1.5, 1.5);
    const land = landUse(x, z);
    if (!(land === LAND.URBAN || (land === LAND.HIGHRISE && rnd() < 0.35)) || rnd() < 0.05) continue;
    if (occ.at(x, z)) continue;
    const r = nearestRoad(x, z);
    let rot;
    if (r && r.dist < 30) rot = Math.atan2(r.dx, r.dz) + (rnd() < 0.5 ? 0 : Math.PI / 2) * 2 + Math.PI / 2;
    else rot = fbm(x / 210, z / 210) * 3.1 + Math.floor(rnd() * 4) * Math.PI / 2;
    const t = rnd(), v = t < 0.36 ? 0 : t < 0.63 ? 1 : t < 0.8 ? 2 : 3;
    if (r && (r.road.type === 'village' || r.road.type === 'dirt') && r.dist < 22 && woodHouses < 420 && rnd() < 0.18 && occ.free(x, z, 5.5, 5, rot)) {
      woodHouses++; house(x, z, rot); continue;
    }
    prefab(v, x, z, rot);
  }

  // ---------- Bangun mesh ----------
  const meshes = batch.build(scene, mats);
  const meshOf = new Map();
  let mi = 0;
  for (const b of batch.map.values()) if (b.count) meshOf.set(b, meshes[mi++]);
  for (const o of [...later, ...canopies]) o.hide = () => o.ranges.forEach((r) => hideRange(meshOf.get(r.b), r.s, r.e));
  // atap tol berada di luar 'later'
  for (const o of col.all) if (o.ranges && !o.hide) o.hide = () => o.ranges.forEach((r) => hideRange(meshOf.get(r.b), r.s, r.e));
  for (const o of col.all) {
    if (!o.onBreak) continue;
    const fn = o.onBreak;
    o.onBreak = () => {
      const extra = fn();
      if (extra && extra.ranges && !extra.hide) extra.hide = () => extra.ranges.forEach((r) => hideRange(meshOf.get(r.b), r.s, r.e));
      return extra;
    };
  }

  const chunkMeshes = [];
  for (const [si, list] of signCells.values()) {
    const m = new THREE.Mesh(mergeGeometries(list), signMats[si]); m.name = 'sign'; scene.add(m); chunkMeshes.push(m);
  }
  for (const n of neon) {
    if (!n.geos.length) continue;
    const m = new THREE.Mesh(mergeGeometries(n.geos), n.m); m.name = 'neon_sign'; scene.add(m);
  }
  if (tubes.length) { const m = new THREE.Mesh(mergeGeometries(tubes), tubeMat); m.name = 'neon_tube'; scene.add(m); }
  night.neon = { signs: neon.map((n) => n.m), tube: tubeMat };

  // instancing per petak 320 m: tingkat dekat (detail penuh) dan jauh (kotak + atap pelana)
  const geos = PREFABS.map((p) => {
    const parts = p.build(), out = {};
    for (const k in parts) if (parts[k].count) out[k] = parts[k].geometry();
    return out;
  });
  const partMat = { wall: mats.concrete, roof: mats.tile, metal: mats.metal, glass: mats.lit, trim: mats.concrete };
  const unitBox = new GeoBuilder(); unitBox.box(0, 0, 0, 1, 1, 1, 0, white, 0.25, 'xXzZY');
  const unitRoof = new GeoBuilder(); unitRoof.gable(0, 0, 0, 1, 1, 1, 0, white, white, 0.04);
  const lowBox = unitBox.geometry(), lowRoof = unitRoof.geometry();
  const cells = new Map();
  for (const it of placed) {
    const k = Math.floor(it.x / 320) + ':' + Math.floor(it.z / 320);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  const o = new THREE.Object3D(), tmpColor = new THREE.Color(), lodGroups = [];
  const instanced = (group, geo, mat, list, name, matrixOf, colorOf, cast) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      matrixOf(it); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, colorOf(it));
    });
    m.computeBoundingSphere(); m.castShadow = cast; m.receiveShadow = true; m.name = name;
    group.add(m);
    return m;
  };
  for (const [key, list] of cells) {
    const [cx, cz] = key.split(':').map(Number);
    const hi = new THREE.Group(), lo = new THREE.Group();
    const byV = new Map();
    for (const it of list) { if (!byV.has(it.v)) byV.set(it.v, []); byV.get(it.v).push(it); }
    for (const [v, items] of byV) {
      for (const part in geos[v]) {
        const colorOf = part === 'wall' ? (it) => it.wall : part === 'roof' ? (it) => tmpColor.set(it.roof) : part === 'metal' ? (it) => tmpColor.set(it.metal) : () => white;
        instanced(hi, geos[v][part], v === 6 && part === 'wall' ? mats.stone : partMat[part], items, `house${v}_${part}`,
          (it) => { o.position.set(it.x, it.y, it.z); o.rotation.set(0, it.rot, 0); o.scale.set(1, 1, 1); }, colorOf, part !== 'glass');
      }
    }
    instanced(lo, lowBox, mats.concrete, list, 'house_lod_body',
      (it) => { const p = PREFABS[it.v]; o.position.set(it.x, it.y, it.z); o.rotation.set(0, it.rot, 0); o.scale.set(p.w, p.h, p.d); }, (it) => it.wall, false);
    instanced(lo, lowRoof, mats.tile, list, 'house_lod_roof',
      (it) => { const p = PREFABS[it.v]; o.position.set(it.x, it.y + p.h, it.z); o.rotation.set(0, it.rot, 0); o.scale.set(p.w, p.rh, p.d); }, (it) => tmpColor.set(it.roof), false);
    lo.visible = false;
    scene.add(hi, lo);
    const center = new THREE.Vector3((cx + 0.5) * 320, 6, (cz + 0.5) * 320);
    lodGroups.push({ center, radius: 226, hi, lo });
  }
  // kontainer
  {
    const geo = new GeoBuilder(); geo.box(0, 0, 0, 12.2, 2.6, 2.45, 0, white, 3);
    const byCell = new Map();
    for (const b of boxes) { const k = Math.floor(b.x / 320) + ':' + Math.floor(b.z / 320); if (!byCell.has(k)) byCell.set(k, []); byCell.get(k).push(b); }
    const g = geo.geometry();
    for (const list of byCell.values()) chunkMeshes.push(instanced(scene, g, mats.metal, list, 'containers',
      (it) => { o.position.set(it.x, it.y, it.z); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); }, (it) => tmpColor.set(it.color), true));
  }

  const detailMeshes = [...meshes.filter((m) => ['lit', 'paint', 'metal', 'neon'].includes(m.name)), ...chunkMeshes];
  const batchMeshes = meshes.filter((m) => !['lit', 'paint', 'metal', 'neon', 'gold'].includes(m.name));
  return { night, arms, boats, lamps, cityTrees, smallTrees, deadTrees, fires, fountains, occ, fishingDecks, materials: mats, detailMeshes, batchMeshes, lodGroups, counts: { buildings: placed.length, woodHouses, carts } };
}
