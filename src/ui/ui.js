// All words and controls. Plain DOM over the page, typeset rather than boxed.
import { PLATES, BOOKS, roman } from '../data/plates.js';
import { CREATURES } from '../data/creatures.js';
import { SPARKS } from '../data/sparks.js';
import { HOURS } from '../data/longnight.js';
import { spline, TAU, clamp } from '../core/math.js';
import { HOLD_WORD } from '../core/input.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const STAR = '<svg viewBox="-10 -10 20 20" aria-hidden="true"><path d="M0-9.5 1.9-1.9 9.5 0 1.9 1.9 0 9.5-1.9 1.9-9.5 0-1.9-1.9Z"/></svg>';
const FLAME = '<svg viewBox="0 0 20 28" aria-hidden="true"><path d="M10 1c1 5 7.500 8.500 7.500 16A7.500 7.500 0 0 1 10 26.500 7.500 7.500 0 0 1 2.500 17c0-3 1.500-5 3-7 .5 2 1.500 3 2.500 3.500C8 9 8.500 5 10 1Z"/></svg>';
const WREN = '<svg viewBox="-48 -26 86 56" aria-hidden="true"><path d="M-30 4-22-10-6-17 8-22 18-20 22-12 32-9 21-6 16 6 4 15-10 15-22 9-30 4-44-14-40-2-27 6M-16-8-2-5 4 3-8 6-20 2M-4 15-6 25-12 27M4 14 5 25 11 27"/></svg>';
const PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3v14M14 3v14"/></svg>';
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class UI {
  constructor(root, game) {
    this.root = root; this.g = game; this.screen = null; this.stack = []; this.modal = false; this.cache = {}; this.timers = {};
    root.innerHTML = `<div id="hud" aria-hidden="true"><div class="tl"><div class="flames"></div><div class="flecks"><i></i></div></div><div class="tc"><div class="stars"></div></div><div class="tr"><span class="strokes"></span><button class="pause" data-do="pause" aria-label="Pause">${PAUSE}</button></div></div>
<div id="intro"></div><div id="hint" role="status" aria-live="polite"></div><div id="say"></div><div id="praise"></div><div id="letter" role="dialog" aria-label="A hidden note"></div><main id="screen"></main><div id="flash"></div><div id="toast" role="status" aria-live="polite"></div>`;
    this.el = Object.fromEntries(['hud', 'intro', 'hint', 'say', 'praise', 'letter', 'screen', 'flash', 'toast'].map(k => [k, root.querySelector('#' + k)]));
    this.h = { flames: root.querySelector('.flames'), flecks: root.querySelector('.flecks i'), stars: root.querySelector('.stars'), strokes: root.querySelector('.strokes') };
    root.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (!b || !root.contains(b)) return; this.g.audio.unlock(); this.act(b.dataset.do, b); });
    root.addEventListener('pointerover', e => { const b = e.target.closest('button,[role=button]'); if (b && b !== this.over && e.pointerType === 'mouse' && this.screen) { this.over = b; this.g.audio.play('move'); } });
    root.addEventListener('input', e => { const i = e.target.closest('[data-set]'); if (i) this.change(i); });
    root.addEventListener('focusin', e => { if (e.target.matches?.('button') && this.screen) e.target.scrollIntoView({ block: 'nearest', behavior: this.g.calm ? 'auto' : 'smooth' }); });
  }

  theme(p) { const r = document.documentElement, s = r.style, n = parseInt(p.page.slice(1), 16), q = parseInt(p.stain.slice(1), 16); s.setProperty('--text', p.text); s.setProperty('--leaf', p.accent); s.setProperty('--page', `${n >> 16} ${(n >> 8) & 255} ${n & 255}`); s.setProperty('--stain', p.pale ? '222 210 180' : `${(q >> 16) * 0.8} ${((q >> 8) & 255) * 0.8} ${(q & 255) * 0.8}`); r.classList.toggle('pale', !!p.pale); document.querySelector('meta[name=theme-color]')?.setAttribute('content', p.stain); }

  // ── Screens ──────────────────────────────────────────────────────────────
  show(name, push = false) {
    const make = SCREENS[name]; if (!make) return;
    if (push && this.screen) this.stack.push(this.screen); else if (!push) this.stack.length = 0;
    const el = this.el.screen; this.screen = name; el.className = `on s-${name}`; el.innerHTML = make(this.g, this); el.scrollTop = 0; this.over = null;
    [...el.querySelectorAll('[data-in]')].forEach((n, i) => n.style.setProperty('--i', i)); this.after(name); this.root.classList.add('menu');
    const f = el.querySelector('[data-first]') || el.querySelector('input,button:not([disabled])'); if (f && this.g.input.device !== 'touch') f.focus({ preventScroll: true });
  }
  hide() { this.stack.length = 0; this.screen = null; this.el.screen.className = ''; this.el.screen.innerHTML = ''; this.root.classList.remove('menu'); this.el.hud.classList.remove('on'); this.clearPlay(); if (document.activeElement && this.root.contains(document.activeElement)) document.activeElement.blur(); }
  back() {
    if (this.modal) { this.closeLetter(); return true; }
    if (!this.screen) return false;
    if (this.stack.length) { const prev = this.stack.pop(); this.g.audio.play('back'); const keep = this.stack.slice(); this.show(prev); this.stack = keep; return true; }
    if (['atlas', 'sky', 'sparks', 'settings', 'nightdoor', 'epilogue'].includes(this.screen)) { this.g.audio.play('back'); this.g.openTitle(); return true; }
    return this.screen !== 'pause';
  }
  after(name) {
    if (name === 'pause' || name === 'settings') this.el.hud.classList.remove('on');
    this.el.screen.querySelectorAll('canvas[data-beast]').forEach(c => drawMedal(c, c.dataset.beast, c.dataset.state));
    this.el.screen.querySelectorAll('canvas[data-sky]').forEach(c => drawSky(c, this.g.save.data.night.skies[+c.dataset.sky] || this.g.run?.sky));
    this.el.screen.querySelectorAll('canvas[data-now]').forEach(c => drawSky(c, this.g.run?.sky));
    if (name === 'result' && this.g.stage.result) ['woken', 'unsinged', 'few'].filter(k => this.g.stage.result[k]).forEach((_, i) => setTimeout(() => this.screen === 'result' && this.g.audio.play('seal', { i }), 350 + i * 260));
  }
  resized() { if (this.screen) this.after(this.screen); }

  act(what, el) {
    const g = this.g, [verb, arg] = what.split(':'); if (el?.getAttribute('aria-disabled') === 'true') { g.audio.play('deny'); return; }
    if (g.swap || (g.turn && g.turn.t < 0.4)) return;
    if (verb !== 'pause') g.audio.play(verb === 'back' ? 'back' : 'press');
    const S = g.set, set = () => { g.save.touch(); g.applySettings(); };
    switch (verb) {
      case 'plate': g.play(+arg); break;
      case 'continue': g.play(g.nextPlate()); break;
      case 'atlas': g.openBlank('atlas', BOOKS[Math.floor((g.lastPlate ?? g.nextPlate()) / 3)].id, g.stage.kind !== 'title'); break;
      case 'nightdoor': g.openBlank('nightdoor', 'lampblack'); break;
      case 'night': g.startNight(false); break;
      case 'daily': g.startNight(true); break;
      case 'resumenight': g.resumeNight(); break;
      case 'sky': g.openBlank('sky', 'lampblack'); break;
      case 'sparks': g.openBlank('sparks', 'cinnabar'); break;
      case 'settings': if (g.stage.kind === 'title') this.show('settings', true); else this.show('settings', this.screen === 'pause'); break;
      case 'title': g.openTitle(); break;
      case 'pause': g.pause(); break;
      case 'resume': g.resume(); break;
      case 'again': g.again(); break;
      case 'next': { const i = g.stage.plate.index + 1; if (i < PLATES.length) g.play(i); else g.openBlank('epilogue', 'dawn'); break; }
      case 'margin': g.pickNote(arg); break;
      case 'spark': g.save.data.spark = arg; g.save.now(); this.repaint(); break;
      case 'quality': S.quality = arg; g.perf = { ema: 16, slow: 0, good: 0 }; // measure afresh
        g.renderer.setDynamic(1); set(); this.repaint(); break;
      case 'flip': S[arg] = arg === 'calm' ? !g.calm : !S[arg]; set(); this.repaint(); break;
      case 'full': this.fullscreen(); break;
      case 'wipe': this.show('wipe', true); break;
      case 'wipeyes': g.save.wipe(); this.stack.length = 0; this.toast('A clean page. Your settings were kept.'); this.show('settings'); break;
      case 'letter': this.closeLetter(); break;
      case 'reread': this.letter(PLATES[+arg].note.text, true); break;
      case 'back': this.back(); break;
    }
  }
  repaint() { const id = document.activeElement?.dataset?.do, st = this.stack.slice(), top = this.el.screen.scrollTop; this.show(this.screen); this.stack = st; this.el.screen.classList.add('still'); this.el.screen.scrollTop = top; if (id) this.el.screen.querySelector(`[data-do="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); }
  change(i) { const k = i.dataset.set, g = this.g; g.set[k] = clamp(+i.value / 100, 0, 1); i.style.setProperty('--v', i.value + '%'); i.nextElementSibling.textContent = i.value; g.save.touch(); g.applySettings(); if (k === 'sfx' || k === 'master') g.audio.play('move'); if (k === 'shake') g.shake(0.6); }
  async fullscreen() { try { if (document.fullscreenElement) await document.exitFullscreen(); else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); else throw 0; } catch { this.toast('Full screen is not available here.'); } }

  // ── Keyboard and gamepad focus ───────────────────────────────────────────
  items() { const scope = this.modal ? this.el.letter : this.el.screen; return [...scope.querySelectorAll('button,input')].filter(e => e.offsetParent && !e.disabled); }
  nav(dx, dy) {
    const list = this.items(), cur = document.activeElement; if (!list.length) return;
    if (!list.includes(cur)) { (this.el.screen.querySelector('[data-first]') || list[0]).focus(); return; }
    if (cur.type === 'range' && dx) { cur.value = +cur.value + dx * 10; cur.dispatchEvent(new Event('input', { bubbles: true })); return; }
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2; let best = null, bs = Infinity;
    for (const e of list) { if (e === cur) continue; const b = e.getBoundingClientRect(), x = b.left + b.width / 2 - ax, y = b.top + b.height / 2 - ay, along = x * dx + y * dy, off = Math.abs(x * dy) + Math.abs(y * dx); if (along < 4) continue; const s = along + off * 2.2; if (s < bs) { bs = s; best = e; } }
    if (best) { best.focus({ preventScroll: true }); this.g.audio.play('move'); }
  }
  confirm() { const e = document.activeElement; if (e && this.items().includes(e)) e.click(); else this.items()[0]?.focus(); }
  focusPoint() { const e = document.activeElement; if (!e || !this.root.contains(e) || !e.getBoundingClientRect || e === document.body) return null; const b = e.getBoundingClientRect(); return b.width ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null; }
  device() { if (this.introFor) this.prompt(); if (this.screen && this.g.input.device !== 'touch' && !this.items().includes(document.activeElement)) this.el.screen.querySelector('[data-first]')?.focus({ preventScroll: true }); }

  // ── During play ──────────────────────────────────────────────────────────
  beginPlate(s) {
    this.cache = {}; this.clearPlay(); const p = s.plate, night = s.kind === 'hour';
    this.el.intro.innerHTML = `<div class="over">${night ? `The Long Night · ${HOURS[p.index]}` : `Plate ${p.number}`}</div><h2>${esc(p.name)}</h2><p>${esc(p.lesson)}</p><div class="prompt"></div>`; this.introFor = s; this.prompt();
    setTimeout(() => { if (this.introFor === s) { this.el.intro.className = 'on'; this.el.hud.classList.add('on'); } }, this.g.calm ? 60 : 480);
  }
  prompt() { const n = this.el.intro.querySelector('.prompt'), t = this.g.set.toggle, d = this.g.input.device; if (n) n.textContent = t ? { mouse: 'Click to catch a star. Click again to let go.', touch: 'Tap to catch a star. Tap again to let go.', keys: 'Space to catch a star. Space again to let go.', pad: 'Press to catch a star. Press again to let go.' }[d] : `${HOLD_WORD[d]} to catch a star`; }
  /** Flight may start before the title card has faded in, so the HUD is raised here too. */
  begun() { this.introFor = null; this.el.intro.className = 'off'; this.el.hud.classList.add('on'); }
  /** Closing a menu puts back what it covered: the HUD, or the title card if flight has not begun. */
  resumed(s) { if (s.world?.state === 'ready') this.beginPlate(s); else this.el.hud.classList.add('on'); }
  clearPlay() { this.introFor = null; this.el.intro.className = ''; this.el.hint.className = ''; this.el.say.className = ''; this.el.praise.innerHTML = ''; clearTimeout(this.timers.hint); clearTimeout(this.timers.say); }
  timed(k, text, secs) { const e = this.el[k]; clearTimeout(this.timers[k]); e.textContent = text; e.className = ''; void e.offsetWidth; e.className = 'on'; this.timers[k] = setTimeout(() => { e.className = 'off'; }, secs * 1000); }
  hint(t, secs = 4.5) { this.timed('hint', t, secs); }
  say(t, secs = 2) { this.timed('say', t, secs); }
  toast(t) { this.timed('toast', t, 5); }
  flash() { const e = this.el.flash; e.className = ''; void e.offsetWidth; e.className = 'on'; }
  pulse() { const e = this.h.flames; e.classList.remove('beat'); void e.offsetWidth; e.classList.add('beat'); }
  praise(e, cam, r, stars, foes) {
    if (this.el.praise.childElementCount > 3) return; const x = clamp((e.x - cam.x) * cam.zoom + r.cssW / 2, 90, r.cssW - 90), y = clamp((e.y - cam.y) * cam.zoom + r.cssH / 2, 90, r.cssH - 120), n = document.createElement('div'), W = ['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];
    n.textContent = stars > 1 ? `${W[stars] || stars} at once` : `${W[foes] || foes} gilded`; n.style.left = x + 'px'; n.style.top = y + 'px'; n.style.setProperty('--k', 1 + 0.12 * (stars || foes)); this.el.praise.append(n); setTimeout(() => n.remove(), 1700);
  }
  hud(w, s, g) {
    const c = this.cache, e = w.ember, h = this.h, put = (k, v, f) => { if (c[k] !== v) { c[k] = v; f(v); } };
    put('flames', `${e.flames}/${w.maxFlames}/${w.gentle}`, () => { h.flames.innerHTML = Array.from({ length: w.maxFlames }, (_, i) => `<b class="${i < e.flames ? '' : 'out'}">${FLAME}</b>`).join(''); h.flames.classList.toggle('last', e.flames === 1 && !w.gentle); });
    put('flecks', e.flames < w.maxFlames ? Math.round((w.flecks / 24) * 100) : -1, v => { h.flecks.style.width = Math.max(0, v) + '%'; h.flecks.parentNode.style.opacity = v < 0 ? 0 : 1; });
    const stars = w.realStars; put('stars', stars.map(q => (q.lit ? 1 : 0)).join(''), v => { h.stars.innerHTML = [...v].map(q => `<b class="${q === '1' ? 'lit' : ''}">${STAR}</b>`).join(''); });
    put('strokes', s.kind === 'hour' ? `${HOURS[s.plate.index]} · ${(g.run.score + w.score).toLocaleString('en')}` : `${count(w.strokes, 'stroke')} · few is ${s.plate.par}`, v => { h.strokes.textContent = v; });
  }
  letter(text, reread) {
    this.el.letter.innerHTML = `<div><i>${WREN}</i><p>${esc(text)}</p><button data-do="letter">${reread ? 'Close' : 'Keep it'}</button></div>`; this.modal = true; this.el.letter.className = 'on'; this.g.input.clear(); if (this.g.stage.world && !this.g.paused && !reread) this.g.paused = this.held = true;
    setTimeout(() => this.el.letter.querySelector('button')?.focus({ preventScroll: true }), 350);
  }
  closeLetter() { if (!this.modal) return; this.modal = false; this.el.letter.className = ''; this.g.audio.play('back'); this.g.input.clear(); if (this.held) { this.held = false; this.g.paused = false; this.g.last = 0; } document.activeElement?.blur?.(); }
  fatal(err) { this.root.innerHTML = `<main id="screen" class="on s-fatal fatal"><h2>The page will not open</h2><p>${esc(err?.message === 'NO_WEBGL2' ? 'NOVASLING draws with WebGL 2, which this browser does not offer or has switched off. An up to date Chrome, Edge, Firefox or Safari will run it. If yours is current, check that hardware acceleration is on.' : 'Something failed while drawing. Reloading usually helps. Your progress is kept.')}</p><button onclick="location.reload()">Try again</button></main>`; }
}

// ── Templates ───────────────────────────────────────────────────────────────
const item = (what, text, o = {}) => `<button data-do="${what}" ${o.first ? 'data-first' : ''} ${o.off ? 'aria-disabled="true"' : ''} class="${o.cls || 'link'}" data-in>${o.star === false ? '' : STAR}<span>${text}</span></button>`;
const seals = d => ['woken', 'unsinged', 'few'].map(k => `<b class="${d?.[k] ? 'got' : ''}">${STAR}</b>`).join('') + (d?.note ? `<b class="wren">${WREN}</b>` : '');
const head = (t, sub) => `<header data-in><h2>${t}</h2>${sub ? `<p>${sub}</p>` : ''}</header>`;

const TIPS = ['While a nova burns, nothing can touch you.', 'Gild enough blots and moths, and a lost flame comes back.', 'A wide circle, thrown early, catches what a tight one misses.', 'Ink puts out the line you draw. A nova burns straight through it.', 'Everything here can be circled. Nearly everything should be.', 'Gentle light, in the settings, keeps your flames from ever going out.'];

const SCREENS = {
  title(g) {
    const d = g.save.data, i = g.nextPlate(), any = Object.values(d.plates).some(p => p.woken), all = PLATES.every(p => d.plates[p.id]?.woken), night = !!d.plates.whale?.woken;
    return `<div class="cover"><p class="line" data-in>${any ? 'Hold to swing. Let go to fly. Close the ring.' : 'The night sky was a drawing. Someone spilled the ink.'}</p>
      ${all ? item('nightdoor', 'The Long Night', { first: 1, cls: 'lead' }) : item('continue', any ? `Plate ${roman(i + 1)} · ${PLATES[i].name}` : 'Begin', { first: 1, cls: 'lead' })}
      <nav>${any ? item('atlas', 'The Atlas') : ''}${all ? '' : item('nightdoor', 'The Long Night', { off: !night })}${any ? item('sky', 'Your Sky') + item('sparks', 'Sparks') : ''}${item('settings', 'Settings')}</nav></div>`;
  },
  atlas(g) {
    const d = g.save.data;
    return `${head('The Atlas', `${g.save.seals()} of 36 seals · ${g.save.notes()} of 12 wrens`)}<div class="books">${BOOKS.map(b => `<section data-in><h3>${b.title}</h3><div class="row">${b.plates.map(i => { const p = PLATES[i], s = d.plates[p.id], open = g.save.unlocked(i); return `<button class="plate ${s?.woken ? 'woken' : open ? 'open' : 'shut'}" data-do="plate:${i}" ${open ? '' : 'aria-disabled="true"'} ${i === (g.lastPlate ?? g.nextPlate()) ? 'data-first' : ''} aria-label="Plate ${p.number}, ${open ? p.name : 'not yet open'}"><canvas data-beast="${p.creature}" data-state="${s?.woken ? 'woken' : open ? 'open' : 'shut'}"></canvas><em>${p.number}</em><strong>${open ? p.name : '· · ·'}</strong><i class="seals">${seals(s)}</i></button>`; }).join('')}</div></section>`).join('')}</div><footer data-in>${item('back', 'Back')}</footer>`;
  },
  nightdoor(g) {
    const n = g.save.data.night, r = n.run, today = `${new Date().getFullYear()}-${new Date().getMonth() + 1}-${new Date().getDate()}`, d = n.daily?.day === today ? n.daily : null;
    return `${head('The Long Night', 'Twelve skies nobody has drawn yet, from dusk until dawn. Between hours, write yourself a note in the margin. Go out, and the night is over.')}<div class="doors">${r ? item('resumenight', `Go on from ${HOURS[r.hour]}`, { first: 1, cls: 'lead' }) : ''}${item('night', r ? 'Begin another' : 'Begin at dusk', { first: !r, cls: r ? 'link' : 'lead' })}${item('daily', d ? `Tonight’s sky · best ${d.score.toLocaleString('en')}` : 'Tonight’s sky')}<p class="fine" data-in>Tonight’s sky is the same for everyone, and changes at midnight. It is always flown as the Candle.</p></div>
      <dl data-in><div><dt>Best score</dt><dd>${n.bestScore.toLocaleString('en')}</dd></div><div><dt>Latest hour</dt><dd>${n.bestHour >= 12 ? 'Dawn' : n.runs && n.bestScore ? HOURS[n.bestHour] : '–'}</dd></div><div><dt>Dawns seen</dt><dd>${n.dawns}</dd></div></dl><footer data-in>${item('back', 'Back')}</footer>`;
  },
  sky(g) {
    const s = g.save.data.night.skies, notes = PLATES.filter(p => g.save.data.plates[p.id]?.note);
    return `${head('Your Sky', 'Every night you fly leaves a constellation. These are yours.')}${s.length ? `<div class="skies">${s.map((k, i) => `<figure data-in><canvas data-sky="${i}"></canvas><figcaption><strong>${esc(k.name)}</strong><span>${k.hour >= 12 ? 'Dawn' : HOURS[k.hour]} · ${k.score.toLocaleString('en')}</span></figcaption></figure>`).join('')}</div>` : `<p class="empty" data-in>Nothing here yet. The Long Night will fill it.</p>`}
      <section class="notes" data-in><h3>Found by candlelight</h3>${notes.length ? notes.map(p => `<button class="note" data-do="reread:${p.index}">${WREN}<span>Plate ${p.number}</span></button>`).join('') : '<p class="empty">Each plate hides a wren drawn in lemon juice. Bring the flame close to the paper and watch.</p>'}</section><footer data-in>${item('back', 'Back', { first: 1 })}</footer>`;
  },
  sparks(g) {
    const n = g.save.seals(), cur = g.spark.id;
    return `${head('Sparks', `Who carries the light. You hold ${count(n, 'seal')}.`)}<div class="sparks">${SPARKS.map(s => { const ok = n >= s.need; return `<button data-do="spark:${s.id}" class="spark ${cur === s.id ? 'cur' : ''}" ${ok ? '' : 'aria-disabled="true"'} ${cur === s.id ? 'data-first aria-pressed="true"' : 'aria-pressed="false"'} data-in style="--c:${s.color}"><i>${FLAME}</i><strong>${s.name}</strong><span>${ok ? s.line : `Wakes at ${s.need} seals.`}</span></button>`; }).join('')}</div><footer data-in>${item('back', 'Back')}</footer>`;
  },
  settings(g, ui) {
    const s = g.set, range = (k, t) => `<label class="set"><span>${t}</span><input type="range" min="0" max="100" step="5" value="${Math.round(s[k] * 100)}" data-set="${k}" style="--v:${Math.round(s[k] * 100)}%"><output>${Math.round(s[k] * 100)}</output></label>`, flip = (k, t, sub, on) => `<button class="set flip" data-do="flip:${k}" role="switch" aria-checked="${on}"><span>${t}<small>${sub}</small></span><b>${on ? 'On' : 'Off'}</b></button>`;
    return `${head('Settings')}<div class="sets" data-in><div>${range('master', 'Volume')}${range('music', 'Music')}${range('sfx', 'Sounds')}
      <div class="set"><span>Picture</span><div class="choices">${['auto', 'low', 'medium', 'high', 'ultra'].map(q => `<button data-do="quality:${q}" aria-pressed="${s.quality === q}">${q}</button>`).join('')}</div></div>${g.renderer.software ? '<p class="fine">Your browser is drawing without the graphics chip. For the full picture, open the browser’s settings, search for “graphics acceleration”, turn it on and restart the browser.</p>' : ''}${range('shake', 'Camera shake')}</div><div>
      ${flip('toggle', 'Tap to hold', 'Press once to catch a star, again to let go.', s.toggle)}${flip('gentle', 'Gentle light', 'Your flames never go out. Applies from the next plate.', s.gentle)}${flip('calm', 'Less motion', 'Fades in place of page turns, and a still camera.', g.calm)}${flip('haptics', 'Vibration', 'On phones and controllers that support it.', s.haptics)}
      <button class="set flip" data-do="full"><span>Full screen</span><b>${document.fullscreenElement ? 'Leave' : 'Enter'}</b></button>${ui.g.stage?.world && ui.g.paused ? '' : '<button class="set flip" data-do="wipe"><span>Erase progress</span><b>Erase</b></button>'}</div></div><footer data-in>${item('back', 'Back')}</footer>`;
  },
  wipe: g => `<div class="centre">${head('Erase everything?', `${count(g.save.seals(), 'seal')}, ${count(g.save.notes(), 'wren')} and ${count(g.save.data.night.skies.length, 'constellation')} will be gone. This cannot be undone.`)}<div class="doors">${item('back', 'Keep them', { first: 1, cls: 'lead' })}${item('wipeyes', 'Erase')}</div></div>`,
  pause: g => `<div class="centre">${head('Paused', g.stage.kind === 'hour' ? `${HOURS[g.stage.plate.index]} · ${esc(g.stage.plate.name)}` : `Plate ${g.stage.plate.number} · ${g.stage.plate.name}`)}<div class="doors">${item('resume', 'Go on', { first: 1, cls: 'lead' })}${g.stage.kind === 'plate' ? item('again', 'Start this plate again') : ''}${item('settings', 'Settings')}${item(g.stage.kind === 'hour' ? 'title' : 'atlas', g.stage.kind === 'hour' ? 'Leave the night' : 'Leave the plate')}</div>${g.stage.kind === 'hour' ? `<p class="fine" data-in>${g.stage.plate.index > 0 ? `You can come back to the start of ${HOURS[g.stage.plate.index]}.` : 'Nothing is kept until dusk is over.'}</p>` : `<p class="fine" data-in>${g.stage.plate.lesson}</p>`}</div>`,
  lost(g) {
    const w = g.stage.world, n = w.realStars.length, l = w.litCount;
    return `<div class="centre">${head('The light went out', `${l} of ${n} stars were burning on ${g.stage.plate.name.replace('The', 'the')}.`)}<div class="doors">${item('again', 'Strike another', { first: 1, cls: 'lead' })}${item('atlas', 'The Atlas')}</div><p class="fine" data-in>${g.stage.plate.boss ? 'A nova passes through anything. Save one for when the page turns against you.' : TIPS[Math.floor(Math.random() * TIPS.length)]}</p></div>`;
  },
  result(g) {
    const s = g.stage, p = s.plate, r = s.result, last = p.index === PLATES.length - 1, row = (k, t, sub) => `<li class="${r[k] ? 'got' : ''}">${STAR}<span>${t}<small>${sub}</small></span></li>`;
    return `<div class="foot"><header data-in><h2>${p.name}</h2><p>${last ? 'is awake, and so is the night.' : 'is awake.'}</p></header><ul class="earned" data-in>${row('woken', 'Woken', clock(r.time))}${row('unsinged', 'Unsinged', r.unsinged ? 'no flame lost' : `hit ${count(g.stage.world.hits, 'time')}`)}${row('few', 'Few strokes', `${r.strokes}, few is ${p.par}`)}</ul>
      ${r.unlocked.length ? `<p class="news" data-in>A new spark: the ${r.unlocked.map(k => k.name).join(' and the ')}.</p>` : p.index === 2 && !r.was.woken ? '<p class="news" data-in>The Long Night is open.</p>' : g.save.data.plates[p.id].note ? '' : '<p class="fine" data-in>A wren is still hidden on this plate.</p>'}
      <nav>${item('next', last ? 'Close the book' : `Plate ${roman(p.index + 2)}`, { first: 1, cls: 'lead' })}${item('again', 'Again')}${item('atlas', 'The Atlas')}</nav></div>`;
  },
  margin: g => `<div class="foot wide">${head(`${HOURS[g.run.hour + 1]}, soon`, 'Write one note in the margin.')}<div class="margins">${g.stage.offer.map((m, i) => `<button data-do="margin:${m.id}" ${i === 0 ? 'data-first' : ''} data-in><strong>${m.name}</strong><span>${m.text}</span>${g.run.notes[m.id] ? `<small>You have ${count(g.run.notes[m.id], 'of these', 'of these')}.</small>` : ''}</button>`).join('')}</div></div>`,
  night: g => nightEnd(g, `Out, at ${HOURS[g.run.hour]}`), dawn: g => nightEnd(g, 'Dawn'),
  epilogue: g => `<div class="centre">${head('The last page')}<div class="verse" data-in><p>Wren held the candle until it was quite short.</p><p>Then she took the old hand, put the pen in it, and said, tell me what comes next, and I will draw it.</p><p>The hare, he said. It always begins with the hare.</p></div><div class="doors">${item('nightdoor', 'The Long Night', { first: 1, cls: 'lead' })}${item('sky', 'Your Sky')}${item('title', 'Close')}</div><p class="fine" data-in>${count(g.save.seals(), 'seal')} of 36, ${count(g.save.notes(), 'wren')} of 12, ${count(g.save.data.stats.stars, 'star')} lit.</p></div>`,
};
function nightEnd(g, title) {
  const r = g.run, dawn = title === 'Dawn';
  return `<div class="centre">${head(title, `${dawn ? 'You carried it all the way.' : 'The page goes dark, but it keeps what you drew.'}${r.record && r.score ? ' Your best night yet.' : ''}`)}<figure class="mine" data-in><canvas data-now></canvas><figcaption><strong>${esc(r.sky.name)}</strong><span>a new constellation, and yours</span></figcaption></figure><dl data-in><div><dt>Score</dt><dd>${r.score.toLocaleString('en')}</dd></div><div><dt>Largest stroke</dt><dd>${count(r.bestStroke, 'star')}</dd></div><div><dt>Gilded</dt><dd>${r.gilded}</dd></div></dl><div class="doors">${item('again', 'Fly again', { first: 1, cls: 'lead' })}<nav>${item('sky', 'Your Sky')}${item('title', 'Close the book')}</nav></div></div>`;
}

// ── Small drawings ──────────────────────────────────────────────────────────
function prep(c) { const r = c.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2), w = Math.max(20, r.width), h = Math.max(20, r.height); c.width = w * d; c.height = h * d; const x = c.getContext('2d'); if (!x) return null; x.scale(d, d); x.lineCap = x.lineJoin = 'round'; return { x, w, h, css: getComputedStyle(document.documentElement) }; }
function star(x, px, py, r) { x.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, q = i % 2 ? r * 0.32 : r; x.lineTo(px + Math.cos(a) * q, py + Math.sin(a) * q); } x.closePath(); x.fill(); }

function bounds(C) { let a = [9, 9, -9, -9]; for (const q of C.parts) for (const v of spline(q.pts, !!q.blob, 6)) { const r = q.blob ? 0 : v[2]; a = [Math.min(a[0], v[0] - r), Math.min(a[1], v[1] - r), Math.max(a[2], v[0] + r), Math.max(a[3], v[1] + r)]; } return a; }
/** Woken plates show the creature as cut leaf; the rest only their stars. */
function drawMedal(c, id, state) {
  const p = prep(c), C = CREATURES[id]; if (!p || !C) return; const { x, w, h, css } = p, box = C.bounds ||= bounds(C), k = Math.min(w / (box[2] - box[0] + 0.12), h / (box[3] - box[1] + 0.12), w / 3.1), leaf = css.getPropertyValue('--leaf'), text = css.getPropertyValue('--text');
  x.translate(w / 2 - ((box[0] + box[2]) / 2) * k, h / 2 - ((box[1] + box[3]) / 2) * k); x.scale(k, k);
  if (state === 'woken') {
    x.fillStyle = leaf;
    for (const q of C.parts) {
      const s = spline(q.pts, !!q.blob, 6), draw = grow => { if (q.blob) { x.beginPath(); s.forEach(v => x.lineTo(v[0], v[1])); x.closePath(); x.fill(); if (grow) { x.lineWidth = 0.07; x.stroke(); } } else s.forEach((v, i) => { x.beginPath(); x.arc(v[0], v[1], v[2] + grow, 0, TAU); x.fill(); if (i) { x.lineWidth = Math.min(v[2], s[i - 1][2]) * 2 + grow * 2; x.beginPath(); x.moveTo(s[i - 1][0], s[i - 1][1]); x.lineTo(v[0], v[1]); x.stroke(); } }); };
      x.globalCompositeOperation = 'destination-out'; x.strokeStyle = '#000'; draw(0.026); x.globalCompositeOperation = 'source-over'; x.strokeStyle = leaf; draw(0);
    }
    x.globalCompositeOperation = 'destination-out'; x.lineWidth = 0.022; x.strokeStyle = '#000'; for (const l of C.lines) { x.beginPath(); spline(l, false, 6).forEach(q => x.lineTo(q[0], q[1])); x.stroke(); } for (const e of C.eyes) { x.beginPath(); x.arc(e[0], e[1], e[2] * 1.1, 0, TAU); x.fill(); } x.globalCompositeOperation = 'source-over';
  } else {
    x.globalAlpha = state === 'open' ? 0.95 : 0.34; x.strokeStyle = x.fillStyle = state === 'open' ? leaf : text; x.lineWidth = 0.02; x.setLineDash([0.06, 0.07]);
    if (state === 'open') for (const [a, b] of C.edges) { x.beginPath(); x.moveTo(...C.stars[a].slice(0, 2)); x.lineTo(...C.stars[b].slice(0, 2)); x.stroke(); }
    for (const s of C.stars) star(x, s[0], s[1], 0.06 + 0.035 * s[2]);
  }
}
function drawSky(c, k) {
  const p = prep(c); if (!p || !k) return; const { x, w, h, css } = p, leaf = css.getPropertyValue('--leaf'), xs = k.stars.map(s => s[0]), ys = k.stars.map(s => s[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), s = Math.min((w - 26) / Math.max(0.05, Math.max(...xs) - x0), (h - 26) / Math.max(0.05, Math.max(...ys) - y0)), ox = (w - (Math.max(...xs) - x0) * s) / 2, oy = (h - (Math.max(...ys) - y0) * s) / 2, at = q => [ox + (q[0] - x0) * s, oy + (q[1] - y0) * s];
  x.strokeStyle = x.fillStyle = leaf; x.lineWidth = 1; x.globalAlpha = 0.55; for (const [a, b] of k.edges) { x.beginPath(); x.moveTo(...at(k.stars[a])); x.lineTo(...at(k.stars[b])); x.stroke(); } x.globalAlpha = 1; for (const q of k.stars) star(x, ...at(q), 2.4 + 1.7 * q[2]);
}
