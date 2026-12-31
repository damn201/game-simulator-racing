// Uji dekat: tebing (displacement), air terjun, sungai, laut, pinus jauh.
export default async (p, shot) => {
  const ev = (f, a) => p.evaluate(f, a);
  await p.click('#btnFree');
  const view = (name, pos, look, season = 0, hour = 10.5) => ev(([pos, look, season, hour]) => {
    const g = window.__game; g.state.speed = 0; g.setSeason(season, true); g.setTime(hour);
    g.vehicle.place(look[0], look[2], 0); g.tick(90, 1 / 30, false);
    g.camera.position.set(...pos); g.camera.lookAt(...look); g.camera.fov = 60; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld();
    g.culling.update(g.camera, 1, 1); g.draw();
  }, [pos, look, season, hour]).then(() => shot(name));
  await view('v_terjun', [-20, 34, -370], [-55, 14, -470]);
  await view('v_sungai', [-60, 16, -150], [-130, 0, -60], 0, 16.8);
  await view('v_laut', [250, 9, 590], [330, -1, 680], 1, 17.6);
  await view('v_gunung', [60, 90, -380], [200, 40, -640]);
  const rock = await ev(() => {
    const g = window.__game, H = (x, z) => g.col && 0;
    for (const m of g.scene.children) if (m.name === 'terrain') {
      const d = m.userData.detail(), s = d.attributes.splat, p = d.attributes.position;
      if (d === m.userData.lods[0]) continue;
      for (let i = 0; i < p.count; i += 7) if (s.getZ(i) > 0.9 && p.getY(i) > 20 && p.getY(i) < 80 && Math.abs(p.getX(i)) < 800 && p.getZ(i) > -720) return [p.getX(i), p.getY(i), p.getZ(i)];
    }
    return null;
  });
  console.log('batu', JSON.stringify(rock));
  if (rock) await view('v_tebing', [rock[0] + 14, rock[1] + 8, rock[2] + 16], rock);
};
