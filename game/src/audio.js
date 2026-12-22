// audio.js — tiny WebAudio synth: engine hum, countdown, pickups, boosts, spins. No audio files.
export class SoundBank {
  constructor() { this.ctx = null; this.muted = false; this.engine = null; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
      osc.type = "sawtooth"; osc.frequency.value = 55; gain.gain.value = 0;
      const filt = this.ctx.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = 420;
      osc.connect(filt).connect(gain).connect(this.ctx.destination); osc.start();
      this.engine = { osc, gain, filt };
    } catch { this.ctx = null; }
  }
  setEngine(speedRatio, racing) {
    if (!this.engine || this.muted) { if (this.engine) this.engine.gain.gain.value = 0; return; }
    const t = this.ctx.currentTime;
    this.engine.osc.frequency.setTargetAtTime(52 + speedRatio * 148, t, 0.06);
    this.engine.filt.frequency.setTargetAtTime(360 + speedRatio * 900, t, 0.08);
    this.engine.gain.gain.setTargetAtTime(racing ? 0.028 + speedRatio * 0.03 : 0, t, 0.09);
  }
  tone(freq, dur = 0.14, type = "sine", vol = 0.12, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.ctx.destination); osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  noise(dur = 0.25, vol = 0.1, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay, n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const gain = this.ctx.createGain(); gain.gain.value = vol;
    const filt = this.ctx.createBiquadFilter(); filt.type = "bandpass"; filt.frequency.value = 900;
    src.connect(filt).connect(gain).connect(this.ctx.destination); src.start(t0);
  }
  count(final) { this.tone(final ? 880 : 440, final ? 0.42 : 0.16, "square", 0.07); }
  pickup() { this.tone(660, 0.1, "triangle", 0.12); this.tone(990, 0.16, "triangle", 0.12, null, 0.07); }
  coin() { this.tone(1320, 0.07, "square", 0.05); this.tone(1760, 0.12, "square", 0.05, null, 0.05); }
  boost() { this.noise(0.5, 0.14); this.tone(220, 0.5, "sawtooth", 0.05, 880); }
  shield() { this.tone(520, 0.3, "sine", 0.1, 780); }
  spin() { this.tone(700, 0.55, "triangle", 0.11, 140); }
  bump() { this.noise(0.09, 0.08); this.tone(120, 0.1, "sine", 0.1, 70); }
  lap() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.16, "triangle", 0.1, null, i * 0.09)); }
  fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.24, "triangle", 0.11, null, i * 0.13)); }
}
