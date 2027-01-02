// Bandingkan beban render dengan LOD & culling aktif vs mati.
export default async (p) => {
  await p.click('#btnFree');
  console.log(await p.evaluate(() => {
    const g = window.__game, out = [];
    g.state.speed = 0;
    for (const [i, n] of [[1, 'pusat kota'], [6, 'puncak'], [5, 'sawah'], [4, 'muara angke']]) {
      const row = { lokasi: n };
      for (const on of [false, true]) {
        g.culling.enabled = on; g.hud.actions.teleport(i); g.tick(12, 1 / 30, false); g.tick(1);
        const r = g.renderer.info.render; row[on ? 'aktif' : 'mati'] = `${r.calls} call, ${(r.triangles / 1e6).toFixed(2)} jt segitiga`;
      }
      out.push(JSON.stringify(row));
    }
    return out.join('\n');
  }));
};
