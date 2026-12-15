// Procedural engine, tyre screech, nitro and UI sounds (Web Audio, no asset files).
export class Sound {
  constructor() { this.ctx = null; this.muted = false; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = c.createGain(); this.master.gain.value = 0.5; this.master.connect(c.destination);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; this.filter = f;
    this.eg = c.createGain(); this.eg.gain.value = 0; f.connect(this.eg); this.eg.connect(this.master);
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth'; this.o2 = c.createOscillator(); this.o2.type = 'square';
    this.o1.connect(f); this.o2.connect(f); this.o1.start(); this.o2.start();
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const mk = (type, freq, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = freq; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.master); s.start(); return g; };
    this.screech = mk('bandpass', 1800, 4); this.wind = mk('highpass', 2500, 0.5);
  }
  engine(vf, throttle, slip, nitro, speedRatio) {
    if (!this.ctx) return; const t = this.ctx.currentTime, tops = [20, 34, 50, 66, 82];
    let g = tops.findIndex(v => Math.abs(vf) < v); if (g < 0) g = 4; const lo = g ? tops[g - 1] : 0, rpm = Math.min(1, (Math.abs(vf) - lo) / (tops[g] - lo));
    const fr = 55 + rpm * 120 + g * 10 + throttle * 12;
    this.o1.frequency.setTargetAtTime(fr, t, 0.04); this.o2.frequency.setTargetAtTime(fr * 0.5, t, 0.04);
    this.filter.frequency.setTargetAtTime(500 + throttle * 900 + rpm * 500, t, 0.05);
    this.eg.gain.setTargetAtTime(this.muted ? 0 : 0.05 + throttle * 0.06, t, 0.05);
    this.screech.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.14, slip * 0.012), t, 0.05);
    this.wind.gain.setTargetAtTime(this.muted ? 0 : (nitro ? 0.1 : 0) + speedRatio * 0.03, t, 0.1);
  }
  beep(freq = 880, dur = 0.12, type = 'sine', vol = 0.18) {
    if (!this.ctx || this.muted) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur); o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + dur);
  }
  crash(v) { this.beep(90, 0.25, 'sawtooth', Math.min(0.4, v * 0.02)); }
  toggle() { this.muted = !this.muted; if (this.muted && this.eg) this.eg.gain.value = 0; return this.muted; }
}
