// Música procedural con Web Audio (sin archivos): una banda de swing de dibujo animado
// antiguo, en tono menor y algo tétrica. Tuba (bajo "oom"), banjo (acordes "pah"),
// batería con escobillas y clarinete con vibrato. La melodía se compone al vuelo:
// la frase A es fija (el estribillo) y la B cambia en cada vuelta para no cansar.
//
// Estados: menú (tranquila), partida (sube de intensidad con la horda),
// jefe (más rápida y amenazante), pausa (subir de nivel / tienda: sonido "tapado")
// y game over (trombón triste).

const MUSIC_KEY = "malvivir.music";

// Notas MIDI -> frecuencia
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// Acordes (MIDI, raíz en la octava del bajo). Re menor con giros de ragtime.
const CH = {
  Dm: [38, 53, 57, 62], Gm: [43, 55, 58, 62], A7: [45, 55, 61, 64], Bb7: [46, 56, 58, 62],
  Eb: [39, 55, 58, 63], C7: [36, 52, 58, 60], F: [41, 57, 60, 65], E7: [40, 56, 59, 62],
};
const SONG = {
  A: ["Dm", "Dm", "Gm", "A7", "Dm", "Bb7", "A7", "Dm"],
  B: ["Gm", "C7", "F", "Bb7", "Gm", "E7", "A7", "A7"],
  boss: ["Dm", "Eb", "Dm", "A7", "Dm", "Eb", "Bb7", "A7"],
};
// Escala de re menor armónica para la melodía (dos octavas)
const SCALE = [62, 64, 65, 67, 69, 70, 73, 74, 76, 77, 79, 81];

// Ritmos de melodía por compás (8 corcheas con swing): 1 = nota, 2 = ligar, 0 = silencio
const RHYTHMS = [
  [1, 0, 1, 1, 1, 0, 1, 0],
  [1, 2, 2, 1, 1, 1, 1, 0],
  [0, 1, 1, 1, 1, 2, 2, 0],
  [1, 1, 1, 0, 1, 2, 2, 2],
  [1, 0, 0, 1, 1, 1, 1, 1],
  [1, 2, 1, 2, 1, 2, 2, 0],
];

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

/** Compone 8 compases de melodía sobre una progresión. */
function compose(prog, seed) {
  const r = rng(seed);
  let idx = 4 + Math.floor(r() * 3);
  const bars = [];
  for (let b = 0; b < prog.length; b++) {
    const chord = CH[prog[b]];
    const tones = chord.slice(1).map((m) => m % 12);
    const rhythm = b === prog.length - 1 ? [1, 2, 2, 2, 0, 0, 0, 0] : RHYTHMS[Math.floor(r() * RHYTHMS.length)];
    const notes = [];
    for (let s = 0; s < 8; s++) {
      if (rhythm[s] !== 1) { notes.push(rhythm[s] === 2 ? -1 : null); continue; }
      // movimiento por grados con saltos de vez en cuando; en tiempo fuerte, nota del acorde
      idx += r() < 0.75 ? (r() < 0.5 ? -1 : 1) : (r() < 0.5 ? -3 : 3);
      idx = Math.max(0, Math.min(SCALE.length - 1, idx));
      if (s % 2 === 0 && !tones.includes(SCALE[idx] % 12)) {
        let best = -1;
        for (let k = 0; k < SCALE.length; k++) {
          if (tones.includes(SCALE[k] % 12) && (best < 0 || Math.abs(k - idx) < Math.abs(best - idx))) best = k;
        }
        if (best >= 0) idx = best;
      }
      notes.push(SCALE[idx]);
    }
    bars.push(notes);
  }
  return bars;
}

export class Music {
  constructor(sfx) {
    this.sfx = sfx;
    this.bus = null;
    try { this.enabled = localStorage.getItem(MUSIC_KEY) !== "0"; } catch { this.enabled = true; }
    this.mode = "off";
    this.intensity = 0; // 0..1 según la cantidad de zombis
    this.step = 0;
    this.loop = 0;
    this.nextTime = 0;
    this.timer = null;
    this.melA = compose(SONG.A, 7);
    this.melBoss = compose(SONG.boss, 13);
    this.melB = compose(SONG.B, 101);
  }

  /** Crea los nodos de la música (necesita el AudioContext ya desbloqueado). */
  _init() {
    const ctx = this.sfx.ctx;
    if (!ctx || this.bus) return !!this.bus;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 18000;
    this.bus = ctx.createGain();
    this.bus.gain.value = this.enabled ? 0.45 : 0;
    this.bus.connect(this.filter).connect(this.sfx.master);
    // Reverberación barata: eco corto filtrado, como una sala de cine antigua
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.13;
    const fb = ctx.createGain();
    fb.gain.value = 0.22;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2200;
    this.bus.connect(delay);
    delay.connect(lp).connect(fb).connect(delay);
    lp.connect(this.filter);
    this.timer = setInterval(() => this._schedule(), 25);
    return true;
  }

