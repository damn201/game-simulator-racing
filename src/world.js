// Menyusun seluruh dunia (dipakai game dan alat ekspor model).
import { makeTextures } from './textures.js';
import { sampleGrid, buildTerrain, buildRoads, gridH } from './terrain.js';
import { buildStructures } from './buildings.js';
import { buildVegetation } from './vegetation.js';
import { buildProps } from './props.js';
import { erode } from './erosion.js';
import { Collision, Debris } from './destruct.js';

export async function buildWorld(scene, progress = () => {}) {
  const step = async (p, label) => { progress(p, label); await new Promise((r) => setTimeout(r, 20)); };
  await step(0.05, 'Membuat tekstur PBR');
  const T = makeTextures();
  await step(0.2, 'Membentuk medan, sungai, dan pantai');
  const grid = sampleGrid(4);
  await step(0.3, 'Mengikis pegunungan (erosi heightmap)');
  erode(grid);
  await step(0.4, 'Melapisi medan');
  const terrain = buildTerrain(scene, T, grid);
  await step(0.5, 'Menghampar jalan dan jembatan');
  const roads = buildRoads(scene, T);
  const col = new Collision();
  await step(0.6, 'Membangun kota, desa, dan kampung nelayan');
  const built = buildStructures(scene, T, grid, col);
  await step(0.72, 'Menanam hutan, rumput, dan padi');
  const veg = buildVegetation(scene, grid, col, { ...built, rockMap: T.rock.map, rockNormal: T.rock.normalMap });
  await step(0.86, 'Menyalakan lampu dan perahu');
  const props = buildProps(scene, grid, col, built);
  const debris = new Debris(scene, (x, z) => gridH(grid, x, z));
  return { T, grid, col, built, veg, props, debris, terrain, roads };
}
