// Every sound is synthesised. Nothing to download, nothing to go missing.
// If audio is unavailable the game simply plays silent.
import { clamp } from '../core/math.js';
import { Music } from './music.js';

export const mtof = m => 440 * 2 ** ((m - 69) / 12);

export class Audio {
  constructor() { this.ctx = null; this.ok = false; this.vol = { master: 0.9, music: 0.7, sfx: 0.85 }; this.voices = 0; this.last = {}; this.music = new Music(this); this.dead = false; }

  /** Must be called from a user gesture. Safe to call repeatedly. */
  unlock() {
    if (this.dead) return;
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { this.dead = true; return; }
      const c = (this.ctx = new AC({ latencyHint: 'interactive' }));
      const gain = (v, to) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
      this.limit = c.createDynamicsCompressor();
      Object.entries({ threshold: -14, knee: 12, ratio: 6, attack: 0.004, release: 0.22 }).forEach(([k, v]) => { this.limit[k].value = v; });
      this.limit.connect(c.destination);
      this.master = gain(this.vol.master, this.limit); this.musicBus = gain(this.vol.music, this.master); this.sfxBus = gain(this.vol.sfx, this.master);
      this.duck = gain(1, this.musicBus);
      const verb = c.createConvolver(); verb.buffer = this.hall(2.6);
      this.verbReturn = gain(0.8, this.master); verb.connect(this.verbReturn);
      this.sfxVerb = gain(0.32, verb); this.musicVerb = gain(0.42, verb);
      this.sfxBus.connect(this.sfxVerb); this.musicBus.connect(this.musicVerb);
      this.noiseBuf = this.makeNoise(2); this.strings = new Map();
      this.startBeds();
      this.ok = true;
      this.music.begin();
    } catch (e) { console.warn('Audio unavailable, continuing without it.', e); this.dead = true; this.ok = false; }
  }
  setVolume(k, v) { this.vol[k] = clamp(v, 0, 1); if (!this.ok) return; const n = { master: this.master, music: this.musicBus, sfx: this.sfxBus }[k]; n?.gain.setTargetAtTime(this.vol[k], this.ctx.currentTime, 0.04); }
  suspend() { if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {}); }
  get now() { return this.ctx.currentTime; }

  // ── Raw material ─────────────────────────────────────────────────────────
  makeNoise(s) { const c = this.ctx, b = c.createBuffer(1, c.sampleRate * s, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
  hall(s) {
    const c = this.ctx, n = Math.floor(c.sampleRate * s), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n, k = 0.75 - 0.62 * t; lp += ((Math.random() * 2 - 1) - lp) * k; d[i] = lp * (1 - t) ** 3.1 * (i < 400 ? i / 400 : 1); } }
    return b;
  }
  /** Karplus-Strong plucked gut string, rendered once per third and re-pitched. */
  string(midi) {
    const base = Math.round(midi / 4) * 4;
    if (!this.strings.has(base)) {
      const c = this.ctx, sr = c.sampleRate, f = mtof(base), N = sr / f, len = Math.floor(sr * 1.9), b = c.createBuffer(1, len, sr), d = b.getChannelData(0), n = Math.floor(N), frac = N - n, line = new Float32Array(n + 1);
      let lp = 0; for (let i = 0; i <= n; i++) { lp += ((Math.random() * 2 - 1) - lp) * 0.55; line[i] = lp - 0.6 * (i > n * 0.18 ? line[Math.floor(i - n * 0.18)] : 0); }
      let p = 0, prev = 0;
      for (let i = 0; i < len; i++) { const a = line[p], q = line[(p + 1) % (n + 1)], v = a * (1 - frac) + q * frac; line[p] = (v * 0.52 + prev * 0.48) * 0.9965; prev = v; d[i] = a; p = (p + 1) % (n + 1); }
      let m = 0.001; for (let i = 0; i < len; i++) m = Math.max(m, Math.abs(d[i])); for (let i = 0; i < len; i++) d[i] = (d[i] / m) * Math.min(1, (len - i) / 3000);
      this.strings.set(base, b);
    }
    return { buffer: this.strings.get(base), rate: 2 ** ((midi - base) / 12) };
  }

  // ── Voices ───────────────────────────────────────────────────────────────
  guard(n = 1) { if (!this.ok || this.ctx.state !== 'running' || this.voices > 70) return false; this.voices += n; return true; }
  free(node, n = 1) { node.onended = () => { this.voices -= n; node.disconnect(); }; }
  env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }

  pluck(midi, vel = 0.5, at = 0, bus = this.sfxBus, pan = 0) {
    if (!this.guard()) return;
    const c = this.ctx, t = Math.max(at, this.now), s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(), k = this.string(midi), p = c.createStereoPanner?.();
    s.buffer = k.buffer; s.playbackRate.value = k.rate; f.type = 'lowpass'; f.frequency.value = 1400 + vel * 5200; g.gain.value = vel;
    s.connect(f).connect(g); if (p) { p.pan.value = clamp(pan, -1, 1); g.connect(p).connect(bus); } else g.connect(bus);
    s.start(t); s.stop(t + 1.9); this.free(s);
  }
  /** Celesta: struck steel with a wooden knock. */
  bell(midi, vel = 0.4, at = 0, bus = this.sfxBus, long = 1.5) {
    if (!this.guard()) return;
    const c = this.ctx, t = Math.max(at, this.now), f = mtof(midi), o = c.createOscillator(), m = c.createOscillator(), mg = c.createGain(), g = c.createGain(), o2 = c.createOscillator(), g2 = c.createGain();
    o.frequency.value = f; m.frequency.value = f * 4.01; mg.gain.setValueAtTime(f * 1.6 * vel, t); mg.gain.exponentialRampToValueAtTime(1, t + 0.22); m.connect(mg).connect(o.frequency);
    this.env(g, t, 0.003, vel * 0.5, long); o2.frequency.value = f * 2.003; this.env(g2, t, 0.003, vel * 0.13, long * 0.5);
    o.connect(g).connect(bus); o2.connect(g2).connect(bus);
    [o, m, o2].forEach(x => { x.start(t); x.stop(t + long + 0.1); }); this.free(o);
  }
  pad(midis, dur, vel = 0.12, at = 0, bright = 900) {
    if (!this.guard(2)) return;
    const c = this.ctx, t = Math.max(at, this.now), g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.setValueAtTime(bright * 0.5, t); f.frequency.linearRampToValueAtTime(bright, t + dur * 0.45); f.frequency.linearRampToValueAtTime(bright * 0.45, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel, t + dur * 0.32); g.gain.setValueAtTime(vel, t + dur * 0.62); g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.12);
    f.connect(g).connect(this.duck);
    midis.forEach((m, i) => [-5, 5].forEach((det, j) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det + i; const v = c.createGain(); v.gain.value = 0.34 / midis.length; o.connect(v).connect(f); o.start(t); o.stop(t + dur * 1.15); if (!i && !j) this.free(o, 2); }));
  }
  tone(f0, f1, dur, vel, type = 'sine', at = 0, a = 0.004, bus = this.sfxBus) {
    if (!this.guard()) return;
    const c = this.ctx, t = Math.max(at, this.now), o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(Math.max(20, f0), t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); this.env(g, t, a, vel, dur);
    o.connect(g).connect(bus); o.start(t); o.stop(t + dur + a + 0.05); this.free(o);
  }
  hiss(f0, f1, dur, vel, { q = 1, type = 'bandpass', a = 0.004, at = 0, bus = this.sfxBus } = {}) {
    if (!this.guard()) return;
    const c = this.ctx, t = Math.max(at, this.now), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); this.env(g, t, a, vel, dur);
    s.connect(f).connect(g).connect(bus); s.start(t, Math.random()); s.stop(t + dur + a + 0.05); this.free(s);
  }

  // ── Continuous beds: flight, thread, nib ─────────────────────────────────
  startBeds() {
    const c = this.ctx, bed = (type, freq, q) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(this.sfxBus); s.start(); return { f, g }; };
    this.air = bed('bandpass', 500, 0.9); this.fire = bed('highpass', 3200, 0.4); this.nib = bed('bandpass', 3800, 2.2); this.gale = bed('lowpass', 420, 0.6);
    const g = c.createGain(), f = c.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 900; f.connect(g).connect(this.sfxBus);
    this.hum = { g, f, o: [1, 2.002, 3.01].map((k, i) => { const o = c.createOscillator(), v = c.createGain(); o.type = i ? 'sine' : 'triangle'; o.frequency.value = 110 * k; v.gain.value = [0.6, 0.3, 0.16][i]; o.connect(v).connect(f); o.start(); return { o, k }; }) };
  }
  beds(s) {
    if (!this.ok) return;
    const t = this.now, set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k), fast = clamp((s.speed - 300) / 700, 0, 1);
    set(this.air.g.gain, s.on ? 0.015 + 0.10 * fast * (s.wet ? 0.3 : 1) : 0); set(this.air.f.frequency, 320 + 1500 * fast);
    set(this.fire.g.gain, s.on ? 0.010 + 0.05 * s.nova : 0); set(this.gale.g.gain, s.gust * 0.22, 0.25);
    const root = mtof(this.music.root - 12 + (s.charge >= 1 ? 7 : 0));
    this.hum.o.forEach(x => set(x.o.frequency, root * x.k * (1 + s.charge * 0.012), 0.05)); set(this.hum.g.gain, s.hooked ? 0.05 + 0.09 * s.charge : 0, s.hooked ? 0.05 : 0.09); set(this.hum.f.frequency, 420 + 2100 * s.charge);
    const scratch = s.nib > 0 ? s.nib * (0.05 + 0.10 * Math.abs(Math.sin(t * 17) * Math.sin(t * 6.3))) : 0; set(this.nib.g.gain, scratch, 0.02); set(this.nib.f.frequency, 3000 + 1400 * Math.sin(t * 9), 0.03);
  }

  /** Named one-shots. Rate limited so nothing machine-guns. */
  play(name, o = {}) {
    if (!this.ok) return;
    const t = this.now, gap = GAPS[name] ?? 0.03;
    if (t - (this.last[name] ?? -9) < gap) return;
    this.last[name] = t;
    SOUNDS[name]?.(this, o, t);
  }
  dip(amount = 0.35, secs = 1) { if (!this.ok) return; const g = this.duck.gain, t = this.now; g.cancelScheduledValues(t); g.setTargetAtTime(amount, t, 0.03); g.setTargetAtTime(1, t + secs, 0.5); }
}

