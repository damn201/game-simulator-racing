// Suara mesin, decit ban, angin, dan tabrakan disintesis dengan WebAudio.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    try {
      const c = (this.ctx = new AudioContext());
      this.master = c.createGain(); this.master.gain.value = 0.35; this.master.connect(c.destination);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; this.lp = lp;
      this.eng = c.createGain(); this.eng.gain.value = 0; lp.connect(this.eng); this.eng.connect(this.master);
      this.oscs = [['sawtooth', 1], ['square', 0.5], ['sawtooth', 1.505]].map(([type, mul]) => {
        const o = c.createOscillator(); o.type = type; o.frequency.value = 50 * mul; o.connect(lp); o.start(); return { o, mul };
      });
      const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
      const loop = (type, freq, q) => {
        const s = c.createBufferSource(); s.buffer = buf; s.loop = true;
        const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
        const g = c.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.master); s.start(); return { g, f };
      };
      this.skid = loop('bandpass', 1500, 6);
      this.wind = loop('lowpass', 500, 0.7);
      const so = c.createOscillator(); so.type = 'triangle'; so.frequency.value = 700;
      const sg = c.createGain(); sg.gain.value = 0; so.connect(sg); sg.connect(this.master); so.start();
      this.sirenNode = { o: so, g: sg };
    } catch { this.ctx = null; }
  }
  toggle() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : 0.35; return this.muted; }
  update(speed, throttle, slip, boosting) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.abs(speed);
    const gears = [0, 14, 26, 39, 53, 68, 100];
    let g = 1; while (g < 6 && v > gears[g]) g++;
    this.gear = speed < -0.5 ? 'R' : g;
    this.rpm = 0.2 + 0.8 * Math.min(1, (v - gears[g - 1] * 0.55) / (gears[g] - gears[g - 1] * 0.55));
    const f = 36 + this.rpm * 120 + (boosting ? 22 : 0);
    for (const { o, mul } of this.oscs) o.frequency.setTargetAtTime(f * mul, t, 0.04);
    this.lp.frequency.setTargetAtTime(500 + this.rpm * 1500 + throttle * 700, t, 0.05);
    this.eng.gain.setTargetAtTime(0.11 + throttle * 0.1 + this.rpm * 0.05, t, 0.06);
    this.skid.g.gain.setTargetAtTime(Math.min(0.28, Math.max(0, Math.abs(slip) - 4) * 0.03), t, 0.05);
    this.wind.g.gain.setTargetAtTime(Math.min(0.35, v / 180), t, 0.1);
  }
  siren(level) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sirenNode.o.frequency.setTargetAtTime(Math.floor(t * 2.2) % 2 ? 960 : 660, t, 0.05);
    this.sirenNode.g.gain.setTargetAtTime(level * 0.22, t, 0.1);
  }
  hit(power, kind = 'crash') {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    if (this.lastHit && t - this.lastHit < 0.07) return;
    this.lastHit = t;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = kind === 'wood' ? 'bandpass' : 'lowpass'; f.frequency.value = kind === 'wood' ? 700 : kind === 'splash' ? 1800 : 380;
    const g = c.createGain(); g.gain.setValueAtTime(Math.min(1.2, power), t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'splash' ? 0.8 : 0.35));
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + 0.9);
  }
  beep(freq, dur = 0.16) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = freq; g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(); o.stop(t + dur);
  }
}
