// Efectos de sonido sintetizados con Web Audio API (sin archivos externos).

const STORAGE_KEY = "malvivir.muted";

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.muted = localStorage.getItem(STORAGE_KEY) === "1";
    this.lastPlayed = {};
  }

  /** Debe llamarse desde un gesto del usuario (los navegadores lo exigen). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(comp).connect(this.ctx.destination);

      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem(STORAGE_KEY, m ? "1" : "0");
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  _ok(name, minMs) {
    if (!this.ctx || this.muted) return false;
    const now = performance.now();
    if (minMs && this.lastPlayed[name] && now - this.lastPlayed[name] < minMs) return false;
    this.lastPlayed[name] = now;
    return true;
  }

  _tone({ type = "sine", f0, f1 = f0, dur, vol = 0.2, delay = 0, attack = 0.005 }) {
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _noise({ dur, vol = 0.2, filter = "lowpass", freq = 1000, freq1 = freq, q = 1, delay = 0 }) {
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(freq1, 1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  shoot() {
    if (!this._ok("shoot", 45)) return;
    const p = 0.9 + Math.random() * 0.2;
    this._tone({ type: "square", f0: 420 * p, f1: 90, dur: 0.09, vol: 0.09 });
    this._noise({ dur: 0.07, vol: 0.22, filter: "highpass", freq: 2200, freq1: 800 });
  }

  hit() {
    if (!this._ok("hit", 35)) return;
    this._noise({ dur: 0.07, vol: 0.18, filter: "bandpass", freq: 1200, freq1: 400, q: 2 });
  }

  zombieDeath(big = false) {
    if (!this._ok("death", 50)) return;
    const p = 0.85 + Math.random() * 0.3;
    this._tone({ type: "sawtooth", f0: (big ? 120 : 210) * p, f1: big ? 30 : 55, dur: big ? 0.5 : 0.25, vol: big ? 0.2 : 0.12 });
    this._noise({ dur: big ? 0.4 : 0.18, vol: big ? 0.3 : 0.18, filter: "lowpass", freq: 900, freq1: 120 });
  }

  hurt() {
    if (!this._ok("hurt", 120)) return;
    this._tone({ type: "sine", f0: 160, f1: 45, dur: 0.3, vol: 0.45 });
    this._tone({ type: "square", f0: 90, f1: 40, dur: 0.18, vol: 0.12 });
    this._noise({ dur: 0.2, vol: 0.3, filter: "lowpass", freq: 600, freq1: 100 });
  }

  pickup(streak = 0) {
    if (!this._ok("pickup", 30)) return;
    const f = 700 + Math.min(streak, 20) * 40;
    this._tone({ type: "sine", f0: f, f1: f * 1.6, dur: 0.07, vol: 0.07 });
  }

  levelUp() {
    if (!this._ok("lvl", 200)) return;
    [523, 659, 784, 1047, 1319].forEach((f, i) => {
      this._tone({ type: "triangle", f0: f, dur: 0.22, vol: 0.18, delay: i * 0.07 });
    });
  }

  waveStart() {
    if (!this._ok("wave", 500)) return;
    this._tone({ type: "sawtooth", f0: 110, f1: 104, dur: 0.9, vol: 0.12, attack: 0.08 });
    this._tone({ type: "sawtooth", f0: 165, f1: 156, dur: 0.9, vol: 0.08, attack: 0.08 });
    this._noise({ dur: 0.8, vol: 0.06, filter: "lowpass", freq: 300, freq1: 80 });
  }

  gameOver() {
    if (!this._ok("over", 500)) return;
    [392, 330, 262, 196].forEach((f, i) => {
      this._tone({ type: "triangle", f0: f, f1: f * 0.97, dur: 0.45, vol: 0.2, delay: i * 0.22 });
    });
  }

  click() {
    if (!this._ok("click", 50)) return;
    this._tone({ type: "square", f0: 660, f1: 880, dur: 0.06, vol: 0.06 });
  }
}
