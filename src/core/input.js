// One verb, every device: hold and release. Mouse and touch may also point at
// a star; keys and sticks may lean towards one.
const HOLD_KEYS = new Set(['Space', 'KeyZ', 'KeyX', 'ShiftLeft', 'ShiftRight', 'KeyJ']);
const LEAN = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };

export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse'; this.toggle = false; this.latched = false;
    this.keys = new Set(); this.pointers = new Map(); this.pointer = { x: innerWidth / 2, y: innerHeight / 2, live: false }; this.padHold = false; this.padLean = null; this.padPrev = []; this.navWait = 0; this.pads = 0;
    this.playing = () => false; this.on = { pause() {}, nav() {}, confirm() {}, back() {}, device() {}, any() {} };
    this.bind();
  }
  use(d) { if (d !== this.device) { this.device = d; this.on.device(d); } }
  bind() {
    const c = this.canvas, opt = { passive: false };
    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.on.any();
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) { this.use('keys'); if (e.code === 'Escape') e.preventDefault(); this.on.pause(e.code); } return; }
      if (!this.playing()) { if (LEAN[e.code] && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) { e.preventDefault(); this.use('keys'); this.on.nav(...LEAN[e.code]); } else if (LEAN[e.code] && e.code.startsWith('Arrow') && LEAN[e.code][1]) { e.preventDefault(); this.on.nav(...LEAN[e.code]); } return; }
      if (HOLD_KEYS.has(e.code) || LEAN[e.code] || e.code === 'Enter') { e.preventDefault(); this.use('keys'); if (!e.repeat) { this.keys.add(e.code); if (HOLD_KEYS.has(e.code) || e.code === 'Enter') this.press(); } }
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    c.addEventListener('pointerdown', e => {
      this.on.any(); this.use(e.pointerType === 'mouse' ? 'mouse' : 'touch'); if (e.pointerType === 'mouse' && e.button === 2) return;
      e.preventDefault(); this.point(e); this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { c.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } if (this.playing()) this.press();
    }, opt);
    c.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.use('mouse'); this.point(e); } else if (this.pointers.has(e.pointerId)) this.point(e); }, opt);
    const up = e => this.pointers.delete(e.pointerId);
    addEventListener('pointerup', up); addEventListener('pointercancel', up); c.addEventListener('lostpointercapture', up);
    c.addEventListener('contextmenu', e => e.preventDefault());
    for (const t of ['touchstart', 'touchmove', 'gesturestart']) c.addEventListener(t, e => e.preventDefault(), opt);
    addEventListener('blur', () => this.clear()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
  }
  point(e) { this.pointer.x = e.clientX; this.pointer.y = e.clientY; this.pointer.live = true; }
  /** `tap` remembers a press that came and went between two frames. */
  press() { this.tap = true; if (this.toggle) this.latched = !this.latched; }
  clear() { this.keys.clear(); this.pointers.clear(); this.padHold = false; this.latched = false; this.tap = false; }

  poll(dt) {
    this.navWait = Math.max(0, this.navWait - dt);
    let list = []; try { list = navigator.getGamepads ? [...navigator.getGamepads()].filter(p => p && p.connected) : []; } catch { /* blocked by policy */ }
    this.pads = list.length;
    let hold = false, lx = 0, ly = 0; const now = [];
    for (const p of list) {
      p.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.4) now[i] = true; });
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0; if (Math.hypot(ax, ay) > 0.4) { lx = ax; ly = ay; }
    }
    // Any face button or trigger holds, so every layout works.
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) if (now[i]) hold = true;
    if (now[12]) ly = -1; if (now[13]) ly = 1; if (now[14]) lx = -1; if (now[15]) lx = 1;
    const hit = i => now[i] && !this.padPrev[i];
    if (now.some(Boolean) || lx || ly) { this.use('pad'); this.on.any(); }
    if (this.playing()) { if (hold && !this.padHold) this.press(); if (hit(9) || hit(8)) this.on.pause('pad'); }
    else { if (hit(0)) this.on.confirm(); if (hit(1)) this.on.back(); if (hit(9)) this.on.pause('pad'); const m = Math.hypot(lx, ly); if (m > 0.5) { if (!this.navWait) { this.navWait = 0.2; Math.abs(lx) > Math.abs(ly) ? this.on.nav(Math.sign(lx), 0) : this.on.nav(0, Math.sign(ly)); } } else this.navWait = 0; }
    this.padHold = hold; this.padLean = Math.hypot(lx, ly) > 0.4 ? { x: lx, y: ly } : null; this.padPrev = now;
  }

  /** What the simulation needs this frame. `toWorld` maps screen to plate. */
  read(toWorld) {
    const tap = this.tap; this.tap = false;
    const down = tap || [...this.keys].some(k => HOLD_KEYS.has(k) || k === 'Enter') || this.pointers.size > 0 || this.padHold;
    let x = 0, y = 0; for (const k of this.keys) if (LEAN[k]) { x += LEAN[k][0]; y += LEAN[k][1]; }
    const l = Math.hypot(x, y), lean = this.padLean || (l ? { x: x / l, y: y / l } : null), pointing = this.pointer.live && (this.device === 'mouse' || (this.device === 'touch' && (tap || this.pointers.size > 0)));
    return { hold: this.toggle ? this.latched : down, aim: pointing && !lean ? toWorld(this.pointer.x, this.pointer.y) : null, lean };
  }
}
export const HOLD_WORD = { mouse: 'Hold the mouse button', touch: 'Press and hold', keys: 'Hold Space', pad: 'Hold any button' };
