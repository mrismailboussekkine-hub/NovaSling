// An autopilot. It flies the title screen, proves every plate can be finished
// and soaks the simulation in long automated runs.
import { RULES } from './world.js';
import { TAU, wrapAngle } from '../core/math.js';

export class Bot {
  constructor(skill = 1) { this.skill = skill; this.input = { hold: false, aim: null, lean: null }; this.goal = null; this.think = 0; this.stuck = 0; this.pause = 0; }

  chooseGoal(w) {
    const e = w.ember, near = list => list.slice().sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0];
    const boss = w.boss;
    if (boss?.kind === 'eclipse' && boss.state === 'open') return boss.eye;
    if (boss?.kind === 'worm') {
      const vis = boss.segs.filter(s => !s.under);
      const hot = w.stars.filter(s => w.usable(s) && vis.some(v => Math.hypot(v.x - s.x, v.y - s.y) < 210));
      if (hot.length) return near(hot);
    }
    const well = w.foes.find(f => f.kind === 'well');
    if (well && w.litCount > 1) {
      const by = w.stars.filter(s => w.usable(s) && Math.hypot(s.x - well.x, s.y - well.y) < 230);
      if (by.length && this.stuck < 14) return near(by);
    }
    const dark = w.realStars.filter(s => !s.lit && w.usable(s));
    if (dark.length) {
      if (w.plate.lonely) { const friend = dark.filter(s => w.edges.some(([a, b]) => (a === s.id && w.stars[b]?.lit) || (b === s.id && w.stars[a]?.lit))); if (friend.length) return near(friend); }
      return near(dark);
    }
    return near(w.stars.filter(s => w.usable(s) && !s.meteor)) || null;
  }

  drive(w, dt) {
    const e = w.ember, inp = this.input;
    this.think -= dt; this.stuck += dt;
    if (this.think <= 0 || !this.goal || !w.usable(this.goal) || (this.goal.lit && !this.goal.eye && w.litCount < w.realStars.length)) { const g = this.chooseGoal(w); if (g !== this.goal) { this.goal = g; this.stuck = 0; } this.think = 0.4; }
    if (w.state === 'ready') { inp.hold = true; inp.aim = null; return inp; }
    if (this.pause > 0) { this.pause -= dt; inp.hold = false; return inp; }
    const g = this.goal;
    if (!g) { inp.hold = e.star ? e.hookTime < 1.6 : true; inp.aim = null; return inp; }
    const reach = RULES.reach * w.mods.reach + (g.minR || 0);
    if (e.star) {
      if (e.star === g && (g.eye || !g.lit || e.turns < 0.2)) { inp.hold = e.turns < 2.6; if (!inp.hold) this.pause = 0.25; return inp; }
      // Swing until the way out points at the goal.
      const to = Math.atan2(g.y - e.y, g.x - e.x), off = Math.abs(wrapAngle(to - Math.atan2(e.vy, e.vx))), d = Math.hypot(g.x - e.x, g.y - e.y);
      const good = d < reach * 0.9 ? 0.9 : Math.max(0.1, Math.atan2(170, d));
      inp.hold = !(off < good && e.turns > 0.08) && e.turns < 3;
      if (!inp.hold) this.pause = 0.05 + (1 - this.skill) * 0.2;
      return inp;
    }
    const d = Math.hypot(g.x - e.x, g.y - e.y), closing = (g.x - e.x) * e.vx + (g.y - e.y) * e.vy > 0;
    if (d < reach && (d < 190 + (g.minR || 0) || !closing)) { inp.aim = { x: g.x, y: g.y }; inp.hold = true; }
    else if (!closing || d > reach * 1.6) {
      // Heading the wrong way: borrow whichever star helps to turn round.
      inp.aim = null; inp.hold = !!w.target && (!closing || Math.abs(wrapAngle(Math.atan2(g.y - e.y, g.x - e.x) - Math.atan2(e.vy, e.vx))) > 0.5);
    } else inp.hold = false;
    return inp;
  }
}
