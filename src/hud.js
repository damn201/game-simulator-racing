// Antarmuka: menu, HUD, minimap, kontrol sentuh.
import { WORLD, LAND, ROADS, RIVERS, DISTRICT_LABELS, landUse, seaDist } from './layout.js';
import { gridH } from './terrain.js';
import { ROUTES } from './race.js';

const $ = (id) => document.getElementById(id);
export const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export function makeMapCanvas(grid, scale = 0.42) {
  const w = Math.round((WORLD.maxX - WORLD.minX) * scale), h = Math.round((WORLD.maxZ - WORLD.minZ) * scale);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  const LC = {
    [LAND.OUTSIDE]: [58, 82, 52], [LAND.URBAN]: [104, 100, 96], [LAND.INDUSTRY]: [122, 108, 100], [LAND.PARK]: [56, 106, 58],
    [LAND.PADDY]: [118, 140, 66], [LAND.TAMBAK]: [52, 100, 108], [LAND.HIGHRISE]: [126, 124, 134], [LAND.OLDTOWN]: [140, 104, 82],
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wx = WORLD.minX + x / scale, wz = WORLD.minZ + y / scale;
    const hh = gridH(grid, wx, wz), sh = (hh - gridH(grid, wx + 6, wz + 6)) * 5;
    const water = seaDist(wx, wz) < 0;
    const col = water ? [28, 66, 90] : LC[landUse(wx, wz)] ?? LC[LAND.URBAN];
    const i = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) img.data[i + k] = col[k] + (water ? 0 : sh);
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = '#2f6f92'; g.lineWidth = Math.max(2, 20 * scale);
  for (const r of RIVERS) {
    g.beginPath();
    r.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo']((x - WORLD.minX) * scale, (z - WORLD.minZ) * scale));
    g.stroke();
  }
  const style = { highway: ['#ffc845', 16], asphalt: ['#e8ebef', 10], village: ['#f4d9a8', 7], dirt: ['#b98a5a', 6] };
  g.lineCap = g.lineJoin = 'round';
  for (const r of ROADS) {
    g.strokeStyle = style[r.type][0]; g.lineWidth = Math.max(2, style[r.type][1] * scale * 0.9);
    g.beginPath();
    r.pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p.x - WORLD.minX) * scale, (p.z - WORLD.minZ) * scale));
    g.stroke();
  }
  return { canvas: c, scale };
}

export class HUD {
  constructor(grid, actions) {
    this.map = makeMapCanvas(grid);
    this.mini = $('minimap').getContext('2d');
    this.actions = actions;
    this.toastT = 0;
    const races = $('races');
    ROUTES.forEach((r, i) => {
      const b = document.createElement('button');
      b.innerHTML = `<b>${r.name}</b><small>${r.desc}</small>`;
      b.onclick = () => actions.race(i);
      races.appendChild(b);
    });
    $('btnFree').onclick = () => actions.free();
    $('btnChase').onclick = () => actions.chase();
    $('btnStats').onclick = () => actions.stats();
    $('btnResume').onclick = () => actions.resume();
    $('btnMenu').onclick = () => actions.menu();
    $('btnPause').onclick = () => actions.pause();
    $('btnAgain').onclick = () => actions.again();
    $('btnFinishMenu').onclick = () => actions.menu();
    for (const id of ['selCar', 'selTime', 'selQuality', 'selTraffic', 'selPolice', 'selSeason', 'selSpeed']) $(id).onchange = (e) => actions[id](e.target.value);
    for (const b of document.querySelectorAll('[data-tp]')) b.onclick = () => actions.teleport(+b.dataset.tp);
    $('btnMap').onclick = () => this.toggleMap();
    $('bigmap').onclick = () => this.toggleMap(false);
  }

  show(id) {
    for (const s of ['title', 'pause', 'finish']) $(s).hidden = s !== id;
    $('hud').hidden = id === 'title';
  }

  toast(text, secs = 1.6) { $('toast').textContent = text; this.toastT = secs; $('toast').style.opacity = 1; }

  banner(title, sub) {
    $('bannerTitle').textContent = title; $('bannerSub').textContent = sub;
    $('banner').hidden = false; this.bannerT = 3;
  }

  toggleMap(v) { $('bigmap').hidden = v === undefined ? !$('bigmap').hidden : !v; }

