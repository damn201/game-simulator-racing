// Uji visual jam, musim, rumput, erosi, air, neon, dan volumetric fog.
export default async (p, shot) => {
  const ev = (f, a) => p.evaluate(f, a);
  await p.click('#btnFree');
  const go = (tp, season, hour, extra) => ev(([tp, season, hour, extra]) => {
    const g = window.__game; g.hud.actions.teleport(tp); g.setSeason(season, true); g.setTime(hour); g.state.speed = 0;
    if (extra) g.vehicle.place(extra[0], extra[1], extra[2]);
    g.tick(60, 1 / 30, false); g.hud.toastT = 0.001; document.getElementById('toast').style.opacity = 0; g.tick(2);
  }, [tp, season, hour, extra]);
  await go(1, 0, 10.5); await shot('s_desa_semi');
  await go(4, 2, 17.3); await shot('s_gunung_gugur');
  await go(2, 1, 6.3); await shot('s_sawah_pagi');
  await go(1, 3, 12); await shot('s_salju');
  await go(0, 0, 21.5); await shot('s_kota_malam');
  await go(5, 1, 17.5); await shot('s_pantai_senja');
  await go(4, 0, 9); await shot('s_tebing');
  console.log(await ev(() => { const g = window.__game, i = g.renderer.info.render; return JSON.stringify({ calls: i.calls, tri: i.triangles, lod: g.culling.stats.levels }); }));
};
