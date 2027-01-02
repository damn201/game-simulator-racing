// Teluk Nusa Racing - titik masuk game.
import * as THREE from 'three';
import { uniforms, gridH } from './terrain.js';
import { zoneName, roadById, mapX, mapZ } from './layout.js';
import { buildWorld } from './world.js';
import { GrassField } from './grass.js';
import { SEASONS, PRESET_HOURS, sampleSky, presetName } from './season.js';
import { makeSky, makeLights, makeWater } from './environment.js';
import { Pipeline } from './post.js';
import { GPUParticles } from './particles.js';
import { buildCar } from './car.js';
import { Vehicle } from './physics.js';
import { Race, ROUTES } from './race.js';
import { Sound } from './audio.js';
import { HUD, setupInput, fmt } from './hud.js';
import { clamp, lerp, C } from './util.js';
import { CullingManager } from './lod.js';
import { RoadGraph } from './roadgraph.js';
import { Traffic } from './traffic.js';
import { Police } from './police.js';

const $ = (id) => document.getElementById(id);
const QUALITY = {
  rendah: { ratio: 0.7, shadow: 1024, refl: false, ao: false, blur: false, steps: 9, grass: 130, lod: 0.7, traffic: 0.55, carLod: 55, vfog: false, blades: 24000 },
  sedang: { ratio: 1, shadow: 2048, refl: true, ao: true, blur: true, steps: 18, grass: 240, lod: 1, traffic: 1, carLod: 85, vfog: true, blades: 55000 },
  tinggi: { ratio: 1.5, shadow: 4096, refl: true, ao: true, blur: true, steps: 30, grass: 380, lod: 1.7, traffic: 1.2, carLod: 140, vfog: true, blades: 90000 },
};
// [id jalan, titik pada gambar peta, nama]
const TELEPORTS = [
  ['merdeka', 835, 1108, 'Monas'], ['thamrin', 840, 1190, 'Bundaran HI'], ['gajahmada', 790, 890, 'Kota Tua'], ['cilincing', 1240, 718, 'Tanjung Priok'],
  ['pluit', 590, 735, 'Muara Angke'], ['rorotan', 1555, 830, 'Sawah Rorotan'], ['puncak', 1120, 2262, 'Puncak'], ['tol_dalam', 685, 1175, 'Jalan Tol'],
];
// Tempatkan mobil di lajur kiri jalan, di titik terdekat dari (px, py) pada peta.
function spot(id, px, py) {
  const pts = roadById(id).pts, x = mapX(px), z = mapZ(py);
  let k = 1, bd = 1e12;
  for (let i = 1; i < pts.length - 1; i++) { const d = (pts[i].x - x) ** 2 + (pts[i].z - z) ** 2; if (d < bd) { bd = d; k = i; } }
  const p = pts[k], a = pts[k - 1], b = pts[k + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  let tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
  if (tz > 0) { tx = -tx; tz = -tz; } // menghadap utara
  const off = Math.min(3, roadById(id).w * 0.22);
  return [p.x + tz * off, p.z - tx * off, Math.atan2(tx, tz)];
}
const START = () => spot('thamrin', 840, 1180);

async function main() {
  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(1);
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#a9c4de', 0.0005);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.4, 4000);

  const world = await buildWorld(scene, (p, label) => { $('bar').style.width = `${p * 100}%`; $('loadtext').textContent = label; });
  const { grid, col, built, veg, props, debris, terrain, roads } = world;

  $('loadtext').textContent = 'Menyiapkan langit, air, dan mobil';
  const sky = makeSky(); scene.add(sky.mesh);
  const { sun, hemi } = makeLights(scene);
  const water = makeWater(grid, veg.water);
  const pipe = new Pipeline(renderer, scene, camera, water);

  const makeCar = (model) => buildCar(model === 'garuda' ? '#eef1f4' : '#c4101a', '5', model);
  let car = makeCar('garuda'); scene.add(car.group);
  const grass = new GrassField(scene, grid, built.occ);
  const headlight = new THREE.SpotLight('#dbe8ff', 0, 120, 0.55, 0.6, 1.3);
  headlight.position.set(0, 0.9, 2.1); headlight.target.position.set(0, -0.6, 22); car.group.add(headlight, headlight.target);
  const flames = [-0.45, 0.45].map((x) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.9, 12, 1, true), new THREE.MeshBasicMaterial({ color: C('#4aa8ff').multiplyScalar(5), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.34, -2.8); m.visible = false; car.group.add(m); return m;
  });

  const dust = new GPUParticles(scene, { max: 3000, gravity: 0.6, drag: 1.8 });
  const sparks = new GPUParticles(scene, { max: 1500, additive: true, gravity: -9, drag: 0.7, shape: 'spark' });
  const race = new Race(scene, grid);
  const sound = new Sound();

  const state = { mode: 'title', time: 'siang', hour: PRESET_HOURS.siang, day: 1, season: 2, speed: 1, quality: 'sedang', score: 0, broken: 0, cam: 0, shake: 0, routeIndex: -1, density: 46, police: true, stats: false };
  const pending = [];
  const tmp = new THREE.Vector3(), v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const rand = (a) => (Math.random() - 0.5) * a;

  function breakObject(d, vel, chain = false, byPolice = false) {
    if (d.alive === false) return;
    d.alive = false;
    d.hide?.();
    debris.burst(d, vel.x, vel.z);
    const at = v3(d.x, d.y + 1, d.z);
    for (let i = 0; i < 16; i++) dust.emit(at.clone().add(v3(rand(3), rand(1.5), rand(3))), v3(vel.x * 0.25 + rand(7), Math.random() * 3, vel.z * 0.25 + rand(7)), C('#b59f7e'), 0.9 + Math.random(), 1.4, 2.5);
    if (d.explode) {
      for (let i = 0; i < 140; i++) sparks.emit(at, v3(rand(22), Math.random() * 14, rand(22)), C(Math.random() < 0.5 ? '#ff7a12' : '#ffc24a').multiplyScalar(3), 0.5 + Math.random() * 0.9, 0.55, 2);
      state.shake = 1; sound.hit(1.2);
    } else {
      sound.hit(0.7, 'wood'); state.shake = Math.max(state.shake, 0.25);
    }
    if (!byPolice) {
      state.score += d.score ?? 50; state.broken++;
      hud.toast(`${d.type} hancur  +${d.score ?? 50}`);
      vehicle.vel.multiplyScalar(d.r > 2 ? 0.86 : 0.96);
      if (!race.active) police.crime(clamp((d.score ?? 50) / 15, 3, 22));
    }
    const extra = d.onBreak?.();
    if (extra && !chain) pending.push({ t: 0.35, fn: () => breakObject(extra, vel, true, byPolice) });
  }

  const vehicle = new Vehicle({
    grid, col,
    onBreak: (d, vel) => breakObject(d, vel),
    onHit: (p) => {
      if (p < 3) return;
      sound.hit(p / 25); state.shake = Math.max(state.shake, Math.min(1, p / 30));
      const at = vehicle.pos.clone().add(v3(Math.sin(vehicle.heading) * 1.8, 0.7, Math.cos(vehicle.heading) * 1.8));
      for (let i = 0; i < Math.min(60, p * 3); i++) sparks.emit(at, v3(rand(12), Math.random() * 6, rand(12)), C('#ffb347').multiplyScalar(3), 0.3 + Math.random() * 0.4, 0.18, 0);
    },
    onLand: (air) => { state.shake = Math.min(1, air); sound.hit(air * 0.7); },
    onSplash: (p) => {
      sound.hit(1, 'splash');
      for (let i = 0; i < 260; i++) dust.emit(v3(p.x + rand(3), 0.1, p.z + rand(3)), v3(rand(9), 3 + Math.random() * 9, rand(9)), C('#d8ecf4'), 0.8 + Math.random() * 0.8, 0.8, 1.5);
      hud.toast('Tercebur! Kembali ke jalan', 2);
    },
  });
  vehicle.place(...START());

  // ---------- Lalu lintas & polisi ----------
  const graph = new RoadGraph();
  const traffic = new Traffic(scene, graph, grid, col);
  const police = new Police(scene, graph, grid, col, {
    wanted: (s) => { hud.toast(`BURONAN ${'★'.repeat(s)}`, 2); sound.beep(520, 0.3); },
    busted: () => {
      const fine = Math.min(state.score, 1000);
      state.score -= fine; vehicle.vel.set(0, 0, 0); vehicle.speed = 0;
      hud.banner('TERTANGKAP!', `Denda ${fine.toLocaleString('id-ID')} poin`);
    },
    escaped: (s) => { state.score += s * 500; hud.banner('LOLOS!', `Bonus +${(s * 500).toLocaleString('id-ID')} poin`); },
    smash: (d, vel) => breakObject(d, vel, false, true),
    bump: (rel) => { sound.hit(rel / 18); state.shake = Math.max(state.shake, Math.min(0.8, rel / 25)); },
  });

  // Tabrakan mobil: dua lingkaran per mobil lalu lintas, tiga untuk pemain.
  function collideTraffic() {
    const pos = vehicle.pos, fx = Math.sin(vehicle.heading), fz = Math.cos(vehicle.heading);
    for (const c of traffic.cars) {
      const q = c.f.pos;
      if (Math.abs(q.x - pos.x) > 7 || Math.abs(q.z - pos.z) > 7 || Math.abs(q.y - pos.y) > 2.2) continue;
      const hx = Math.sin(c.f.heading), hz = Math.cos(c.f.heading);
      let best = 0, nx = 0, nz = 0;
      for (const a of [1.55, 0, -1.55]) for (const b of [c.half * 0.55, -c.half * 0.55]) {
        const dx = pos.x + fx * a - q.x - hx * b, dz = pos.z + fz * a - q.z - hz * b, d = Math.hypot(dx, dz);
        if (2.05 - d > best) { best = 2.05 - d; nx = dx / (d || 1); nz = dz / (d || 1); }
      }
      if (!best) continue;
      const cvx = c.crash ? c.crash.vx : hx * c.v, cvz = c.crash ? c.crash.vz : hz * c.v;
      const rel = (cvx - vehicle.vel.x) * nx + (cvz - vehicle.vel.z) * nz;
      pos.x += nx * best * 0.6; pos.z += nz * best * 0.6; q.x -= nx * best * 0.4; q.z -= nz * best * 0.4;
      if (rel <= 0) continue;
      const mass = c.type === 'truk' ? 2.2 : 1;
      if (rel > 4) {
        traffic.knock(c, -nx * rel * 1.1 / mass, -nz * rel * 1.1 / mass, rel);
        vehicle.vel.x += nx * rel * 0.4 * mass; vehicle.vel.z += nz * rel * 0.4 * mass;
        sound.hit(rel / 20); state.shake = Math.max(state.shake, Math.min(1, rel / 30));
        const at = v3((pos.x + q.x) / 2, pos.y + 0.7, (pos.z + q.z) / 2);
        for (let i = 0; i < Math.min(50, rel * 3); i++) sparks.emit(at, v3(rand(12), Math.random() * 6, rand(12)), C('#ffb347').multiplyScalar(3), 0.3 + Math.random() * 0.4, 0.18, 0);
        if (!race.active) police.crime(25);
      } else {
        vehicle.vel.x += nx * rel * 0.5; vehicle.vel.z += nz * rel * 0.5;
      }
    }
    // rival dan polisi pengejar ikut menyingkirkan lalu lintas
    const others = [];
    if (race.active) for (const r of race.rivals) others.push({ p: r.car.group.position, vx: 0, vz: 0, v: r.v });
    for (const u of police.chasers()) others.push({ p: u.veh.pos, v: Math.abs(u.veh.speed) });
    for (const o of others) for (const c of traffic.cars) {
      const dx = c.f.pos.x - o.p.x, dz = c.f.pos.z - o.p.z, d = Math.hypot(dx, dz);
      if (d < 3 && d > 0 && Math.abs(c.f.pos.y - o.p.y) < 2) {
        c.f.pos.x += dx / d * (3 - d); c.f.pos.z += dz / d * (3 - d);
        if (o.v > 6 && !c.crash) traffic.knock(c, dx / d * o.v * 0.5, dz / d * o.v * 0.5, o.v);
      }
    }
  }

  function refreshTraffic() {
    const n = Math.round(state.density * QUALITY[state.quality].traffic * (race.active ? 0.5 : 1));
    traffic.setDensity(Math.min(70, n));
  }

  // ---------- Waktu & kualitas ----------
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = makeSky(); envScene.add(envSky.mesh);
  envScene.add(new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2).translate(0, -2, 0), new THREE.MeshBasicMaterial({ color: '#3d4232' })));
  let envRT = null;
  const sunDir = new THREE.Vector3();

  const sky_ = {}; // keadaan langit saat ini
  let envHour = -99, envSeason = -1;
  function applySky(force = false) {
    const sn = SEASONS[state.season];
    const t = sampleSky(state.hour, sky_);
    const density = t.density * (0.6 + 0.4 * sn.haze), cover = clamp(t.cover + sn.cover, 0.2, 0.75);
    sunDir.copy(t.sun);
    for (const s of [sky, envSky]) {
      s.uniforms.uSun.value.copy(sunDir); s.uniforms.uNight.value = t.night; s.uniforms.uCover.value = cover;
      s.uniforms.uFog.value.copy(t.fog);
    }
    envSky.uniforms.uSteps.value = 8;
    sun.color.copy(t.color); sun.intensity = t.int;
    hemi.color.copy(t.sky); hemi.groundColor.copy(t.ground); hemi.intensity = t.hemi;
    scene.fog.color.copy(t.fog); scene.fog.density = density;
    water.uniforms.uSun.value.copy(sunDir); water.uniforms.uSunColor.value.copy(t.color); water.uniforms.uFog.value.copy(t.fog);
    water.uniforms.uDensity.value = density; water.uniforms.uNight.value = t.night;
    uniforms.uSunTrans.value.copy(t.color).multiplyScalar((t.int / 3.3) * (1 - t.night * 0.6) * (1 - uniforms.uSnow.value * 0.65));
    if (force || Math.abs(state.hour - envHour) > 0.4 || envSeason !== state.season) {
      envHour = state.hour; envSeason = state.season;
      envRT?.dispose();
      envRT = pmrem.fromScene(envScene, 0.02);
      scene.environment = envRT.texture;
    }
    scene.environmentIntensity = lerp(0.75, 0.55, t.night);
    for (const [m, max] of built.night.windows) m.emissiveIntensity = max * t.night;
    for (const [m, max, base] of built.night.glow) m.emissiveIntensity = lerp(base, max, t.night);
    built.night.neon.tube.color.setScalar(lerp(0.6, 3.4, t.night));
    props.setNight(t.night);
    headlight.intensity = t.night >= 0.95 ? 700 : t.night > 0.3 ? 120 + (t.night - 0.3) * 600 : 0;
    car.head.emissiveIntensity = 0.6 + t.night * 3.4;
    dust.mat.uniforms.uLight.value = 1 - t.night * 0.75;
    state.time = presetName(state.hour);
    $('selTime').value = state.time;
  }
  function setTime(v) {
    state.hour = typeof v === 'number' ? v : PRESET_HOURS[v];
    applySky(true);
  }
  function setSeason(i, instant = false) {
    state.season = ((i % 4) + 4) % 4;
    const sn = SEASONS[state.season];
    props.setSeason(sn);
    if (instant) { uniforms.uSnow.value = sn.snow; uniforms.uAutumn.value = sn.autumn; uniforms.uSpring.value = sn.spring; uniforms.uDry.value = sn.dry; }
    $('selSeason').value = state.season;
    applySky(true);
  }
  // jam berjalan; pergantian hari menggeser musim
  let skyT = 0;
  function updateClock(dt) {
    if (state.mode === 'drive' || state.mode === 'finish') {
      state.hour += dt * state.speed / 60;
      if (state.hour >= 24) { state.hour -= 24; state.day++; setSeason(state.season + 1); hud.toast(`Hari ${state.day} · ${SEASONS[state.season].label}`, 2.5); }
    }
    const sn = SEASONS[state.season], k = 1 - Math.exp(-dt * 1.4);
    for (const [u, key] of [[uniforms.uSnow, 'snow'], [uniforms.uAutumn, 'autumn'], [uniforms.uSpring, 'spring'], [uniforms.uDry, 'dry']]) u.value = lerp(u.value, sn[key], k);
    if ((skyT -= dt) <= 0) { skyT = 0.15; applySky(); }
    // satu papan neon berkedip
    if (sky_.night > 0.5) built.night.neon.signs[4].emissiveIntensity = Math.sin(simTime * 23) + Math.sin(simTime * 7.3) > 1.1 ? 0.6 : 5;
  }
  const clockText = () => `${String(Math.floor(state.hour)).padStart(2, '0')}:${String(Math.floor((state.hour % 1) * 60)).padStart(2, '0')} · ${SEASONS[state.season].label} · Hari ${state.day}`;

  function resize() {
    const q = QUALITY[state.quality];
    const ratio = Math.min(devicePixelRatio || 1, q.ratio);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    pipe.setSize(innerWidth, innerHeight, ratio);
    renderer.setSize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), false);
    const scale = pipe.h * 0.9;
    scene.traverse((o) => { if (o.name === 'particles') o.material.uniforms.uScale.value = scale; });
  }

  function setQuality(name) {
    const q = QUALITY[name]; state.quality = name;
    Object.assign(pipe.opts, { refl: q.refl, ao: q.ao, blur: q.blur, vfog: q.vfog });
    grass.setCount(q.blades);
    if (sun.shadow.mapSize.x !== q.shadow) { sun.shadow.mapSize.set(q.shadow, q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    sky.uniforms.uSteps.value = q.steps;
    $('selQuality').value = name;
    refreshTraffic();
    resize();
  }

  function setMode(m) {
    state.mode = m;
    hud.show(m === 'drive' ? 'hud' : m);
    if (m !== 'drive') sound.update(0, 0, 0, false);
    if (m === 'pause' || m === 'title') sound.ctx?.suspend(); else sound.ctx?.resume();
  }

  const hud = new HUD(grid, {
    free: () => { sound.start(); race.stop(); state.routeIndex = -1; vehicle.place(...START()); resetWorld(); setMode('drive'); hud.toast('Jelajah bebas. Tabrak pagar, pohon kecil, dan rumah kayu!', 3.5); },
    chase: () => {
      sound.start(); race.stop(); state.routeIndex = -1; vehicle.place(...START()); resetWorld(); state.police = true; $('selPolice').value = 'on';
      police.enabled = true; police.cool = 0; setMode('drive'); police.crime(110);
    },
    race: (i) => { sound.start(); state.routeIndex = i; race.start(i, vehicle); resetWorld(); state.lastCount = 4; setMode('drive'); },
    again: () => { race.start(state.routeIndex, vehicle); resetWorld(); state.lastCount = 4; setMode('drive'); },
    resume: () => setMode('drive'),
    pause: () => setMode('pause'),
    menu: () => { race.stop(); resetWorld(); setMode('title'); },
    selCar: (v) => {
      const old = car.group;
      car = makeCar(v); scene.add(car.group);
      car.group.position.copy(old.position); car.group.rotation.copy(old.rotation);
      car.group.add(headlight, headlight.target, ...flames);
      scene.remove(old);
      applySky(); // lampu mobil mengikuti waktu
    },
    selTraffic: (v) => { state.density = +v; refreshTraffic(); },
    selPolice: (v) => { state.police = v === 'on'; if (!state.police) police.reset(); },
    stats: () => toggleStats(),
    selTime: setTime,
    selSeason: (v) => setSeason(+v),
    selSpeed: (v) => { state.speed = +v; },
    selQuality: setQuality,
    teleport: (i) => {
      const [id, px, py, name] = TELEPORTS[i];
      race.stop(); state.routeIndex = -1;
      vehicle.place(...spot(id, px, py));
      resetWorld();
      camInit = true; setMode('drive'); hud.toast(name, 2);
    },
  });
  function resetWorld() { traffic.clear(); police.reset(); refreshTraffic(); }
  function toggleStats() { state.stats = !state.stats; $('stats').hidden = !state.stats; }

  const readInput = setupInput((code) => {
    if (code === 'F3') toggleStats();
    if (code === 'KeyL') { culling.enabled = !culling.enabled; hud.toast(culling.enabled ? 'LOD & culling aktif' : 'LOD & culling mati (perbandingan)'); }
    if (state.mode === 'title') return;
    if (code === 'Escape' || code === 'KeyP') setMode(state.mode === 'pause' ? 'drive' : 'pause');
    if (code === 'KeyC') { state.cam = (state.cam + 1) % 4; camInit = true; hud.toast(['Kamera kejar', 'Kamera dekat', 'Kamera kap', 'Kamera drone (seret untuk memutar)'][state.cam]); }
    if (code === 'KeyT') { const k = Object.keys(PRESET_HOURS); setTime(k[(k.indexOf(state.time) + 1) % k.length]); hud.toast(clockText()); }
    if (code === 'KeyY') { setSeason(state.season + 1); hud.toast(SEASONS[state.season].label); }
    if (code === 'KeyM') hud.toggleMap();
    if (code === 'KeyN') hud.toast(sound.toggle() ? 'Suara mati' : 'Suara nyala');
    if (code === 'KeyR') { vehicle.place(vehicle.safe.x, vehicle.safe.z, vehicle.safeHeading); camInit = true; }
    if (code.startsWith('Digit')) { const i = +code.slice(5) - 1; if (TELEPORTS[i]) hud.actions.teleport(i); }
  });

  // ---------- Kamera ----------
  let camInit = true, orbit = { yaw: 0.6, pitch: 0.3, dist: 9, drag: false };
  const camPos = new THREE.Vector3(), look = new THREE.Vector3();
  let camHeading = 0;
  canvas.addEventListener('pointerdown', (e) => { orbit.drag = [e.clientX, e.clientY]; });
  addEventListener('pointerup', () => (orbit.drag = false));
  addEventListener('pointermove', (e) => {
    if (!orbit.drag) return;
    orbit.yaw -= (e.clientX - orbit.drag[0]) * 0.006;
    orbit.pitch = clamp(orbit.pitch + (e.clientY - orbit.drag[1]) * 0.004, 0.02, 1.4);
    orbit.drag = [e.clientX, e.clientY];
  });
  canvas.addEventListener('wheel', (e) => (orbit.dist = clamp(orbit.dist + e.deltaY * 0.02, 4, 120)), { passive: true });

  function updateCamera(dt, t) {
    const p = vehicle.pos, speed = Math.abs(vehicle.speed);
    let dh = vehicle.heading - camHeading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    camHeading += camInit ? dh : dh * (1 - Math.exp(-dt * 5));
    const fx = Math.sin(camHeading), fz = Math.cos(camHeading);
    if (state.mode === 'title') {
      const a = t * 0.12 + 0.6;
      camera.position.set(p.x + Math.sin(a) * 7.5, p.y + 1.7, p.z + Math.cos(a) * 7.5);
      camera.lookAt(p.x, p.y + 0.55, p.z);
      camera.fov = 45;
    } else if (state.cam === 2) {
      const hx = Math.sin(vehicle.heading), hz = Math.cos(vehicle.heading);
      camera.position.set(p.x + hx * 0.75, p.y + 1.22, p.z + hz * 0.75);
      camera.lookAt(p.x + hx * 14, p.y + 1.0 + Math.sin(vehicle.pitch) * 13, p.z + hz * 14);
      camera.fov = 72 + speed * 0.18;
    } else if (state.cam === 3) {
      const a = camHeading + Math.PI + orbit.yaw;
      camPos.set(p.x + Math.sin(a) * Math.cos(orbit.pitch) * orbit.dist, p.y + 0.6 + Math.sin(orbit.pitch) * orbit.dist, p.z + Math.cos(a) * Math.cos(orbit.pitch) * orbit.dist);
      camPos.y = Math.max(camPos.y, gridH(grid, camPos.x, camPos.z) + 0.5, 0.5);
      camera.position.copy(camPos); camera.lookAt(p.x, p.y + 0.6, p.z);
      camera.fov = 52;
    } else {
      const near = state.cam === 1;
      const dist = (near ? 5.2 : 7.4) + speed * 0.022, height = near ? 1.75 : 2.7;
      tmp.set(p.x - fx * dist, p.y + height, p.z - fz * dist);
      tmp.y = Math.max(tmp.y, gridH(grid, tmp.x, tmp.z) + 0.9, 0.9);
      // angkat kamera bila bukit menghalangi pandangan ke mobil
      for (let k = 0.25; k < 0.9; k += 0.2) {
        const h = gridH(grid, p.x + (tmp.x - p.x) * k, p.z + (tmp.z - p.z) * k) + 0.4;
        tmp.y = Math.max(tmp.y, p.y + 0.9 + (h - p.y - 0.9) / k);
      }
      if (camInit) camPos.copy(tmp); else camPos.lerp(tmp, 1 - Math.exp(-dt * 14));
      camera.position.copy(camPos);
      look.set(p.x + fx * 3, p.y + 0.95, p.z + fz * 3);
      camera.lookAt(look);
      camera.fov = 60 + clamp(speed / 80, 0, 1) * 20 + (vehicle.boosting ? 7 : 0);
    }
    camInit = false;
    if (state.shake > 0.01) {
      camera.position.x += rand(state.shake * 0.35); camera.position.y += rand(state.shake * 0.3); camera.position.z += rand(state.shake * 0.35);
      state.shake *= Math.exp(-dt * 6);
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // ---------- Efek mobil ----------
  const surfColor = { grass: C('#8d8a5e'), sand: C('#d9c394'), dirt: C('#a9825c') };
  let emitAcc = 0;
  function carEffects(dt, inp) {
    const g = car.group;
    g.position.copy(vehicle.pos);
    g.rotation.set(-vehicle.pitch, vehicle.heading, vehicle.roll, 'YXZ');
    car.body.rotation.z = lerp(car.body.rotation.z, clamp(vehicle.steer * vehicle.speed * 0.0014, -0.045, 0.045), 0.15);
    car.body.rotation.x = lerp(car.body.rotation.x, inp.brake ? 0.018 : inp.throttle ? -0.012 : 0, 0.1);
    for (const w of car.wheels) {
      w.spin.rotation.x += vehicle.speed * dt / car.radius;
      if (w.front) w.steer.rotation.y = -vehicle.steer * 0.42;
    }
    car.tail.emissiveIntensity = inp.brake || inp.hand ? 5 : 1.1;
    flames.forEach((f) => { f.visible = !!vehicle.boosting; f.scale.y = 0.7 + Math.random() * 0.7; });

    const fx = Math.sin(vehicle.heading), fz = Math.cos(vehicle.heading);
    const speed = Math.abs(vehicle.speed), s = vehicle.surface.type, loose = surfColor[s];
    const drifting = Math.abs(vehicle.slip) > 4.5 || (inp.hand && speed > 8);
    emitAcc += dt * 60;
    while (emitAcc >= 1) {
      emitAcc -= 1;
      if (vehicle.air < 0.1 && ((loose && speed > 6) || drifting)) for (const side of [-0.95, 0.95]) {
        const p = v3(vehicle.pos.x - fx * 1.6 - fz * side, vehicle.pos.y + 0.2, vehicle.pos.z - fz * 1.6 + fx * side);
        dust.emit(p, v3(vehicle.vel.x * 0.2 + rand(2), 0.5 + Math.random(), vehicle.vel.z * 0.2 + rand(2)), loose ?? C('#d7d7da'), 0.6 + Math.random() * 0.9, loose ? 0.9 : 0.75, 3);
      }
      if (vehicle.boosting) for (const side of [-0.45, 0.45])
        sparks.emit(v3(vehicle.pos.x - fx * 2.5 - fz * side, vehicle.pos.y + 0.34, vehicle.pos.z - fz * 2.5 + fx * side), v3(vehicle.vel.x * 0.5 + rand(2), rand(1), vehicle.vel.z * 0.5 + rand(2)), C('#3f8cff').multiplyScalar(2), 0.22, 0.3, 0);
    }
  }

  // ---------- Gerbang tol otomatis ----------
  function updateArms(dt) {
    for (const a of built.arms) {
      if (!a.d.alive) continue;
      const near = (q) => Math.hypot(q.x - a.d.x, q.z - a.d.z) < 16;
      // terbuka untuk lalu lintas, polisi, dan pemain yang pelan; bila ngebut, palang tertabrak
      const open = (near(vehicle.pos) && Math.abs(vehicle.speed) < 17) || traffic.cars.some((c) => near(c.f.pos)) || police.positions().some((u) => near(u.p)) ? 1 : 0;
      a.d.open = lerp(a.d.open, open, 1 - Math.exp(-dt * 3.5));
      a.arm.rotation.z = a.d.open * 1.45;
      a.d.top = a.d.open > 0.6 ? -10 : 1.4;
    }
  }

  // ---------- LOD & culling ----------
  const culling = new CullingManager();
  for (const m of terrain) {
    const sp = m.geometry.boundingSphere;
    culling.addLOD(sp.center, sp.radius * 0.6, [120, 500], (level) => { m.geometry = m.userData.level(level); });
  }
  // pohon: dekat = detail, sedang = sederhana, jauh = tertutup kabut
  for (const l of veg.lods) culling.addLOD(l.c, l.r * 0.75, [105, 850], (level) => { l.hi.visible = level === 0; l.lo.visible = level === 1; });
  for (const l of built.lodGroups) culling.addLOD(l.center, l.radius, [190, 850], (level) => { l.hi.visible = level === 0; l.lo.visible = level === 1; });
  for (const m of veg.detail) culling.addFar(m, 240);
  for (const m of veg.bushMeshes) culling.addFar(m, 430);
  for (const m of veg.rockMeshes) culling.addFar(m, 700);
  for (const m of built.detailMeshes) culling.addFar(m, 500);
  for (const m of built.batchMeshes) culling.addFar(m, 1200);
  for (const m of roads.railMeshes) culling.addFar(m, 500);
  for (const l of props.lampGroups) culling.addFar(l.group, 700, l.sphere);

  function updateStats() {
    const i = renderer.info.render, c = culling.stats, t = traffic.stats;
    $('stats').textContent = `FPS ${Math.round(fps)}
draw call ${i.calls}
segitiga ${(i.triangles / 1e6).toFixed(2)} jt
petak dalam pandangan ${c.inView}/${c.chunks}
LOD detail/dekat/sedang/jauh ${c.levels.join('/')}
lalu lintas digambar ${t.drawn}/${t.total} (dekat ${t.near}, jauh ${t.far})
polisi ${police.units.filter((u) => u.mode !== 'off').length}
LOD & culling: ${culling.enabled ? 'aktif' : 'mati'} (L)`;
  }

  // ---------- Loop ----------
  const hidden = [...veg.detail, debris.mesh, dust.points, sparks.points, grass.mesh];
  let last = performance.now(), frame = 0, simTime = 0, fps = 60, lodT = 0, statT = 0;

  function step(dt) {
    simTime += dt; uniforms.uTime.value = simTime;
    let inp = state.mode === 'drive' ? readInput() : { throttle: 0, brake: 0, steer: 0, hand: 0, boost: 0 };
    if (race.active && race.time < 0) inp = { throttle: 0, brake: 0, steer: 0, hand: 1, boost: 0 };
    if (state.mode === 'finish') inp = { throttle: 0, brake: 1, steer: 0, hand: 0, boost: 0 };
    if (state.mode !== 'pause') {
      if (state.mode !== 'title') {
        vehicle.update(dt, inp);
        const ev = race.update(dt, vehicle);
        if (race.active && state.mode === 'drive') {
          const n = Math.ceil(-race.time);
          if (race.time < 0 && n <= 3 && n !== state.lastCount) { state.lastCount = n; hud.toast(String(n), 0.9); sound.beep(440); }
          if (race.time >= 0 && state.lastCount !== 0) { state.lastCount = 0; hud.toast('MULAI!', 1); sound.beep(880, 0.4); }
        }
        if (ev === 'checkpoint') { sound.beep(660); hud.toast(`Checkpoint ${race.cp}/${race.cps.length}`, 1); vehicle.boost = Math.min(1, vehicle.boost + 0.15); }
        if (ev === 'finish') {
          const r = race.result;
          $('finrank').textContent = r.rank === 1 ? 'JUARA 1!' : `Posisi ${r.rank} dari 4`;
          $('fintime').textContent = `Waktu ${fmt(r.time)}  ·  Terbaik ${fmt(r.best)}${r.isBest ? ' (rekor baru)' : ''}`;
          $('finname').textContent = race.name;
          setMode('finish');
        }
      }
      for (let i = pending.length - 1; i >= 0; i--) if ((pending[i].t -= dt) <= 0) pending.splice(i, 1)[0].fn();
      updateArms(dt);
      carEffects(dt, inp);
      debris.update(dt);
      props.update(simTime, dt, vehicle.pos);
    }
    if (state.mode !== 'pause') updateClock(dt);
    updateCamera(dt, simTime);
    grass.update(camera, vehicle.pos);
    water.follow(camera.position);
    if (state.mode !== 'pause') {
      // lalu lintas selalu berjalan; polisi hanya saat mengemudi di luar balapan
      const obstacles = [vehicle.pos];
      if (race.active) for (const r of race.rivals) obstacles.push(r.car.group.position);
      for (const u of police.positions()) obstacles.push(u.p);
      traffic.update(dt, vehicle.pos, camera, obstacles);
      traffic.render(camera, QUALITY[state.quality].carLod);
      if (state.mode === 'drive') {
        police.enabled = state.police && !race.active;
        police.update(dt, simTime, vehicle, camera);
        collideTraffic();
      }
    }
    sound.siren(state.mode === 'drive' && police.stars ? clamp(1 - (police.nearest ?? 999) / 220, 0.1, 1) : 0);
    dust.flush(); sparks.flush();
    sound.update(vehicle.speed, inp.throttle, vehicle.slip, vehicle.boosting);

    // matahari mengikuti pemain, dibulatkan per texel agar bayangan stabil
    const texel = 220 / sun.shadow.mapSize.x;
    const sx = Math.round(vehicle.pos.x / texel) * texel, sz = Math.round(vehicle.pos.z / texel) * texel;
    sun.target.position.set(sx, vehicle.pos.y, sz);
    sun.position.set(sx + sunDir.x * 320, vehicle.pos.y + Math.max(sunDir.y, 0.18) * 320, sz + sunDir.z * 320);

    lodT -= dt;
    if (lodT <= 0) { lodT = 0.2; const q = QUALITY[state.quality]; culling.update(camera, q.lod, q.grass / 240); }
    statT -= dt;
    if (state.stats && statT <= 0) { statT = 0.4; updateStats(); }
    hud.update(dt, {
      speed: vehicle.speed, gear: sound.gear ?? 1, boost: vehicle.boost, zone: zoneName(vehicle.pos.x, vehicle.pos.z), surface: vehicle.surface.label,
      clock: clockText(), score: state.score, broken: state.broken, race: race.active ? race : null, police, traffic: traffic.cars, time: simTime, x: vehicle.pos.x, z: vehicle.pos.z, heading: vehicle.heading,
    });
  }

  const headPos = new THREE.Vector3(), headDir = new THREE.Vector3(), sunCol = new THREE.Color(), amb = new THREE.Color();
  function draw() {
    const sn = SEASONS[state.season];
    const under = camera.position.y < 0 ? 0.6 : 0;
    const fx = Math.sin(vehicle.heading), fz = Math.cos(vehicle.heading);
    headPos.set(vehicle.pos.x + fx * 2.3, vehicle.pos.y + 0.9, vehicle.pos.z + fz * 2.3);
    headDir.set(fx, -0.05, fz).normalize();
    sunCol.copy(sky_.color).multiplyScalar(sky_.int * 0.42);
    amb.copy(sky_.fog).multiplyScalar(0.5);
    renderer.info.reset();
    pipe.render({
      time: simTime, sunDir, sunColor: sun.color, rays: sky_.rays,
      exposure: sky_.exposure, blur: clamp((Math.abs(vehicle.speed) - 12) / 45, 0, 1) * 0.55, boost: vehicle.boosting ? 1 : 0, hidden, under,
      fog: { light: sun, density: sky_.vfog * sn.haze, sunCol, amb, lamps: props.lamps, headPos, headDir, head: headlight.intensity / 700 },
    });
    uniforms.uSunDirV.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);
  }

  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (window.__manual) return;
    step(dt); draw();
    // turunkan kualitas otomatis bila lambat (sekali saja)
    fps = lerp(fps, 1 / Math.max(dt, 0.001), 0.02);
    if (++frame === 400 && fps < 28 && state.quality === 'sedang') { setQuality('rendah'); hud.toast('Kualitas diturunkan agar lancar', 2.5); }
    $('fps').textContent = Math.round(fps) + ' fps';
  }

  setSeason(2, true); // musim gugur paling cocok dengan suasana gotik
  setQuality('sedang');
  addEventListener('resize', resize);
  hud.show('title');
  $('loading').hidden = true;
  last = performance.now();
  requestAnimationFrame(loop);

  // kait untuk pengujian otomatis
  window.__game = {
    state, vehicle, race, hud, setTime, setSeason, setQuality, scene, renderer, camera, col, veg, built, draw, pipe, traffic, police, culling, graph,
    tick(n = 1, dt = 1 / 30, render = true) { for (let i = 0; i < n; i++) { step(dt); if (render && i === n - 1) draw(); } },
  };
}

main().catch((e) => {
  console.error(e);
  $('loadtext').textContent = 'Gagal memuat: ' + e.message + '. Butuh browser dengan WebGL2 (Chrome, Edge, atau Firefox terbaru).';
});
