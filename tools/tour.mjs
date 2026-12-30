// Tur tangkapan layar semua wilayah.
export default async (p, shot) => {
  await p.click('#btnFree');
  const go = async (i) => { await p.evaluate((i) => { window.__game.hud.actions.teleport(i); window.__game.tick(20); }, i); };
  const names = ['kota', 'desa', 'sawah', 'nelayan', 'gunung', 'pantai', 'tol', 'spbu'];
  for (let i = 0; i < 8; i++) { await go(i); await shot(names[i]); }
  // foto udara
  const aerial = async (name, x, y, z, lx, ly, lz) => {
    await p.evaluate(([x, y, z, lx, ly, lz]) => {
      const g = window.__game;
      g.vehicle.place(lx, lz, 0); g.state.mode = 'title'; g.tick(3);
      for (const l of g.veg.lods) { l.hi.visible = false; l.lo.visible = true; }
      window.__cam = [x, y, z, lx, ly, lz];
    }, [x, y, z, lx, ly, lz]);
  };
  void aerial;
};