  update(dt, s) {
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('toast').style.opacity = 0; }
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) $('banner').hidden = true;
    const po = s.police;
    $('wanted').hidden = !po.stars;
    if (po.stars) {
      $('stars').textContent = '★'.repeat(po.stars) + '☆'.repeat(3 - po.stars);
      const busting = po.bust > 0.02;
      $('wlabel').textContent = busting ? 'Akan ditangkap! Cepat pergi' : po.evade > 0.02 ? 'Meloloskan diri...' : 'Dikejar polisi';
      $('wbar').style.width = `${(busting ? po.bust : po.evade) * 100}%`;
      $('wbar').style.background = busting ? '#ff3040' : '#46e06a';
    }
    $('speed').textContent = Math.round(Math.abs(s.speed) * 3.6);
    $('gear').textContent = s.gear ?? 1;
    $('nitro').style.width = `${s.boost * 100}%`;
    $('zone').textContent = s.zone;
    $('clock').textContent = s.clock;
    $('surface').textContent = s.surface;
    $('score').textContent = s.score.toLocaleString('id-ID');
    $('broken').textContent = s.broken;
    const rc = s.race;
    $('raceinfo').hidden = !rc;
    if (rc) {
      $('rtime').textContent = fmt(Math.max(0, rc.time));
      $('rcp').textContent = `${rc.cp}/${rc.cps.length}`;
      $('rpos').textContent = `${rc.rank()}/4`;
    }
    this.drawMini(s);
    if (!$('bigmap').hidden) this.drawBig(s);
  }

  drawMini(s) {
    const g = this.mini, S = 200, { canvas, scale } = this.map;
    const zoom = 0.95;
    g.save();
    g.clearRect(0, 0, S, S);
    g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#1d4a66'; g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(s.heading - Math.PI);
    g.scale(zoom / scale * 0.55, zoom / scale * 0.55);
    g.translate(-(s.x - WORLD.minX) * scale, -(s.z - WORLD.minZ) * scale);
    g.drawImage(canvas, 0, 0);
    const k = scale;
    const dot = (x, z, col, r) => { g.fillStyle = col; g.beginPath(); g.arc((x - WORLD.minX) * k, (z - WORLD.minZ) * k, r, 0, 6.3); g.fill(); };
    for (const c of s.traffic) dot(c.f.pos.x, c.f.pos.z, '#7fd4ff', 3.2);
    for (const u of s.police.positions()) dot(u.p.x, u.p.z, u.chase && Math.floor(s.time * 4) % 2 ? '#ff2030' : '#2050ff', 8);
    if (s.race) {
      for (const rv of s.race.rivals) dot(rv.car.group.position.x, rv.car.group.position.z, '#ff4fd8', 6);
      if (s.race.gate.visible) dot(s.race.gate.position.x, s.race.gate.position.z, '#38e8ff', 11);
    }
    g.restore();
    g.fillStyle = '#ff2a2a'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(S / 2, S / 2 - 10); g.lineTo(S / 2 + 7, S / 2 + 8); g.lineTo(S / 2, S / 2 + 4); g.lineTo(S / 2 - 7, S / 2 + 8); g.closePath(); g.fill(); g.stroke();
  }

  drawBig(s) {
    const c = $('bigcanvas'), { canvas, scale } = this.map;
    if (c.width !== canvas.width) { c.width = canvas.width; c.height = canvas.height; }
    const g = c.getContext('2d');
    g.drawImage(canvas, 0, 0);
    g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.75)'; g.fillStyle = '#fff';
    const big = ['Monas', 'Kota Tua', 'Tanjung Priok', 'Muara Angke', 'Cengkareng', 'Kalideres', 'Kelapa Gading', 'Cakung', 'Rorotan', 'Tanah Abang', 'Senayan', 'Kebayoran Baru', 'Kebon Jeruk', 'Pondok Indah', 'Ragunan', 'Jagakarsa', 'Jatinegara', 'Halim', 'Taman Mini', 'Cibubur'];
    for (const [t, x, z] of [...DISTRICT_LABELS.filter((d) => big.includes(d[0])), ['LAUT JAWA', -300, -2200], ['PERBUKITAN BOGOR', 100, 2520]]) {
      const px = (x - WORLD.minX) * scale, py = (z - WORLD.minZ) * scale;
      g.strokeText(t, px, py); g.fillText(t, px, py);
    }
    g.save();
    g.translate((s.x - WORLD.minX) * scale, (s.z - WORLD.minZ) * scale);
    g.rotate(Math.PI - s.heading);
    g.fillStyle = '#ff2a2a'; g.strokeStyle = '#fff'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -18); g.lineTo(12, 14); g.lineTo(-12, 14); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}

export function setupInput(onKey) {
  const keys = new Set();
  const touch = { left: 0, right: 0, gas: 0, brake: 0, hand: 0, boost: 0 };
  addEventListener('keydown', (e) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (!e.repeat) onKey(e.code);
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  for (const b of document.querySelectorAll('[data-touch]')) {
    const k = b.dataset.touch;
    const set = (v) => (e) => { e.preventDefault(); touch[k] = v; b.classList.toggle('on', !!v); };
    b.addEventListener('pointerdown', set(1));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, set(0));
  }
  if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  const has = (...c) => (c.some((k) => keys.has(k)) ? 1 : 0);
  return () => ({
    throttle: has('KeyW', 'ArrowUp') || touch.gas,
    brake: has('KeyS', 'ArrowDown') || touch.brake,
    steer: (has('KeyD', 'ArrowRight') || touch.right) - (has('KeyA', 'ArrowLeft') || touch.left),
    hand: has('Space') || touch.hand,
    boost: has('ShiftLeft', 'ShiftRight') || touch.boost,
  });
}
