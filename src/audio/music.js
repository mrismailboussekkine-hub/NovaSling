// A small generative ensemble: gut strings, celesta, bowed pad, bass.
// The score follows the plate's mode and thickens with the danger on the page.
import { clamp } from '../core/math.js';

export const SCALES = { dorian: [0, 2, 3, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11], phrygian: [0, 1, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11] };
// Chords are scale degrees of the bass; each lasts one bar.
const PROGRESSIONS = { dorian: [0, 3, 6, 4], lydian: [0, 1, 4, 5], phrygian: [0, 1, 5, 6], major: [0, 4, 5, 3] };
const PATTERNS = [[0, 4, 7, 9, 7, 4, 2, 4], [0, 2, 4, 7, 4, 2, 7, 4], [0, 7, 4, 9, 7, 4, 11, 7], [0, 4, 2, 7, 4, 9, 7, 4]];

export class Music {
  constructor(audio) { this.a = audio; this.root = 50; this.scale = 'dorian'; this.bpm = 84; this.melody = [0, 2, 4, 7]; this.level = 0; this.want = 0; this.step = 0; this.next = 0; this.timer = 0; this.mood = 'menu'; this.on = false; this.rest = 0; }

  begin() { if (this.on) return; this.on = true; this.next = this.a.now + 0.15; this.timer = setInterval(() => { try { this.pump(); } catch (e) { console.warn('Music stopped', e); clearInterval(this.timer); this.on = false; } }, 60); }
  /** Settle into a plate's key. Takes effect on the next bar. */
  setKey(scale, root, melody, mood) { this.queued = { scale: SCALES[scale] ? scale : 'dorian', root, melody, mood }; if (!this.on) this.take(); }
  take() { const q = this.queued; if (!q) return; this.queued = null; this.scale = q.scale; this.root = q.root; if (q.melody) this.melody = q.melody; this.mood = q.mood || 'play'; this.bpm = { menu: 72, play: 92, boss: 112, night: 98 }[this.mood] || 90; }
  setLevel(v) { this.want = clamp(v, 0, 1); }

  /** Scale degree to MIDI, any octave. */
  degree(d, oct = 0) { const s = SCALES[this.scale], n = s.length; return this.root + 12 * (oct + Math.floor(d / n)) + s[((d % n) + n) % n]; }
  /** Melodies are written in semitones above the root. */
  melodyNote(i) { const m = this.melody; return this.root + 12 + m[((i % m.length) + m.length) % m.length]; }
  get tick() { return 60 / this.bpm / 2; }
  /** Nudge a time on to the next half-step of the pulse, never far enough to feel late. */
  quantise(t) { if (!this.on) return t; const g = this.tick / 2, off = (((this.next - t) % g) + g) % g; return off < 0.085 ? t + off : t; }

  pump() {
    const a = this.a;
    if (!a.ok || a.ctx.state !== 'running') { this.next = a.ok ? a.now + 0.1 : 0; return; }
    if (this.next < a.now - 0.3) this.next = a.now + 0.05;
    while (this.next < a.now + 0.16) { this.play(this.next); this.next += this.tick; this.step++; }
  }

  play(t) {
    const a = this.a, s = this.step % 8, bar = Math.floor(this.step / 8), bus = a.duck;
    if (s === 0) { this.take(); this.level += (this.want - this.level) * 0.5; }
    const L = this.level, chord = PROGRESSIONS[this.scale][bar % 4], barLen = this.tick * 8, swing = s % 2 ? this.tick * 0.06 : 0, hush = this.mood === 'menu';
    if (s === 0) {
      a.pad([this.degree(chord, -1), this.degree(chord + 2, 0), this.degree(chord + 4, 0), ...(L > 0.55 ? [this.degree(chord + 8, 0)] : [])], barLen, 0.15 + 0.07 * L, t, 620 + 1500 * L);
      a.tone(440 * 2 ** ((this.degree(chord, -2) - 69) / 12), 440 * 2 ** ((this.degree(chord, -2) - 69) / 12), barLen * 0.8, 0.20 + 0.08 * L, 'sine', t, 0.05, bus);
    }
    // Lute: sparse in menus and calm water, running when things get busy.
    const pat = PATTERNS[Math.floor(bar / 4) % PATTERNS.length], dense = hush ? 0.42 : 0.5 + L * 0.5;
    const strong = s % 4 === 0 || (s % 2 === 0 && dense > 0.45) || dense > 0.78;
    if (strong && (s === 0 || Math.random() < 0.9)) a.pluck(this.degree(chord + pat[s], 0), (s % 4 === 0 ? 0.26 : 0.17) + 0.07 * L, t + swing, bus, s % 2 ? 0.35 : -0.35);
    // Fragments of the constellation's own tune drift through, so it is familiar when it wakes.
    if (bar % 8 >= 6 && s % 2 === 0 && L < 0.8) { const i = (bar % 8 - 6) * 4 + s / 2; if (i < this.melody.length) a.bell(this.root + 24 + this.melody[i], 0.085, t, bus, 1.8); }
    if (L > 0.5 && s % 2 === 0) a.pluck(this.degree(s === 4 ? chord + 4 : chord, -1), 0.22 + 0.10 * L, t, bus);
    if (this.mood === 'boss') { if (s % 2 === 0) a.tone(82, 44, 0.16, s === 0 ? 0.42 : 0.22, 'sine', t, 0.003, bus); if (s === 3 || s === 7) a.hiss(2400, 1600, 0.05, 0.08, { at: t, bus }); }
    else if (L > 0.7 && (s === 0 || s === 5)) a.tone(74, 46, 0.15, 0.20, 'sine', t, 0.003, bus);
  }
}
