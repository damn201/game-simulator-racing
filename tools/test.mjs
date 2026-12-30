// Uji asap di browser headless: muat game, ambil tangkapan layar di beberapa lokasi.
// Pakai: node tools/test.mjs [folderKeluaran]
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }

const out = process.argv[2] || 'test-output';
const script = process.argv[3];
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 600)); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.addInitScript(() => (window.__manual = true));
const t0 = Date.now();
await page.goto('file://' + path.resolve('dist/TelukNusaRacing.html'));
try { await page.waitForFunction(() => window.__game, null, { timeout: 240000 }); } catch { console.log('GAGAL MEMUAT', await page.textContent('#loadtext'), errors); process.exit(1); }
console.log('dimuat dalam', (Date.now() - t0) / 1000, 's');
const run = script ? (await import(path.resolve(script))).default : async (p, shot) => { await p.evaluate(() => window.__game.tick(2)); await shot('title'); };
const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png`, timeout: 200000 }); console.log('shot', name); };
await run(page, shot);
console.log('kesalahan/peringatan:', [...new Set(errors)].slice(0, 12));
await browser.close();
