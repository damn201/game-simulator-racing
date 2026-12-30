// Ekspor model GLB, tekstur PNG, dan gambar peta. Pakai: npm run export
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }

const out = await build({ entryPoints: ['tools/export-entry.js'], bundle: true, format: 'iife', write: false, target: 'es2022' });
await mkdir('dist', { recursive: true });
await writeFile('dist/_export.html', `<!doctype html><meta charset="utf-8"><body><script>${out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script></body>`);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('PAGEERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.error(m.text().slice(0, 300)));
await page.exposeFunction('saveFile', async (name, b64) => {
  await mkdir(path.dirname(name), { recursive: true });
  const buf = Buffer.from(b64, 'base64');
  await writeFile(name, buf);
  console.log(name, (buf.length / 1048576).toFixed(2), 'MB');
});
await page.goto('file://' + path.resolve('dist/_export.html'));
await page.evaluate(() => window.__export((n, d) => window.saveFile(n, d)));
await browser.close();
await rm('dist/_export.html');
