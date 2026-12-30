// Uji jalur: pilot otomatis mengikuti tiap rute balapan untuk memastikan tidak ada penghalang.
export default async (p) => {
  for (let route = 0; route < 3; route++) {
    const res = await p.evaluate((route) => {
      const g = window.__game, v = g.vehicle, race = g.race;
      g.hud.actions.race(route);
      const log = []; let ticks = 0, hits = 0, stuck = 0, lastCp = 0, lastCpT = 0, maxAir = 0;
      const orig = v.world.onHit; v.world.onHit = (s) => { if (s > 6) { hits++; if (log.length < 8) log.push(['hit', v.pos.x | 0, v.pos.z | 0, s | 0]); } };
      const origS = v.world.onSplash; v.world.onSplash = (pp) => { if (log.length < 14) log.push(['splash', pp.x | 0, pp.z | 0]); };
      const inp = { throttle: 1, brake: 0, steer: 0, hand: 0, boost: 0 };
      while (!race.finished && ticks < 30 * 400) {
        const dt = 1 / 30;
        const look = 8 + Math.abs(v.speed) * 0.45;
        const t = race.sample(race.prog + look), far = race.sample(race.prog + look + Math.abs(v.speed) * 1.1);
        let d = Math.atan2(t.x - v.pos.x, t.z - v.pos.z) - v.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
        inp.steer = Math.max(-1, Math.min(1, -d * 3));
        const bend = 1 - (t.tx * far.tx + t.tz * far.tz);
        const want = Math.max(14, 48 * (1 - bend * 1.6));
        inp.throttle = v.speed < want ? 1 : 0; inp.brake = v.speed > want + 5 ? 1 : 0;
        if (race.time < 0) { inp.throttle = 0; }
        v.update(dt, inp); race.update(dt, v); ticks++;
        maxAir = Math.max(maxAir, v.air);
        if (race.cp !== lastCp) { lastCp = race.cp; lastCpT = ticks; }
        if (ticks - lastCpT > 30 * 25) { stuck = 1; break; }
      }
      v.world.onHit = orig; v.world.onSplash = origS;
      return { route, len: race.total | 0, finished: race.finished, stuck, cp: `${race.cp}/${race.cps.length}`, time: +race.time.toFixed(1), hits, maxAir: +maxAir.toFixed(2), pos: [v.pos.x | 0, v.pos.z | 0], rival: race.rivals.map((r) => r.finishTime?.toFixed(0)), log: JSON.stringify(log) };
    }, route);
    console.log(res);
  }
  console.log(await p.evaluate(() => {
    const g = window.__game, r = g.renderer; r.info.autoReset = false;
    const out = {};
    g.state.mode = 'drive';
    for (const [i, n] of [[0, 'kota'], [4, 'gunung'], [2, 'sawah']]) {
      g.hud.actions.teleport(i); g.tick(3); r.info.reset(); g.tick(1);
      out[n] = { calls: r.info.render.calls, tris: (r.info.render.triangles / 1e6).toFixed(2) + 'M' };
    }
    return JSON.stringify(out);
  }));
};
