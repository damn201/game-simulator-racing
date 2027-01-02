// Berjalan di browser headless: membangun dunia lalu mengekspor GLB, tekstur, dan gambar peta.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildWorld } from '../src/world.js';
import { buildCar } from '../src/car.js';
import { makeMapCanvas } from '../src/hud.js';
import { WORLD, GRID_STEP } from '../src/layout.js';

// Panggang tekstur splat medan menjadi satu gambar agar tampil benar di Blender dll.
function bakeTerrain(scene, T) {
  const W = 2048, H = 2304, ww = WORLD.maxX - WORLD.minX, wh = WORLD.maxZ - WORLD.minZ;
  const step = GRID_STEP * 2, nx = ww / step + 1, nz = wh / step + 1;
  const splat = new Float32Array(nx * nz * 4), tint = new Float32Array(nx * nz), meshes = [];
  scene.traverse((o) => { if (o.name === 'terrain') meshes.push(o); });
  for (const m of meshes) {
    const p = m.geometry.attributes.position, s = m.geometry.attributes.splat, c = m.geometry.attributes.color;
    for (let i = 0; i < p.count; i++) {
      const k = Math.round((p.getZ(i) - WORLD.minZ) / step) * nx + Math.round((p.getX(i) - WORLD.minX) / step);
      splat.set([s.getX(i), s.getY(i), s.getZ(i), s.getW(i)], k * 4); tint[k] = c.getX(i);
    }
  }
  const pix = (t) => ({ d: t.canvas.getContext('2d').getImageData(0, 0, t.canvas.width, t.canvas.height).data, w: t.canvas.width });
  const layers = [T.grass, T.dirt, T.sand, T.rock, T.concrete].map(pix);
  const sample = (l, u, v) => {
    const x = ((Math.floor(u * l.w) % l.w) + l.w) % l.w, y = ((Math.floor(v * l.w) % l.w) + l.w) % l.w, i = (y * l.w + x) * 4;
    return [l.d[i], l.d[i + 1], l.d[i + 2]];
  };
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), img = g.createImageData(W, H);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wx = (x + 0.5) / W * ww, wz = (y + 0.5) / H * wh;
    const fx = Math.min(wx / step, nx - 1.001), fz = Math.min(wz / step, nz - 1.001), i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j;
    const at = (arr, k, n, o) => (arr[k * n + o] * (1 - a) + arr[(k + 1) * n + o] * a) * (1 - b) + (arr[(k + nx) * n + o] * (1 - a) + arr[(k + nx + 1) * n + o] * a) * b;
    const k = j * nx + i;
    let col = sample(layers[0], wx / 29, wz / 29);
    const mix = (c2, t) => { col = col.map((v, n) => v + (c2[n] - v) * t); };
    mix(sample(layers[1], wx / 29, wz / 29), clamp01(at(splat, k, 4, 0)));
    mix(sample(layers[2], wx / 23, wz / 23), clamp01(at(splat, k, 4, 1)));
    mix(sample(layers[3], wx / 57, wz / 57), clamp01((at(splat, k, 4, 2) - 0.2) / 0.55));
    mix(sample(layers[4], wx / 9, wz / 9).map((v) => v * 0.75), clamp01(at(splat, k, 4, 3)));
    const tn = at(tint, k, 1, 0);
    img.data.set([col[0] * tn, col[1] * tn, col[2] * tn, 255], (y * W + x) * 4);
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.flipY = false;
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.95 }); mat.name = 'medan';
  for (const m of meshes) {
    const src = m.geometry, p = src.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) - WORLD.minX) / ww; uv[i * 2 + 1] = (p.getZ(i) - WORLD.minZ) / wh; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', p); geo.setAttribute('normal', src.attributes.normal);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(src.index);
    m.geometry = geo; m.material = mat;
  }
  return cv;
}

const toBase64 = (buf) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.readAsDataURL(new Blob([buf])); });
const gltf = (obj) => new GLTFExporter().parseAsync(obj, { binary: true, onlyVisible: true, maxTextureSize: 2048 });

window.__export = async (save) => {
  const scene = new THREE.Scene(); scene.name = 'Jakarta';
  const world = await buildWorld(scene);
  // medan petak 10 m, dan buang versi jauh (LOD) bangunan
  for (const m of world.terrain) m.geometry = m.userData.level(1);
  for (const l of world.built.lodGroups) { l.lo.removeFromParent(); l.hi.visible = true; }

  // tekstur mentah
  for (const [name, t] of Object.entries(world.T)) for (const [kind, key] of [['albedo', 'map'], ['normal', 'normalMap'], ['roughness', 'roughnessMap']])
    await save(`assets/textures/${name}_${kind}.png`, t[key].image.toDataURL('image/png').split(',')[1]);
  await save('docs/peta.png', makeMapCanvas(world.grid, 0.5).canvas.toDataURL('image/png').split(',')[1]);
  const baked = bakeTerrain(scene, world.T);
  await save('assets/textures/medan_baked.jpg', baked.toDataURL('image/jpeg', 0.9).split(',')[1]);

  // buang yang hanya untuk render waktu-nyata
  const drop = [];
  scene.traverse((o) => {
    if (o.isLight || o.isPoints || o.material?.isShaderMaterial || o.name.endsWith('_lod') || o.name === 'debris' || o.name === 'particles') drop.push(o);
    else if (o.isMesh && !o.visible) o.visible = true;
  });
  drop.forEach((o) => o.removeFromParent());
  scene.traverse((o) => { o.userData = {}; }); // data LOD internal jangan ikut ke file
  // indeks ulang geometri agar file lebih kecil
  const done = new Set();
  scene.traverse((o) => {
    if (!o.isMesh || o.geometry.index || done.has(o.geometry)) return;
    o.geometry = mergeVertices(o.geometry); done.add(o.geometry);
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.maxX - WORLD.minX, WORLD.maxZ - WORLD.minZ).rotateX(-Math.PI / 2).translate((WORLD.minX + WORLD.maxX) / 2, 0, (WORLD.minZ + WORLD.maxZ) / 2),
    new THREE.MeshStandardMaterial({ color: '#1f6a80', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.78 }));
  water.name = 'air'; scene.add(water);
  // GitHub menolak file di atas 100 MB: vegetasi disimpan terpisah (koordinat sama)
  const plants = new THREE.Scene(); plants.name = 'Vegetasi';
  const green = [];
  scene.traverse((o) => { if (o.isMesh && /_(wood|leaves)$|^(rice|grass|rocks|bush|paddy_bunds)$/.test(o.name)) green.push(o); });
  plants.add(...green);
  await save('models/peta_jakarta.glb', await toBase64(await gltf(scene)));
  await save('models/vegetasi_jakarta.glb', await toBase64(await gltf(plants)));

  const car = buildCar('#c4101a', '5');
  await save('models/mobil_nusa_rs5.glb', await toBase64(await gltf(car.group)));
  await save('models/mobil_nusa_garuda.glb', await toBase64(await gltf(buildCar('#eef1f4', '1', 'garuda').group)));
  return true;
};