const GAPS = { fleck: 0.045, sizzle: 0.09, bounce: 0.06, move: 0.04, gild: 0.05, hook: 0.02 };
const R = () => Math.random();
const SOUNDS = {
  hook(a, o, t) { const m = a.music; a.pluck(m.degree(o.k ?? 0, 0), 0.62, t, a.sfxBus, o.pan); a.hiss(5200, 2400, 0.05, 0.10, { q: 2 }); },
  release(a, o, t) { a.pluck(a.music.degree(4, 0), 0.34, t, a.sfxBus, o.pan); a.hiss(700, 2300, 0.22, 0.10 + 0.08 * (o.charge || 0), { a: 0.03 }); },
  charged(a, o, t) { a.bell(a.music.degree(7, 1), 0.2, t, a.sfxBus, 0.6); a.bell(a.music.degree(9, 1), 0.16, t + 0.05, a.sfxBus, 0.6); },
  nova(a, o, t) { a.tone(140, 42, 0.5, 0.5); a.hiss(500, 6500, 0.55, 0.32, { q: 0.7, a: 0.02 }); a.hiss(7000, 900, 0.7, 0.10, { type: 'highpass' }); [0, 4, 7].forEach((d, i) => a.pluck(a.music.degree(d, 1), 0.4, t + i * 0.028)); },
  loop(a, o, t) { a.hiss(900, 4200, 0.30, 0.16, { a: 0.05 }); a.tone(90, 130, 0.22, 0.16); if (o.inked > 0.05) { a.hiss(6000, 1800, 0.9, 0.20, { type: 'highpass', a: 0.02 }); } },
  /** Each star is one note of that constellation's own song. */
  light(a, o, t) { const m = a.music, at = m.quantise(t + (o.delay || 0)), n = m.melodyNote(o.count - 1); a.bell(n + 12, 0.46, at, a.sfxBus, 2.2); a.pluck(n, 0.5, at); if (o.of > 1) a.bell(n + 19, 0.16 + 0.05 * o.order, at + 0.03, a.sfxBus, 1.4); },
  snuff(a, o, t) { a.tone(420, 95, 0.5, 0.20, 'triangle'); a.hiss(2600, 260, 0.6, 0.18, { a: 0.02 }); },
  gild(a, o, t) { [0, 1, 2].forEach(i => a.bell(a.music.degree([7, 9, 11][i], 1) + (R() < 0.5 ? 0 : 12), 0.13, t + i * 0.035, a.sfxBus, 0.7)); a.hiss(8200, 5200, 0.22, 0.09, { q: 3 }); },
  crack(a, o, t) { a.hiss(3600, 1500, 0.10, 0.34, { q: 4 }); a.tone(260, 120, 0.16, 0.22, 'triangle'); },
  fleck(a, o, t) { a.bell(a.music.degree(Math.floor(R() * 7), 2), 0.07, t, a.sfxBus, 0.35); },
  bounce(a, o, t) { a.tone(230, 130, 0.09, 0.20, 'triangle'); a.hiss(1900, 800, 0.06, 0.16, { q: 2 }); },
  sizzle(a) { a.hiss(5200 + R() * 2200, 2600, 0.28, 0.13, { type: 'highpass', a: 0.01 }); },
  douse(a) { a.tone(300, 80, 0.32, 0.24); a.hiss(1500, 220, 0.42, 0.24, { a: 0.01 }); },
  cut(a) { a.hiss(6200, 3400, 0.07, 0.22, { q: 5 }); a.tone(900, 420, 0.09, 0.10, 'square'); },
  hurt(a, o, t) { a.dip(0.25, 0.7); a.tone(170, 40, 0.55, 0.55); a.hiss(1400, 160, 0.5, 0.36, { a: 0.003 }); a.pluck(a.music.degree(0, -1) + 1, 0.8, t); a.pluck(a.music.degree(0, -1), 0.8, t + 0.02); },
  lost(a, o, t) { a.dip(0.05, 2.6); [7, 4, 3, 0].forEach((d, i) => a.pluck(a.music.degree(d, -1), 0.6 - i * 0.08, t + 0.15 + i * 0.26)); a.hiss(2400, 90, 1.9, 0.28, { a: 0.03, type: 'lowpass' }); },
  heal(a, o, t) { [0, 2, 4, 7].forEach((d, i) => a.bell(a.music.degree(d, 1), 0.24, t + i * 0.07, a.sfxBus, 1)); },
  hole(a, o, t) { a.tone(520, 70, 0.30, 0.30); a.tone(80, 640, 0.34, 0.22, 'sine', t + 0.10); a.hiss(300, 3000, 0.4, 0.2, { a: 0.1 }); },
  arrive(a, o, t) { if (o.kind === 'moth') for (let i = 0; i < 6; i++) a.hiss(700, 420, 0.035, 0.12, { at: t + i * 0.055 }); else a.tone(120, 210, 0.22, 0.13, 'sine', t, 0.05); },
  meteor(a, o, t) { a.hiss(6000, 700, 1.6, 0.14, { a: 0.4 }); for (let i = 0; i < 7; i++) a.bell(a.music.degree(14 - i, 1), 0.12, t + i * 0.075, a.sfxBus, 0.8); },
  wish(a, o, t) { a.dip(0.4, 1.2); for (let i = 0; i < 12; i++) a.bell(a.music.degree(i, 1), 0.20, t + i * 0.05, a.sfxBus, 1.3); a.pad([0, 2, 4].map(d => a.music.degree(d, 0)), 2, 0.2, t, 2200); },
  note(a, o, t) { [4, 7, 9, 7, 12].forEach((d, i) => a.bell(a.music.degree(d, 1), 0.26, t + i * 0.13, a.sfxBus, 1.4)); a.hiss(4200, 5200, 0.5, 0.05); },
  burrow(a) { a.hiss(500, 120, 0.9, 0.42, { a: 0.05, type: 'lowpass' }); a.tone(90, 44, 0.8, 0.35, 'triangle'); },
  emerge(a) { a.hiss(240, 1800, 0.5, 0.40, { a: 0.02 }); a.tone(60, 130, 0.4, 0.42, 'triangle'); },
  eye(a, o, t) { if (o.open) { a.tone(58, 92, 0.9, 0.5, 'triangle', t, 0.1); [0, 1, 6].forEach(d => a.pluck(a.music.root - 12 + d, 0.6, t)); } else { a.tone(130, 40, 0.5, 0.5); a.hiss(900, 120, 0.4, 0.3, { type: 'lowpass' }); } },
  wound(a, o, t) { a.dip(0.3, 0.8); a.tone(220, 34, 0.9, 0.6, 'triangle'); a.hiss(3000, 200, 0.9, 0.38); [0, 4, 7, 11].forEach((d, i) => a.bell(a.music.degree(d, 1), 0.3, t + 0.1 + i * 0.05)); },
  spit(a) { a.tone(180, 60, 0.3, 0.38); a.hiss(700, 200, 0.26, 0.3, { type: 'lowpass' }); },
  warn(a, o, t) { [0, 0.18, 0.36].forEach(d => a.tone(660, 640, 0.10, 0.14, 'triangle', t + d)); },
  lash(a) { a.hiss(3200, 160, 0.5, 0.42, { a: 0.004 }); a.tone(110, 38, 0.5, 0.45); },
  bossDown(a, o, t) { a.dip(0.1, 2.4); a.tone(120, 28, 2.2, 0.7); a.hiss(200, 7000, 1.6, 0.34, { a: 0.7 }); for (let i = 0; i < 16; i++) a.bell(a.music.degree(i, 0), 0.24, t + 0.5 + i * 0.06, a.sfxBus, 1.8); },
  phoenix(a, o, t) { a.dip(0.2, 1); a.hiss(300, 8000, 1, 0.34, { a: 0.1 }); [0, 2, 4, 7, 9, 12].forEach((d, i) => a.bell(a.music.degree(d, 1), 0.3, t + i * 0.05)); },
  gust(a) { a.hiss(260, 900, 1.8, 0.14, { a: 0.8 }); },
  won(a, o, t) { a.dip(0.12, 5.5); a.pad([0, 2, 4, 7].map(d => a.music.degree(d, 0)), 6, 0.34, t, 2600); a.tone(55, 55, 2.5, 0.3, 'sine', t, 0.3); },
  // Interface: paper, nib and wax.
  move(a, o, t) { a.hiss(3000, 2300, 0.03, 0.07, { q: 4 }); a.bell(a.music.degree(2 + Math.floor(R() * 3), 1), 0.05, t, a.sfxBus, 0.2); },
  press(a, o, t) { a.pluck(a.music.degree(0, 1), 0.34, t); a.pluck(a.music.degree(4, 1), 0.26, t + 0.05); a.hiss(1800, 900, 0.05, 0.12); },
  back(a, o, t) { a.pluck(a.music.degree(4, 0), 0.3, t); a.pluck(a.music.degree(0, 0), 0.26, t + 0.06); },
  deny(a, o, t) { a.pluck(a.music.degree(0, -1) + 1, 0.4, t); a.tone(140, 110, 0.12, 0.2, 'triangle'); },
  page(a, o, t) { a.hiss(500, 2600, 0.55, 0.24, { a: 0.22, q: 0.8 }); a.hiss(2600, 700, 0.5, 0.18, { a: 0.1, at: t + 0.42, q: 0.8 }); a.tone(95, 60, 0.16, 0.2, 'sine', t + 0.95); },
  seal(a, o, t) { a.tone(150, 70, 0.16, 0.5); a.hiss(900, 300, 0.09, 0.3, { type: 'lowpass' }); a.bell(a.music.degree([4, 7, 11][o.i || 0], 1), 0.3, t + 0.04, a.sfxBus, 1.6); },
};
