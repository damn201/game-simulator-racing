// Uji lalu lintas, polisi, dan LOD.
export default async (p, shot) => {
  const ev = (f, a) => p.evaluate(f, a);
  await p.click('#btnFree');
  await ev(() => { const g = window.__game; g.hud.actions.teleport(0); g.tick(150); });
  await shot('traffic_city');
  console.log(await ev(() => { const g = window.__game; return JSON.stringify({ graph: g.graph.nodes.length, traffic: g.traffic.stats, moving: g.traffic.cars.filter((c) => c.v > 1).length, crashed: g.traffic.cars.filter((c) => c.crash).length }); }));
  console.log('konektivitas', await ev(() => { const g = window.__game.graph, seen = new Set([0]), st = [0]; while (st.length) { const u = st.pop(); for (const [v] of g.nodes[u].adj) if (!seen.has(v)) { seen.add(v); st.push(v); } } return `${seen.size}/${g.nodes.length}`; }));
  await ev(() => { const g = window.__game; g.hud.actions.teleport(6); g.tick(120); g.state.stats = false; g.hud.actions.stats(); g.tick(20); });
  await shot('traffic_toll');
  // lalu lintas berjalan 90 detik: tidak boleh macet massal atau keluar jalan
  console.log('90s', await ev(() => { const g = window.__game; g.hud.actions.stats(); g.hud.actions.teleport(0); g.tick(2700, 1 / 30, false); const c = g.traffic.cars; return JSON.stringify({ n: c.length, stopped: c.filter((x) => x.v < 0.5).length, crashed: c.filter((x) => x.crash).length, offroad: c.filter((x) => !x.crash && g.graph.nearest(x.f.pos.x, x.f.pos.z) >= 0 && (() => { const n = g.graph.nodes[g.graph.nearest(x.f.pos.x, x.f.pos.z)]; return Math.hypot(n.x - x.f.pos.x, n.z - x.f.pos.z) > 14; })()).length }); }));
  // pengejaran: pemain diam -> harus tertangkap
  await ev(() => { const g = window.__game; g.hud.actions.chase(); g.tick(45); });
  console.log('mulai kejar', await ev(() => JSON.stringify({ stars: window.__game.police.stars, chasers: window.__game.police.chasers().length })));
  let caught = null;
  for (let i = 0; i < 80 && !caught; i++) {
    const r = await ev(() => { const g = window.__game; g.tick(15, 1 / 30, false); return { bust: g.police.bust, stars: g.police.stars, near: Math.round(g.police.nearest), d: g.police.chasers().map((u) => Math.round(Math.hypot(u.veh.pos.x - g.vehicle.pos.x, u.veh.pos.z - g.vehicle.pos.z))) }; });
    if (i % 6 === 0) console.log(JSON.stringify(r));
    if (r.bust > 0.4) caught = r;
    if (!r.stars) { console.log('bintang hilang pada', i, JSON.stringify(r)); break; }
  }
  await ev(() => window.__game.tick(1));
  await shot('police');
  // pemain kabur sangat jauh -> lolos
  console.log('lolos', await ev(() => { const g = window.__game; g.police.reset(); g.police.cool = 0; g.police.crime(120); g.tick(60, 1 / 30, false); let n = 0; for (; n < 900 && g.police.stars; n++) { if (n % 60 === 0) g.vehicle.place(n % 120 ? -700 : 700, n % 120 ? -103 : 535, 1.5); for (const u of g.police.chasers()) u.think = 9, u.veh.vel.set(0, 0, 0), u.fails = 0; g.tick(1, 1 / 30, false); } return JSON.stringify({ stars: g.police.stars, detik: n / 30 }); }));
};
