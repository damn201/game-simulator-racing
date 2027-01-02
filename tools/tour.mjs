// Tangkapan layar untuk README.  Pakai: node tools/test.mjs docs/screenshots tools/tour.mjs
export default async (page) => {
  const ev = (f, a) => page.evaluate(f, a);
  const shot = async (n) => {
    await ev(() => { document.getElementById('toast').style.opacity = 0; });
    await page.screenshot({ path: `docs/screenshots/${n}.jpg`, type: 'jpeg', quality: 84, timeout: 200000 });
    console.log('shot', n);
  };
  const air = async (n, [x, y, z, tx, tz]) => {
    await ev(([x, y, z, tx, tz]) => { const g = window.__game; g.tick(1, 1 / 30, false);
      g.camera.position.set(x, y, z); g.camera.lookAt(tx, 5, tz); g.camera.fov = 60; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld();
      g.culling.update(g.camera, 1, 1); g.draw(); }, [x, y, z, tx, tz]);
    await shot(n);
  };
  await ev(() => window.__game.tick(40)); await shot('judul');
  await ev(() => window.__game.hud.actions.free());
  const names = ['monas', 'bundaran_hi', 'kota_tua', 'tanjung_priok', 'muara_angke', 'sawah', 'puncak', 'tol'];
  for (const [i, n] of names.entries()) {
    await ev((i) => { const g = window.__game; g.hud.actions.teleport(i); g.tick(30, 1 / 30, false); g.tick(1); }, i);
    await shot(n);
  }
  await air('udara_monas', [-160, 130, -620, -20, -780]);
  await air('udara_kota', [-700, 260, -100, 0, -600]);
  await ev(() => { const g = window.__game; g.hud.actions.teleport(1); g.setTime('malam'); g.tick(45, 1 / 30, false); g.tick(1); });
  await shot('malam');
  await ev(() => { const g = window.__game; g.setTime('siang'); g.hud.actions.teleport(0); g.tick(10, 1 / 30, false);
    const p = g.vehicle.pos, h = g.vehicle.heading + 0.6;
    g.camera.position.set(p.x + Math.sin(h) * 5.2, p.y + 1.6, p.z + Math.cos(h) * 5.2); g.camera.lookAt(p.x, p.y + 0.55, p.z); g.camera.fov = 48; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld(); g.draw(); });
  await shot('mobil');
  await ev(() => { const g = window.__game; g.hud.actions.chase(); g.tick(150, 1 / 30, false); g.tick(1); });
  await shot('polisi');
};
