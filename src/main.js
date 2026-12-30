// Teluk Nusa Racing - titik masuk game.
import * as THREE from 'three';
import { uniforms, gridH } from './terrain.js';
import { zoneName, ROADS } from './layout.js';
import { buildWorld } from './world.js';
import { TIMES, makeSky, makeLights, makeWater } from './environment.js';
import { Pipeline } from './post.js';
import { GPUParticles } from './particles.js';
import { buildCar } from './car.js';
import { Vehicle } from './physics.js';
import { Race, ROUTES } from './race.js';
import { Sound } from './audio.js';
import { HUD, setupInput, fmt } from './hud.js';
import { clamp, lerp, C } from './util.js';

const $ = (id) => document.getElementById(id);
const QUALITY = {
  rendah: { ratio: 0.7, shadow: 1024, refl: false, ao: false, blur: false, steps: 9, grass: 130, lod: 0.7 },
  sedang: { ratio: 1, shadow: 2048, refl: true, ao: true, blur: true, steps: 18, grass: 240, lod: 1 },
  tinggi: { ratio: 1.5, shadow: 4096, refl: true, ao: true, blur: true, steps: 30, grass: 380, lod: 1.7 },
};
const TELEPORTS = [
  [430, 70, Math.PI / 2, 'Kota Teluk Nusa'], [-690, -103, 1.35, 'Desa Sukamaju'], [-700, 221, Math.PI / 2, 'Persawahan'],
  [-640, 530, Math.PI / 2, 'Kampung Nelayan'], [190, -268, Math.PI, 'Kaki Pegunungan'], [250, 522, Math.PI / 2, 'Pantai Selatan'],
  [-420, -284, Math.PI / 2, 'Gerbang Tol'], [828, 172.5, Math.PI / 2, 'Pom Bensin'],
];

