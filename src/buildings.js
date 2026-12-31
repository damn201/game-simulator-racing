// Shape grammar: kota, rumah desa dari kayu, kampung nelayan, pom bensin, gerbang tol, pagar, lampu jalan.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, Batcher, C, smooth } from './util.js';
import { facade, signTexture } from './textures.js';
import { CITY_X, CITY_Z, ROADS, nearestRoad, riverDist, coastZ, ZONES, naturalH } from './layout.js';
import { gridH } from './terrain.js';
import { hideRange } from './destruct.js';
import { snowPatch } from './season.js';

export function buildStructures(scene, T, grid, col) {
  const rnd = mulberry32(2026);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const R = (a, b) => a + rnd() * (b - a);
  const gy = (x, z) => gridH(grid, x, z);

  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const night = { windows: [], glow: [] };
  const mats = {
    wood: std({ map: T.wood.map, normalMap: T.wood.normalMap, roughnessMap: T.wood.roughnessMap, roughness: 1 }),
    tile: std({ map: T.roofTile.map, normalMap: T.roofTile.normalMap, roughness: 0.75 }),
    metal: std({ map: T.metalRoof.map, normalMap: T.metalRoof.normalMap, roughness: 0.5, metalness: 0.55 }),
    concrete: std({ map: T.concrete.map, normalMap: T.concrete.normalMap, roughness: 0.88 }),
    paint: std({ roughness: 0.45, metalness: 0.2 }),
    glass: std({ color: C('#1a2733'), roughness: 0.08, metalness: 0.9 }),
    lit: std({ color: C('#33414f'), roughness: 0.2, metalness: 0.4, emissive: C('#ffb864'), emissiveIntensity: 0 }),
    neon: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
  night.windows.push([mats.lit, 2.2]);
  for (const k of ['wood', 'tile', 'metal', 'concrete', 'paint']) snowPatch(mats[k]);
  for (let s = 0; s < 4; s++) {
    const f = facade(s, 40 + s);
    mats['fac' + s] = std({ map: f.map, emissiveMap: f.emissiveMap, emissive: C('#ffffff'), emissiveIntensity: 0, roughnessMap: f.roughnessMap, roughness: 1, metalness: s === 1 ? 0.45 : 0.1 });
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

  // ---------- Grammar gedung ----------
  function facadeBox(style, x, y, z, w, h, d, tint) {
    const b = batch.get('fac' + style, x, z);
    const tv = 13.6, tu = 12.8, hw = w / 2, hd = d / 2;
    const q = (a, bb, c, dd, len) => b.quad(a, bb, c, dd, [0, 0, Math.max(1, Math.round(len / 3.2)) / 4, h / tv], tint);
    q([x - hw, y, z + hd], [x + hw, y, z + hd], [x + hw, y + h, z + hd], [x - hw, y + h, z + hd], w);
    q([x + hw, y, z - hd], [x - hw, y, z - hd], [x - hw, y + h, z - hd], [x + hw, y + h, z - hd], w);
    q([x + hw, y, z + hd], [x + hw, y, z - hd], [x + hw, y + h, z - hd], [x + hw, y + h, z + hd], d);
    q([x - hw, y, z - hd], [x - hw, y, z + hd], [x - hw, y + h, z + hd], [x - hw, y + h, z - hd], d);
    void tu;
  }
  const roofKit = (x, y, z, w, d) => {
    const c = batch.get('concrete', x, z);
    c.box(x, y, z, w, 0.35, d, 0, C('#8d8a84'), 4, 'Y');
    for (const [ox, oz, ww, dd] of [[0, d / 2, w, 0.4], [0, -d / 2, w, 0.4], [w / 2, 0, 0.4, d], [-w / 2, 0, 0.4, d]])
      c.box(x + ox, y, z + oz, ww, 1.1, dd, 0, C('#b5b0a8'), 4);
    for (let i = 0; i < 3; i++)
      batch.get('metal', x, z).box(x + R(-w / 3, w / 3), y + 0.35, z + R(-d / 3, d / 3), R(1.5, 3), R(0.8, 1.8), R(1.5, 3), 0, white, 2);
    if (rnd() < 0.45) batch.get('metal', x, z).cylinder(x + R(-w / 4, w / 4), y + 0.35, z + R(-d / 4, d / 4), 1.6, 1.6, 3, 14, C('#d8a860'));
    if (rnd() < 0.4) {
      const ax = x + R(-w / 4, w / 4), az = z + R(-d / 4, d / 4);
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
  function neonTower(x, z, w, d, top, cw, cd) {
    if (nrnd() < 0.75) {
      const def = neon[Math.floor(nrnd() * neon.length)];
      const face = Math.floor(nrnd() * 4), nx = [0, 0, 1, -1][face], nz = [1, -1, 0, 0][face];
      const span = nx ? d : w;
      const g = def.vertical ? new THREE.PlaneGeometry(1.9, 6.2) : new THREE.PlaneGeometry(Math.min(span - 2, 11), 2.3);
      g.rotateY(Math.atan2(nx, nz));
      const along = def.vertical ? (nrnd() < 0.5 ? -1 : 1) * (span / 2 - 1.6) : 0;
      g.translate(x + nx * (w / 2 + 0.14) + (nz ? along : 0), def.vertical ? 10.4 : 11.4, z + nz * (d / 2 + 0.14) + (nx ? along : 0));
      def.geos.push(g);
    }
    if (nrnd() < 0.55) {
      const col_ = C(neonColors[Math.floor(nrnd() * neonColors.length)]);
      for (const [ox, oz, ww, dd] of [[0, cd / 2 + 0.34, cw + 0.7, 0.12], [0, -cd / 2 - 0.34, cw + 0.7, 0.12], [cw / 2 + 0.34, 0, 0.12, cd + 0.7], [-cw / 2 - 0.34, 0, 0.12, cd + 0.7]]) {
        const g = new THREE.BoxGeometry(ww, 0.16, dd);
        g.translate(x + ox, top - 0.2, z + oz);
        g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => col_.toArray()).flat(), 3));
        tubes.push(g);
      }
    }
  }
  function tower(x, z, w, d, core) {
    const style = Math.floor(rnd() * 4), tint = C(pick(['#ffffff', '#e8eef5', '#f3e9dc', '#dfe8e2']));
    let y = 6;
    facadeBox(pick([2, 3]), x, y, z, w, 6.8, d, tint); // podium
    batch.get('concrete', x, z).box(x, y + 6.8, z, w + 0.8, 0.5, d + 0.8, 0, C('#9c978f'), 4);
    y += 7.3;
    let cw = w - 4, cd = d - 4;
    const floors = Math.round(R(3, 8) + core * core * R(6, 22));
    const tiers = floors > 12 ? 3 : floors > 7 ? 2 : 1;
    for (let t = 0; t < tiers; t++) {
      const h = Math.max(2, Math.round(floors / tiers)) * 3.4;
      facadeBox(style, x, y, z, cw, h, cd, tint);
      y += h;
      batch.get('concrete', x, z).box(x, y, z, cw + 0.6, 0.4, cd + 0.6, 0, C('#c9c4bb'), 4);
      y += 0.4;
      if (t < tiers - 1) { cw -= R(2, 4); cd -= R(2, 4); }
    }
    roofKit(x, y, z, cw, cd);
    neonTower(x, z, w, d, y, cw, cd);
    col.box(x, z, w / 2, d / 2);
  }

  const shopNames = ['WARUNG KOPI', 'BENGKEL JAYA', 'TOKO SEMBAKO', 'BAKSO PAK DE', 'NASI PADANG', 'APOTEK SEHAT', 'PULSA 24 JAM', 'MARTABAK MANIS', 'TAMBAL BAN', 'ES CAMPUR'];
  const signMats = shopNames.map((n, i) => {
    const t = signTexture(n, ['#b3261e', '#14508f', '#146b3a', '#7a2d83', '#a35a00'][i % 5]);
    const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: white, emissiveIntensity: 0.15, roughness: 0.6 });
    night.glow.push([m, 1.4, 0.15]);
    return m;
  });
  const signGeos = shopNames.map(() => []);
  function ruko(x, z, w, d, dirZ) {
    const units = Math.max(1, Math.round(w / 8)), uw = w / units;
    for (let i = 0; i < units; i++) {
      const cx = x - w / 2 + uw * (i + 0.5), floors = 2 + Math.floor(rnd() * 2);
      const tint = C(pick(['#f1d9b5', '#c6dbe8', '#e9c2b8', '#d6e6c3', '#eeeade']));
      const c = batch.get('concrete', cx, z);
      c.box(cx, 6, z, uw - 0.15, 3.4, d - 1.6, 0, tint, 4);
      facadeBox(pick([0, 2, 3]), cx, 9.4, z, uw - 0.15, floors * 3.4, d, tint);
      roofKit(cx, 9.4 + floors * 3.4, z, uw - 0.15, d);
      const front = z + dirZ * (d / 2 - 0.75);
      batch.get('lit', cx, z).box(cx, 6.1, front, uw - 1.6, 2.5, 0.12, 0, white, 4);
      const aw = batch.get('paint', cx, z);
      aw.box(cx, 8.9, z + dirZ * (d / 2 + 0.5), uw - 0.4, 0.15, 2.2, 0, C(pick(['#b3261e', '#14508f', '#146b3a', '#d98b00'])), 4);
      const si = Math.floor(rnd() * shopNames.length);
      const sg = new THREE.PlaneGeometry(uw - 0.8, 1.2);
      if (dirZ < 0) sg.rotateY(Math.PI);
      sg.translate(cx, 9.85, z + dirZ * (d / 2 + 0.12));
      signGeos[si].push(sg);
    }
    col.box(x, z, w / 2, d / 2);
  }

  const cityTrees = [], lamps = [], smallTrees = [];
  for (let i = 0; i < CITY_X.length - 1; i++) for (let j = 0; j < CITY_Z.length - 1; j++) {
    const x0 = CITY_X[i] + 6, x1 = CITY_X[i + 1] - 6, z0 = CITY_Z[j] + 6, z1 = CITY_Z[j + 1] - 6;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, bw = x1 - x0, bd = z1 - z0;
    batch.get('concrete', cx, cz).box(cx, 5.3, cz, bw, 0.82, bd, 0, C('#a7a299'), 5, 'xXzZY');
    for (let x = x0 + 8; x < x1 - 4; x += 16) for (const z of [z0 + 1.6, z1 - 1.6]) smallTrees.push([x, 6.1, z]);
    const core = 1 - smooth(60, 340, Math.hypot(cx - 485, cz - 170));
    const ix = x0 + 4.5, iw = bw - 9, iz = z0 + 4.5, id = bd - 9;
    const roll = rnd();
    if (i === 1 && j === 2) { // alun-alun
      batch.get('concrete', cx, cz).cylinder(cx, 6.1, cz, 9, 9, 0.9, 32, C('#cfc9bd'), false);
      batch.get('glass', cx, cz).cylinder(cx, 6.1, cz, 8.6, 8.6, 0.6, 32, C('#5fb6c9'));
      batch.get('concrete', cx, cz).cylinder(cx, 6.1, cz, 1.6, 0.6, 5, 16, C('#e6e0d4'));
      col.circle(cx, cz, 9.2, 8);
      for (let k = 0; k < 22; k++) {
        const a = (k / 22) * Math.PI * 2;
        cityTrees.push([cx + Math.cos(a) * 26, 6.1, cz + Math.sin(a) * 26]);
      }
    } else if (core > 0.5 || roll < 0.45) {
      const nx = bw > 80 ? 2 : 1;
      for (let a = 0; a < nx; a++) for (let b = 0; b < 2; b++) {
        const lw = iw / nx, ld = id / 2;
        tower(ix + lw * (a + 0.5), iz + ld * (b + 0.5), lw - R(5, 10), ld - R(5, 9), core);
      }
    } else {
      ruko(cx, iz + 7, iw, 13, -1);
      ruko(cx, iz + id - 7, iw, 13, 1);
      for (let k = 0; k < 7; k++) cityTrees.push([R(ix + 4, ix + iw - 4), 6.1, cz + R(-14, 14)]);
    }
  }

  // ---------- Rumah kayu (desa) ----------
  const occupied = [];
  const free = (x, z, r) => occupied.every((o) => Math.hypot(o[0] - x, o[1] - z) > o[2] + r);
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
    occupied.push([x, z, Math.max(w, d) * 0.75]);
  }

  // ---------- Pagar ----------
  function fence(x, z, rot) {
    const y = gy(x, z);
    if (y < 0.5 || riverDist(x, z) < 20) return;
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
    occupied.push([x, z, 19]);
  }
  gasStation(872, 142, 0);
  gasStation(-545, -118, 0);
  gasStation(-330, 396, Math.PI);

  // ---------- Gerbang tol ----------
  const tollSign = signTexture('GERBANG TOL TELUK NUSA', '#0f6b3c', '#ffffff', 1024, 128);
  const tollMat = new THREE.MeshStandardMaterial({ map: tollSign, emissiveMap: tollSign, emissive: white, emissiveIntensity: 0.25 });
  night.glow.push([tollMat, 1.5, 0.25]);
  const arms = [];
  const tol = ROADS.find((r) => r.id === 'tol');
  function tollGate(qx, qz) {
    let bi = 1, bd = 1e9;
    tol.pts.forEach((p, i) => { const d = Math.hypot(p.x - qx, p.z - qz); if (d < bd && i > 0 && i < tol.pts.length - 1) { bd = d; bi = i; } });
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
    occupied.push([p.x, p.z, 16]);
  }
  tollGate(-340, -260);
  tollGate(270, 456);

  // ---------- Desa: rumah & pagar ----------
  along(['desa', 'desa2', 'desa3'], 17, (x, z, tx, tz) => {
    for (const side of [-1, 1]) {
      if (rnd() < 0.18) continue;
      const off = R(10.5, 14);
      const hx = x - tz * side * off, hz = z + tx * side * off;
      const n = nearestRoad(hx, hz);
      if ((n && n.dist < 6.5) || riverDist(hx, hz) < 36 || !free(hx, hz, 6) || hx > ZONES.city.x0 - 40 || hz > ZONES.paddy.z0 - 6) continue;
      // hadapkan beranda ke jalan
      house(hx, hz, Math.atan2(x - hx, z - hz));
      if (rnd() < 0.5) smallTrees.push([hx + R(-7, 7), gy(hx, hz), hz + R(5, 8) * side]);
    }
    for (const side of [-1, 1]) fence(x - tz * side * 5.2, z + tx * side * 5.2, Math.atan2(-tz, tx));
    for (const side of [-1, 1]) fence(x - tz * side * 5.2 + tx * 3, z + tx * side * 5.2 + tz * 3, Math.atan2(-tz, tx));
  });
  // gubuk sawah
  for (const [x, z] of [[-820, 160], [-540, 290], [-430, 150], [-730, 320]]) house(x, z, rnd() * 6.3, 0.9);
  // pagar pematang luar
  for (let x = -888; x < -352; x += 3) { fence(x, ZONES.paddy.z0 - 3, 0); fence(x, ZONES.paddy.z1 + 4, 0); }

  // ---------- Kampung nelayan ----------
  const boats = [];
  const fishingDecks = [];
  for (let x = ZONES.fishing.x0; x <= ZONES.fishing.x1; x += 19) {
    const cz = coastZ(x);
    for (const off of [-30, -4]) {
      if (rnd() < 0.15) continue;
      const hx = x + R(-4, 4), hz = cz + off + R(-4, 4);
      const n = nearestRoad(hx, hz);
      if (n && n.dist < 8) continue;
      house(hx, hz, Math.PI + R(-0.3, 0.3), off > -10 ? Math.max(0.6, 1.8 - gy(hx, hz)) : 0.5);
    }
  }
  for (const jx of [-690, -560, -450]) {
    const z0 = coastZ(jx) - 2;
    const b = batch.get('wood', jx, z0);
    for (let z = z0; z < z0 + 48; z += 1.05) b.box(jx, 1.0, z, 3.4, 0.18, 0.95, 0, C(pick(['#a98a66', '#8d7152', '#b99b78'])), 2);
    for (let z = z0; z < z0 + 48; z += 6) for (const s of [-1.6, 1.6]) b.cylinder(jx + s, -7, z, 0.18, 0.18, 8.6, 7, C('#5d4632'));
    fishingDecks.push([jx, z0, 48]);
    for (let k = 0; k < 4; k++) boats.push([jx + (k % 2 ? 4.5 : -4.5) + R(-1, 1), coastZ(jx) + 14 + k * 9, R(-0.3, 0.3)]);
  }
  for (let k = 0; k < 9; k++) boats.push([R(-730, -420), coastZ(-600) + R(55, 150), R(0, 6.3)]);
  // rak jemur ikan
  for (let k = 0; k < 14; k++) {
    const x = R(ZONES.fishing.x0, ZONES.fishing.x1), z = coastZ(x) - R(16, 46);
    const n = nearestRoad(x, z);
    if ((n && n.dist < 3) || !free(x, z, 3)) continue;
    const y = gy(x, z);
    breakable({ x, y, z, r: 1.8, top: 1.6, type: 'Rak jemur ikan', score: 25, colors: [C('#a98a66'), C('#c9d2d6')], pieces: 12, size: [0.8, 0.06, 0.16] }, () => {
      const b = batch.get('wood', x, z);
      for (const sx of [-1.5, 1.5]) b.box(x + sx, y, z, 0.12, 1.5, 0.12, 0, C('#8d7152'), 2);
      b.box(x, y + 1.45, z, 3.3, 0.08, 1.2, 0, C('#b99b78'), 2);
      for (let i = 0; i < 9; i++) batch.get('metal', x, z).box(x - 1.3 + i * 0.32, y + 1.54, z + R(-0.4, 0.4), 0.14, 0.05, 0.5, R(-0.4, 0.4), C('#dfe6ea'), 1);
    });
  }

  // ---------- Lampu jalan ----------
  along(['tol', ...CITY_X.map((x) => 'kx' + x), ...CITY_Z.map((z) => 'kz' + z)], 46, (x, z, tx, tz, r) => {
    const side = r.w / 2 + 1.4;
    const lx = x - tz * side, lz = z + tx * side;
    const n = nearestRoad(lx, lz);
    if ((n && n.dist < 0.5) || riverDist(lx, lz) < 34 || !free(lx, lz, 1)) return;
    lamps.push([lx, (n ? n.y : gy(lx, lz)), lz, Math.atan2(tz, -tx)]);
  });
  // lampu desa
  along(['desa', 'pantai'], 62, (x, z, tx, tz, r) => {
    const side = r.w / 2 + 1.6;
    const lx = x - tz * side, lz = z + tx * side;
    const n = nearestRoad(lx, lz);
    if ((n && n.dist < 0.5) || riverDist(lx, lz) < 34 || !free(lx, lz, 1)) return;
    lamps.push([lx, gy(lx, lz), lz, Math.atan2(tz, -tx)]);
  });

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

  signGeos.forEach((list, i) => {
    if (!list.length) return;
    const m = new THREE.Mesh(mergeGeometries(list), signMats[i]); m.name = 'sign'; scene.add(m);
  });

  for (const n of neon) {
    if (!n.geos.length) continue;
    const m = new THREE.Mesh(mergeGeometries(n.geos), n.m); m.name = 'neon_sign'; scene.add(m);
  }
  if (tubes.length) { const m = new THREE.Mesh(mergeGeometries(tubes), tubeMat); m.name = 'neon_tube'; scene.add(m); }
  night.neon = { signs: neon.map((n) => n.m), tube: tubeMat };

  const detailMeshes = meshes.filter((m) => ['lit', 'paint', 'metal', 'neon'].includes(m.name));
  return { night, arms, boats, lamps, cityTrees, smallTrees, occupied, fishingDecks, materials: mats, detailMeshes };
}

export { naturalH };
