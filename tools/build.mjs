// Gabungkan seluruh sumber menjadi satu file HTML yang bisa dibuka langsung.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const out = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2022', legalComments: 'inline' });
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = await readFile('src/index.html', 'utf8');
await mkdir('dist', { recursive: true });
await writeFile('dist/TelukNusaRacing.html', html.replace('<!--SCRIPT-->', () => `<script>\n${js}\n</script>`));
console.log('dist/TelukNusaRacing.html', (js.length / 1024).toFixed(0), 'KB JS');
