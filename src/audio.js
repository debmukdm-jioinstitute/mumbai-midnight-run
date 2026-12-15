// Procedural engine, tyre screech, nitro and UI sounds (Web Audio, no asset files).
export class Sound {
  constructor() { this.ctx = null; this.muted = false; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = c.createGain(); this.master.gain.value = 0.5; this.master.connect(c.destination);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500; f.Q.value = 0.7; this.filter = f;
    this.eg = c.createGain(); this.eg.gain.value = 0; f.connect(this.eg); this.eg.connect(this.master);
    // V6 turbo-hybrid style: stacked saw harmonics, sub square, turbo whine.
    this.osc = [['sawtooth', 1, 0.5], ['sawtooth', 2.005, 0.3], ['sawtooth', 3.01, 0.16], ['square', 0.5, 0.35]].map(([t, m, v]) => { const o = c.createOscillator(), g = c.createGain(); o.type = t; g.gain.value = v; o.connect(g); g.connect(f); o.start(); return { o, m }; });
    this.whine = c.createOscillator(); this.whine.type = 'sine'; this.wg = c.createGain(); this.wg.gain.value = 0; this.whine.connect(this.wg); this.wg.connect(this.master); this.whine.start();
    this.gear = 0;
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const mk = (type, freq, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = freq; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.master); s.start(); return g; };
    this.screech = mk('bandpass', 1800, 4); this.wind = mk('highpass', 2500, 0.5);
  }
  engine(vf, throttle, slip, nitro, speedRatio) {
    if (!this.ctx) return; const t = this.ctx.currentTime, tops = [14, 26, 38, 50, 62, 74, 86, 98];
    const sp = Math.abs(vf); let g = tops.findIndex(v => sp < v); if (g < 0) g = 7;
    const lo = g ? tops[g - 1] : 0, rpm = Math.min(1, 0.25 + 0.75 * (sp - lo) / (tops[g] - lo));
    if (g !== this.gear) { if (g > this.gear) this.eg.gain.setValueAtTime(0.01, t); this.gear = g; } // shift cut
    const fr = 90 + rpm * 330 + throttle * 25 + (nitro ? 40 : 0);
    for (const { o, m } of this.osc) o.frequency.setTargetAtTime(fr * m, t, 0.03);
    this.whine.frequency.setTargetAtTime(2400 + rpm * 3200, t, 0.08);
    this.wg.gain.setTargetAtTime(this.muted ? 0 : 0.012 + throttle * 0.02, t, 0.1);
    this.filter.frequency.setTargetAtTime(900 + throttle * 2200 + rpm * 1800, t, 0.05);
    this.eg.gain.setTargetAtTime(this.muted ? 0 : 0.06 + throttle * 0.08, t, 0.04);
    this.screech.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.14, slip * 0.012), t, 0.05);
    this.wind.gain.setTargetAtTime(this.muted ? 0 : (nitro ? 0.1 : 0) + speedRatio * 0.05, t, 0.1);
  }
  beep(freq = 880, dur = 0.12, type = 'sine', vol = 0.18) {
    if (!this.ctx || this.muted) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur); o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + dur);
  }
  crash(v) { this.beep(90, 0.25, 'sawtooth', Math.min(0.4, v * 0.02)); }
  toggle() { this.muted = !this.muted; if (this.muted && this.eg) { this.eg.gain.value = 0; this.wg.gain.value = 0; } return this.muted; }
}
