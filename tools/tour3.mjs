export default async (p, shot) => {
  const ev = (f, a) => p.evaluate(f, a);
  const view = async (name, x, y, z, lx, ly, lz, fov = 40, rel = false) => {
    await ev(([x, y, z, lx, ly, lz, fov, rel]) => {
      const g = window.__game; g.tick(1, 1 / 30, false);
      if (rel) { const q = g.vehicle.pos; x += q.x; y += q.y; z += q.z; lx += q.x; ly += q.y; lz += q.z; }
      g.camera.position.set(x, y, z); g.camera.lookAt(lx, ly, lz); g.camera.fov = fov; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld();
      for (const l of g.veg.lods) { const n = Math.hypot(l.c.x - x, l.c.z - z) < 420; l.hi.visible = n; l.lo.visible = !n; }
      for (const m of g.veg.detail) m.visible = Math.hypot(m.boundingSphere.center.x - x, m.boundingSphere.center.z - z) < 380;
      g.draw(); g.draw();
    }, [x, y, z, lx, ly, lz, fov, rel]);
    await shot(name);
  };
  await p.click('#btnFree');
  await ev(() => { window.__game.hud.actions.teleport(0); window.__game.tick(10); document.getElementById('hud').style.display = 'none'; });
  // mobil: samping-depan, samping, belakang (menghadap +x)
  await view('car_front', 5.2, 1.5, -3.6, 0, 0.6, 0, 40, true);
  await view('car_side', 0, 1.2, -7.2, 0, 0.65, 0, 40, true);
  await view('car_rear', -5.2, 1.9, 3.4, 0, 0.6, 0, 40, true);
  await view('waterfall', -20, 24, -362, -60, 8, -470, 55);
  await ev(() => { document.getElementById('hud').style.display = ''; window.__game.hud.actions.teleport(0); window.__game.tick(5); window.__game.hud.toggleMap(true); window.__game.tick(2); });
  await shot('bigmap');
  await ev(() => { window.__game.hud.toggleMap(false); window.__game.hud.actions.pause(); });
  await shot('pause');
  await ev(() => window.__game.hud.actions.resume());
  await p.setViewportSize({ width: 390, height: 780 });
  await ev(() => { document.body.classList.add('touch'); dispatchEvent(new Event('resize')); window.__game.tick(3); });
  await shot('mobile');
};
