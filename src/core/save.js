// Progress. Two slots with checksums, written alternately, so a torn write or
// a corrupted slot costs at most one save. Every field is validated on load.
import { hashString, clamp, finite } from './math.js';

const KEYS = ['novasling.save.a', 'novasling.save.b'], VERSION = 1, IDS = ['hare', 'heron', 'whale', 'serpent', 'owl', 'stag', 'carp', 'ship', 'moth', 'fox', 'elephant', 'hand'];
const SPARK_IDS = ['candle', 'comet', 'lodestone', 'phoenix'];

export const defaults = () => ({
  plates: {}, spark: 'candle', seen: {}, finished: false,
  night: { bestScore: 0, bestHour: 0, dawns: 0, runs: 0, skies: [], run: null, daily: null },
  settings: { quality: 'auto', master: 0.9, music: 0.7, sfx: 0.85, shake: 1, toggle: false, gentle: false, haptics: true, calm: null },
  stats: { stars: 0, strokes: 0, gilded: 0, time: 0 },
});

const num = (v, lo, hi, d) => clamp(finite(typeof v === 'number' ? v : NaN, d), lo, hi);
const bool = (v, d = false) => (typeof v === 'boolean' ? v : d);
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const str = (v, n = 60) => (typeof v === 'string' ? v.replace(/[<>&"]/g, '').slice(0, n) : '');

/** Rebuild a save from untrusted data. Unknown or broken fields fall back. */
export function sanitize(raw) {
  const s = defaults(), r = obj(raw), set = obj(r.settings), n = obj(r.night), st = obj(r.stats);
  for (const id of IDS) { const p = obj(obj(r.plates)[id]); if (p.woken === true) s.plates[id] = { woken: true, unsinged: bool(p.unsinged), few: bool(p.few), note: bool(p.note), best: num(p.best, 0, 999, 0), time: num(p.time, 0, 36000, 0) }; else if (p.note === true) s.plates[id] = { woken: false, unsinged: false, few: false, note: true, best: 0, time: 0 }; }
  if (SPARK_IDS.includes(r.spark)) s.spark = r.spark;
  for (const k of Object.keys(obj(r.seen)).slice(0, 40)) if (r.seen[k] === true && /^[a-z]{1,16}$/.test(k)) s.seen[k] = true;
  s.finished = bool(r.finished);
  const S = s.settings;
  if (['auto', 'low', 'medium', 'high', 'ultra'].includes(set.quality)) S.quality = set.quality;
  for (const k of ['master', 'music', 'sfx', 'shake']) S[k] = num(set[k], 0, 1, S[k]);
  for (const k of ['toggle', 'gentle', 'haptics']) S[k] = bool(set[k], S[k]);
  S.calm = typeof set.calm === 'boolean' ? set.calm : null;
  Object.assign(s.night, { bestScore: Math.round(num(n.bestScore, 0, 1e9, 0)), bestHour: Math.round(num(n.bestHour, 0, 12, 0)), dawns: Math.round(num(n.dawns, 0, 1e6, 0)), runs: Math.round(num(n.runs, 0, 1e6, 0)) });
  if (Array.isArray(n.skies)) s.night.skies = n.skies.slice(0, 24).map(sky).filter(Boolean);
  s.night.run = nightRun(n.run);
  const d = obj(n.daily); if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(d.day)) s.night.daily = { day: d.day, score: Math.round(num(d.score, 0, 1e9, 0)), hour: Math.round(num(d.hour, 0, 12, 0)) };
  for (const k of ['stars', 'strokes', 'gilded', 'time']) s.stats[k] = num(st[k], 0, 1e9, 0);
  return s;
}
function sky(v) {
  v = obj(v);
  if (!Array.isArray(v.stars) || !Array.isArray(v.edges) || !str(v.name)) return null;
  const stars = v.stars.slice(0, 60).map(p => (Array.isArray(p) ? [num(p[0], 0, 1, 0.5), num(p[1], 0, 1, 0.5), num(p[2], 1, 3, 1)] : null)).filter(Boolean), n = stars.length;
  const edges = v.edges.slice(0, 80).filter(e => Array.isArray(e) && Number.isInteger(e[0]) && Number.isInteger(e[1]) && e[0] >= 0 && e[1] >= 0 && e[0] < n && e[1] < n).map(e => [e[0], e[1]]);
  return n > 1 ? { name: str(v.name), stars, edges, hour: Math.round(num(v.hour, 0, 12, 0)), score: Math.round(num(v.score, 0, 1e9, 0)), day: str(v.day, 12) } : null;
}
/** A night in progress. Only the choices are stored; the run is rebuilt from them. */
function nightRun(v) {
  v = obj(v);
  if (!Number.isFinite(v.seed) || !SPARK_IDS.includes(v.spark) || !(v.hour >= 1 && v.hour < 12) || !Array.isArray(v.picks)) return null;
  return { seed: v.seed >>> 0, spark: v.spark, hour: Math.floor(v.hour), picks: v.picks.slice(0, 12).filter(p => typeof p === 'string').map(p => str(p, 16)), score: Math.round(num(v.score, 0, 1e9, 0)), flames: Math.round(num(v.flames, 1, 12, 1)), flecks: Math.round(num(v.flecks, 0, 99, 0)), strokes: Math.round(num(v.strokes, 0, 1e6, 0)), gilded: Math.round(num(v.gilded, 0, 1e6, 0)), bestStroke: Math.round(num(v.bestStroke, 0, 20, 0)), daily: bool(v.daily), gentle: bool(v.gentle) };
}

function unwrap(text) {
  try { const w = JSON.parse(text); if (w?.v !== VERSION || typeof w.body !== 'string' || hashString(w.body) !== w.sum) return null; return { n: finite(w.n, 0), data: JSON.parse(w.body) }; } catch { return null; }
}

export class Save {
  constructor(store) {
    this.store = store === undefined ? probe() : store; this.n = 0; this.persistent = !!this.store; this.recovered = false; this.dirty = false;
    let best = null, broken = 0;
    for (const k of KEYS) { let text = null; try { text = this.store?.getItem(k) ?? null; } catch { /* unreadable storage */ } if (text === null) continue; const w = unwrap(text); if (!w) { broken++; try { this.store.setItem('novasling.save.damaged', text); } catch { /* no room to keep it */ } } else if (!best || w.n > best.n) best = w; }
    this.recovered = broken > 0 && !!best; this.lost = broken > 0 && !best; this.fresh = !best; this.n = best ? best.n : 0; this.data = sanitize(best?.data);
  }
  /** Mark changed; `flush` writes at a calm moment. */
  touch() { this.dirty = true; }
  flush() {
    if (!this.dirty) return true;
    this.dirty = false;
    if (!this.store) return false;
    try { const body = JSON.stringify(this.data), key = KEYS[(this.n + 1) % 2], text = JSON.stringify({ v: VERSION, n: this.n + 1, sum: hashString(body), body }); this.store.setItem(key, text); if (this.store.getItem(key) !== text) throw new Error('write did not stick'); this.n++; return true; }
    catch (e) { console.warn('Could not save progress', e); this.persistent = false; return false; }
  }
  now() { this.touch(); return this.flush(); }
  wipe() { const keep = this.data.settings; this.data = defaults(); this.data.settings = keep; this.touch(); this.flush(); this.touch(); this.flush(); }
  seals() { return Object.values(this.data.plates).reduce((s, p) => s + (p.woken ? 1 : 0) + (p.unsinged ? 1 : 0) + (p.few ? 1 : 0), 0); }
  notes() { return Object.values(this.data.plates).filter(p => p.note).length; }
  unlocked(i) { return i === 0 || !!this.data.plates[IDS[i - 1]]?.woken; }
}

function probe() { try { const s = window.localStorage, k = '__novasling'; s.setItem(k, '1'); s.removeItem(k); return s; } catch { return null; } }