  setEnabled(on) {
    this.enabled = on;
    try { localStorage.setItem(MUSIC_KEY, on ? "1" : "0"); } catch { /* sin almacenamiento */ }
    if (this.bus) this.bus.gain.setTargetAtTime(on ? 0.45 : 0, this.sfx.ctx.currentTime, 0.1);
  }

  /** Se llama en cada fotograma con el estado del juego. */
  update(game) {
    if (!this.sfx.ctx || !this._init()) return;
    let mode = "menu";
    if (game.state === "playing" || game.state === "dying") mode = game.boss && !game.boss.dead ? "boss" : "play";
    else if (game.state === "levelup") mode = "pause";
    else if (game.state === "over") mode = "over";
    if (mode !== this.mode) this._setMode(mode);
    const target = Math.min(1, game.zombies.length / 45);
    this.intensity += (target - this.intensity) * 0.02;
  }

  _setMode(mode) {
    const ctx = this.sfx.ctx;
    const prev = this.mode;
    this.mode = mode;
    const t = ctx.currentTime;
    // En pausa la música suena "tapada", como desde otra habitación
    this.filter.frequency.setTargetAtTime(mode === "pause" ? 650 : 18000, t, 0.15);
    if (mode === "over") {
      this._sadTrombone(t + 0.6);
      return;
    }
    if (prev === "off" || prev === "over" || prev === "menu" || mode === "boss" || (prev === "boss" && mode === "play")) {
      // empezar desde el principio del compás
      this.step = 0;
      this.loop = 0;
      this.nextTime = t + 0.08;
    }
  }

  get tempo() {
    return this.mode === "boss" ? 150 : this.mode === "menu" ? 112 : 126 + this.intensity * 10;
  }

