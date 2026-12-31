// Buang pustaka yang hanya dipakai WebGPU agar .exe lebih kecil (game ini memakai WebGL2).
const fs = require('node:fs');
const path = require('node:path');
exports.default = async ({ appOutDir }) => {
  for (const f of ['dxcompiler.dll', 'dxil.dll']) fs.rmSync(path.join(appOutDir, f), { force: true });
};
