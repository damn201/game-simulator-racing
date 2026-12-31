// Bangun TelukNusaRacing.exe (Windows x64, portable) dari dist/TelukNusaRacing.html.
import { execSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';

copyFileSync('dist/TelukNusaRacing.html', 'desktop/game.html');
const run = (cmd) => execSync(cmd, { cwd: 'desktop', stdio: 'inherit' });
run('npm install --no-audit --no-fund');
run('npx electron-builder --win portable --x64');
copyFileSync('desktop/out/TelukNusaRacing.exe', 'dist/TelukNusaRacing.exe');