  _schedule() {
    const ctx = this.sfx.ctx;
    if (!ctx || this.mode === "off" || this.mode === "over" || !this.enabled || this.sfx.muted) {
      if (ctx) this.nextTime = ctx.currentTime + 0.05;
      return;
    }
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.15) {
      const eighth = 60 / this.tempo / 2;
      // swing: la corchea "de arriba" se retrasa (ritmo de tresillo)
      const swing = this.step % 2 === 1 ? eighth * 0.32 : 0;
      this._playStep(this.step, this.nextTime + swing, eighth);
      this.nextTime += eighth;
      this.step++;
      if (this.step % 128 === 0) {
        this.loop++;
        // la frase B se recompone en cada vuelta
        this.melB = compose(SONG.B, 101 + this.loop * 17);
      }
    }
  }

  _playStep(step, t, eighth) {
    const boss = this.mode === "boss";
    const menu = this.mode === "menu";
    const s = step % 8; // corchea dentro del compás
    const barIdx = Math.floor(step / 8);
    let prog, mel;
    if (boss) {
      prog = SONG.boss;
      mel = this.melBoss;
    } else {
      // A A B A
      const section = Math.floor(barIdx / 8) % 4;
      prog = section === 2 ? SONG.B : SONG.A;
      mel = section === 2 ? this.melB : this.melA;
    }
    const b = barIdx % 8;
    const chord = CH[prog[b]];
    const hot = boss ? 1 : this.intensity;

    // Tuba: tiempos 1 y 3 (raíz y quinta)
    if (s === 0 || s === 4) {
      const root = chord[0];
      const note = s === 0 ? root : root + 7;
      this._tuba(hz(note), t, eighth * 1.6, boss ? 0.5 : 0.42);
    }
    // Paso cromático de la tuba hacia el siguiente acorde
    if (s === 7 && !menu) {
      const next = CH[prog[(b + 1) % 8]][0];
      this._tuba(hz(next - 1), t, eighth * 0.7, 0.26);
    }
    // Banjo: acordes en 2 y 4
    if (s === 2 || s === 6) this._banjo(chord.slice(1), t, menu ? 0.07 : 0.09);
    if (boss && (s === 3 || s === 7)) this._banjo(chord.slice(1), t, 0.05);

    // Batería
    if (s === 0 || s === 4) this._kick(t, boss ? 0.55 : 0.4);
    if (s === 2 || s === 6) this._brush(t, menu ? 0.07 : 0.12);
    if (!menu && hot > 0.25) this._hat(t, s % 2 ? 0.035 : 0.05);
    if (boss && s === 7 && b % 2 === 1) this._brush(t, 0.08);

    // Clarinete: melodía (en el menú solo suena la mitad del tiempo, más relajado)
    const n = mel[b][s];
    if (n && n > 0 && !(menu && Math.floor(barIdx / 8) % 2 === 1)) {
      let len = 1;
      while (s + len < 8 && mel[b][s + len] === -1) len++;
      const oct = !menu && hot > 0.7 ? 12 : 0;
      this._clarinet(hz(n + oct), t, eighth * len * 0.95, boss ? 0.075 : 0.065);
      // con mucha horda, una segunda voz una tercera por debajo
      if (!menu && hot > 0.5) this._clarinet(hz(n + oct - 3), t, eighth * len * 0.95, 0.03, "triangle");
    }
  }

  // ---------------------------------------------------------------- instrumentos
  _env(g, t, vol, attack, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  _tuba(f, t, dur, vol) {
    const ctx = this.sfx.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = "triangle";
    o2.type = "sawtooth";
    o.frequency.value = f;
    o2.frequency.value = f;
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(f * 6, t);
    lp.frequency.exponentialRampToValueAtTime(f * 2, t + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    o.connect(lp);
    o2.connect(g2).connect(lp);
    lp.connect(g).connect(this.bus);
    this._env(g, t, vol, 0.02, dur);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  _banjo(notes, t, vol) {
    const ctx = this.sfx.ctx;
    notes.forEach((m, i) => {
      const o = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      o.type = "square";
      o.frequency.value = hz(m);
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(3200, t);
      lp.frequency.exponentialRampToValueAtTime(600, t + 0.18);
      o.connect(lp).connect(g).connect(this.bus);
      const tt = t + i * 0.008; // rasgueo
      this._env(g, tt, vol, 0.003, 0.2);
      o.start(tt);
      o.stop(tt + 0.25);
    });
  }

  _clarinet(f, t, dur, vol, type = "square") {
    const ctx = this.sfx.ctx;
    const o = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const vib = ctx.createOscillator();
    const vibG = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f * 0.97, t); // entra un pelín desafinado y sube (portamento)
    o.frequency.exponentialRampToValueAtTime(f, t + 0.04);
    vib.frequency.value = 5.5;
    vibG.gain.setValueAtTime(0, t);
    vibG.gain.linearRampToValueAtTime(f * 0.012, t + Math.min(dur, 0.25));
    vib.connect(vibG).connect(o.frequency);
    lp.type = "lowpass";
    lp.frequency.value = Math.min(4000, f * 4);
    lp.Q.value = 2;
    o.connect(lp).connect(g).connect(this.bus);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.03);
    g.gain.setValueAtTime(vol, t + Math.max(0.04, dur - 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);
    o.start(t);
    vib.start(t);
    o.stop(t + dur + 0.08);
    vib.stop(t + dur + 0.08);
  }

  _kick(t, vol) {
    const ctx = this.sfx.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    o.connect(g).connect(this.bus);
    this._env(g, t, vol, 0.003, 0.16);
    o.start(t);
    o.stop(t + 0.2);
  }

  _noiseHit(t, vol, freq, q, dur) {
    const ctx = this.sfx.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.sfx.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    src.connect(f).connect(g).connect(this.bus);
    this._env(g, t, vol, 0.004, dur);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  _brush(t, vol) { this._noiseHit(t, vol, 2600, 0.7, 0.16); }
  _hat(t, vol) { this._noiseHit(t, vol, 8000, 1.2, 0.04); }

  /** "Wah wah wah waaah": el clásico trombón triste de los dibujos. */
  _sadTrombone(t) {
    const ctx = this.sfx.ctx;
    if (!this.enabled || this.sfx.muted) return;
    const notes = [[58, 0.32], [57, 0.32], [56, 0.32], [55, 1.1]];
    let tt = t;
    for (const [m, d] of notes) {
      const o = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      o.type = "sawtooth";
      o.frequency.value = hz(m);
      if (d > 1) {
        // vibrato de despedida
        const v = ctx.createOscillator();
        const vg = ctx.createGain();
        v.frequency.value = 6;
        vg.gain.value = hz(m) * 0.03;
        v.connect(vg).connect(o.frequency);
        v.start(tt);
        v.stop(tt + d + 0.1);
      }
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(500, tt);
      lp.frequency.linearRampToValueAtTime(1500, tt + 0.08); // el "wah" de la sordina
      lp.frequency.linearRampToValueAtTime(600, tt + d);
      o.connect(lp).connect(g).connect(this.bus);
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.exponentialRampToValueAtTime(0.16, tt + 0.05);
      g.gain.setValueAtTime(0.16, tt + d - 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + d);
      o.start(tt);
      o.stop(tt + d + 0.05);
      tt += d;
    }
  }
}
