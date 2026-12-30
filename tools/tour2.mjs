// Tur kedua: senja, malam, air, udara, tabrakan, balapan.
export default async (p, shot) => {
  await p.click('#btnFree');
  const ev = (f, a) => p.evaluate(f, a);
  const tp = (i) => ev((i) => { window.__game.hud.actions.teleport(i); window.__game.tick(15); }, i);
  const view = async (name, x, y, z, lx, ly, lz) => {
    await ev(([x, y, z, lx, ly, lz]) => {
      const g = window.__game;
      g.tick(1, 1 / 30, false);
      g.camera.position.set(x, y, z); g.camera.lookAt(lx, ly, lz); g.camera.fov = 55; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld();
      for (const l of g.veg.lods) { const n = Math.hypot(l.c.x - x, l.c.z - z) < 420; l.hi.visible = n; l.lo.visible = !n; }
      for (const m of g.veg.detail) m.visible = Math.hypot(m.boundingSphere.center.x - x, m.boundingSphere.center.z - z) < 380;
      g.draw(); g.draw();
    }, [x, y, z, lx, ly, lz]);
    await shot(name);
  };
  await tp(3); await view('fishing', -650, 16, 470, -560, 0, 600);
  await tp(2); await view('paddy', -740, 17, 130, -660, 4, 240);
  await view('aerial', 700, 420, 900, -100, 0, -120);
  await view('river', -250, 22, 560, -240, 0, 440);
  await view('waterfall', -20, 24, -360, -60, 8, -470);
  await tp(6); await view('toll', -390, 14, -262, -335, 7, -261);
  await ev(() => window.__game.setTime('senja')); await tp(5); await view('sunset', 260, 6, 520, 100, 7, 530);
  await ev(() => window.__game.setTime('malam')); await tp(0); await shot('night_city');
  await tp(1); await shot('night_village');
  await ev(() => window.__game.setTime('siang'));
  // tabrakan: ngebut menembus pagar dan rumah
  await tp(1);
  await ev(() => {
    const g = window.__game, v = g.vehicle;
    const houses = g.col.all.filter((o) => o.type === 'Rumah kayu' && o.x < -450 && o.z < 0);
    const h = houses[3];
    v.place(h.x - 16, h.z, Math.PI / 2); v.vel.set(32, 0, 0);
    g.tick(17, 1 / 30);
  });
  await shot('crash');
  console.log('hancur', await ev(() => window.__game.state.broken), await ev(() => window.__game.state.score));
  // balapan
  await ev(() => { window.__game.hud.actions.race(0); window.__game.tick(190, 1 / 30); });
  await shot('race');
  console.log(await ev(() => { const g = window.__game; return JSON.stringify({ counts: g.veg.counts, info: g.renderer.info.render, rivals: g.race.rivals.map((r) => r.d | 0) }); }));
};