async function main() {
  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#a9c4de', 0.0005);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.4, 4000);

  const world = await buildWorld(scene, (p, label) => { $('bar').style.width = `${p * 100}%`; $('loadtext').textContent = label; });
  const { grid, col, built, veg, props, debris } = world;

  $('loadtext').textContent = 'Menyiapkan langit, air, dan mobil';
  const sky = makeSky(); scene.add(sky.mesh);
  const { sun, hemi } = makeLights(scene);
  const water = makeWater(grid, veg.water);
  const pipe = new Pipeline(renderer, scene, camera, water);

  const car = buildCar('#c4101a', '5'); scene.add(car.group);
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

  const state = { mode: 'title', time: 'siang', quality: 'sedang', score: 0, broken: 0, cam: 0, shake: 0, routeIndex: -1 };
  const pending = [];
  const tmp = new THREE.Vector3(), v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const rand = (a) => (Math.random() - 0.5) * a;

  function breakObject(d, vel, chain = false) {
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
    state.score += d.score ?? 50; state.broken++;
    hud.toast(`${d.type} hancur  +${d.score ?? 50}`);
    vehicle.vel.multiplyScalar(d.r > 2 ? 0.86 : 0.96);
    const extra = d.onBreak?.();
    if (extra && !chain) pending.push({ t: 0.35, fn: () => breakObject(extra, vel, true) });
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
  vehicle.place(380, -120, 0);

  // ---------- Waktu & kualitas ----------
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = makeSky(); envScene.add(envSky.mesh);
  envScene.add(new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2).translate(0, -2, 0), new THREE.MeshBasicMaterial({ color: '#3d4232' })));
  let envRT = null;
  const sunDir = new THREE.Vector3();

  function setTime(name) {
    const t = TIMES[name]; state.time = name;
    sunDir.set(...t.sun).normalize();
    for (const s of [sky, envSky]) {
      s.uniforms.uSun.value.copy(sunDir); s.uniforms.uNight.value = t.night; s.uniforms.uCover.value = t.cover;
      s.uniforms.uFog.value.set(t.fog);
    }
    envSky.uniforms.uSteps.value = 8;
    sun.color.set(t.color); sun.intensity = t.int;
    hemi.color.set(t.sky); hemi.groundColor.set(t.ground); hemi.intensity = t.hemi;
    scene.fog.color.set(t.fog); scene.fog.density = t.density;
    water.uniforms.uSun.value.copy(sunDir); water.uniforms.uSunColor.value.set(t.color); water.uniforms.uFog.value.set(t.fog);
    water.uniforms.uDensity.value = t.density; water.uniforms.uNight.value = t.night;
    envRT?.dispose();
    envRT = pmrem.fromScene(envScene, 0.02);
    scene.environment = envRT.texture;
    scene.environmentIntensity = name === 'malam' ? 0.55 : 0.75;
    for (const [m, max] of built.night.windows) m.emissiveIntensity = max * t.night;
    for (const [m, max, base] of built.night.glow) m.emissiveIntensity = lerp(base, max, t.night);
    props.setNight(t.night);
    headlight.intensity = t.night >= 1 ? 700 : t.night > 0.3 ? 120 : 0;
    car.head.emissiveIntensity = 0.6 + t.night * 3.4;
    dust.mat.uniforms.uLight.value = 1 - t.night * 0.75;
    $('selTime').value = name;
  }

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
    Object.assign(pipe.opts, { refl: q.refl, ao: q.ao, blur: q.blur });
    if (sun.shadow.mapSize.x !== q.shadow) { sun.shadow.mapSize.set(q.shadow, q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    sky.uniforms.uSteps.value = q.steps;
    $('selQuality').value = name;
    resize();
  }

  function setMode(m) {
    state.mode = m;
    hud.show(m === 'drive' ? 'hud' : m);
    if (m !== 'drive') sound.update(0, 0, 0, false);
    if (m === 'pause' || m === 'title') sound.ctx?.suspend(); else sound.ctx?.resume();
  }

  const hud = new HUD(grid, {
    free: () => { sound.start(); race.stop(); state.routeIndex = -1; vehicle.place(380, -150, 0); setMode('drive'); hud.toast('Jelajah bebas. Tabrak pagar, pohon kecil, dan rumah kayu!', 3.5); },
    race: (i) => { sound.start(); state.routeIndex = i; race.start(i, vehicle); state.lastCount = 4; setMode('drive'); },
    again: () => { race.start(state.routeIndex, vehicle); state.lastCount = 4; setMode('drive'); },
    resume: () => setMode('drive'),
    pause: () => setMode('pause'),
    menu: () => { race.stop(); setMode('title'); },
    selTime: setTime,
    selQuality: setQuality,
    teleport: (i) => {
      const [x, z, h, name] = TELEPORTS[i];
      race.stop(); state.routeIndex = -1;
      if (i === 3 || i === 5) { // titik pada jalan pantai terdekat
        const pts = ROADS.find((r) => r.id === 'pantai').pts;
        let k = 1;
        pts.forEach((p, j) => { if (j > 0 && j < pts.length - 1 && Math.abs(p.x - x) < Math.abs(pts[k].x - x)) k = j; });
        const p = pts[k], n = pts[k + 1];
        vehicle.place(p.x, p.z, Math.atan2(n.x - p.x, n.z - p.z));
      } else vehicle.place(x, z, h);
      camInit = true; setMode('drive'); hud.toast(name, 2);
    },
  });
  const readInput = setupInput((code) => {
    if (state.mode === 'title') return;
    if (code === 'Escape' || code === 'KeyP') setMode(state.mode === 'pause' ? 'drive' : 'pause');
    if (code === 'KeyC') { state.cam = (state.cam + 1) % 4; camInit = true; hud.toast(['Kamera kejar', 'Kamera dekat', 'Kamera kap', 'Kamera drone (seret untuk memutar)'][state.cam]); }
    if (code === 'KeyT') { const k = Object.keys(TIMES); setTime(k[(k.indexOf(state.time) + 1) % k.length]); hud.toast(TIMES[state.time].label); }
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
      const dist = Math.hypot(vehicle.pos.x - a.d.x, vehicle.pos.z - a.d.z);
      // terbuka bila mendekat pelan; bila ngebut, palang tertabrak
      const open = dist < 16 && Math.abs(vehicle.speed) < 17 ? 1 : 0;
      a.d.open = lerp(a.d.open, open, 1 - Math.exp(-dt * 3.5));
      a.arm.rotation.z = a.d.open * 1.45;
      a.d.top = a.d.open > 0.6 ? -10 : 1.4;
    }
  }

  function updateLOD() {
    const q = QUALITY[state.quality], p = camera.position;
    for (const l of veg.lods) {
      const near = Math.hypot(l.c.x - p.x, l.c.z - p.z) - l.r < l.d * q.lod * 0.5;
      l.hi.visible = near; l.lo.visible = !near;
    }
    for (const m of veg.detail) {
      const s = m.boundingSphere;
      m.visible = Math.hypot(s.center.x - p.x, s.center.z - p.z) - s.radius * 0.7 < q.grass;
    }
  }

  // ---------- Loop ----------
  const hidden = [...veg.detail, debris.mesh, dust.points, sparks.points];
  let last = performance.now(), frame = 0, simTime = 0, fps = 60, lodT = 0;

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
    updateCamera(dt, simTime);
    dust.flush(); sparks.flush();
    sound.update(vehicle.speed, inp.throttle, vehicle.slip, vehicle.boosting);

    // matahari mengikuti pemain, dibulatkan per texel agar bayangan stabil
    const texel = 220 / sun.shadow.mapSize.x;
    const sx = Math.round(vehicle.pos.x / texel) * texel, sz = Math.round(vehicle.pos.z / texel) * texel;
    sun.target.position.set(sx, vehicle.pos.y, sz);
    sun.position.set(sx + sunDir.x * 320, vehicle.pos.y + Math.max(sunDir.y, 0.18) * 320, sz + sunDir.z * 320);

    lodT -= dt;
    if (lodT <= 0) { lodT = 0.2; updateLOD(); }
    hud.update(dt, {
      speed: vehicle.speed, gear: sound.gear ?? 1, boost: vehicle.boost, zone: zoneName(vehicle.pos.x, vehicle.pos.z), surface: vehicle.surface.label,
      score: state.score, broken: state.broken, race: race.active ? race : null, x: vehicle.pos.x, z: vehicle.pos.z, heading: vehicle.heading,
    });
  }

  function draw() {
    const t = TIMES[state.time];
    const under = camera.position.y < 0 ? 0.6 : 0;
    pipe.render({
      time: simTime, sunDir, sunColor: sun.color, rays: state.time === 'senja' ? 1 : state.time === 'siang' ? 0.55 : 0.25,
      exposure: t.exposure, blur: clamp((Math.abs(vehicle.speed) - 12) / 45, 0, 1) * 0.55, boost: vehicle.boosting ? 1 : 0, hidden, under,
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
    $('fps').textContent = Math.round(fps);
  }

  setTime('siang');
  setQuality('sedang');
  addEventListener('resize', resize);
  hud.show('title');
  $('loading').hidden = true;
  last = performance.now();
  requestAnimationFrame(loop);

  // kait untuk pengujian otomatis
  window.__game = {
    state, vehicle, race, hud, setTime, setQuality, scene, renderer, camera, col, veg, built, draw, pipe,
    tick(n = 1, dt = 1 / 30, render = true) { for (let i = 0; i < n; i++) { step(dt); if (render && i === n - 1) draw(); } },
  };
}

main().catch((e) => {
  console.error(e);
  $('loadtext').textContent = 'Gagal memuat: ' + e.message + '. Butuh browser dengan WebGL2 (Chrome, Edge, atau Firefox terbaru).';
});
