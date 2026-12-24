// The finished build, in a real browser, played the way people play it.
//   BROWSER=chrome|edge PART=0/3 node --test tests/browser.test.mjs
import { test as add, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { cpSync } from 'node:fs';
import { launch, sleep } from '../tools/cdp.mjs';
import { serve } from '../tools/serve.mjs';
import { build } from '../tools/build.mjs';

const [part, parts] = (process.env.PART || '0/1').split('/').map(Number), only = process.env.ONLY && new RegExp(process.env.ONLY);
let browser, dir, count = 0; const servers = [];
const test = (name, fn) => { if (count++ % parts === part && (!only || only.test(name))) add(name, { timeout: 90000 }, fn); };
const NOISE = /ERR_|favicon|Failed to load resource/;

/** Runs in the page: an autopilot that plays through the real input events. */
const DRIVER = `(() => {
  const real = navigator.getGamepads?.bind(navigator); let padHold = false, padOn = false;
  navigator.getGamepads = () => padOn ? [{ connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === window.padButton || (i === 0 && padHold), value: 0 })) }] : (real ? real() : []);
  window.pad = on => { padOn = on; };
  window.drive = (kind, speed = 3) => {
    const g = novasling, c = document.getElementById('page'), Bot = window.BotClass; let bot = new Bot(1), world = null, down = false, live = true; padOn = kind === 'pad';
    const set = (hold, aim) => {
      const at = aim ? { x: (aim.x - g.cam.x) * g.cam.zoom + g.renderer.cssW / 2, y: (aim.y - g.cam.y) * g.cam.zoom + g.renderer.cssH / 2 } : { x: 5, y: 5 };
      const pe = (t, el) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, pointerType: kind, clientX: at.x, clientY: at.y, movementX: 9, button: 0 }));
      if (kind === 'mouse' || kind === 'touch') { if (hold !== down) pe(hold ? 'pointerdown' : 'pointerup', hold ? c : window); else pe('pointermove', c); }
      else if (kind === 'keys') { if (hold !== down) window.dispatchEvent(new KeyboardEvent(hold ? 'keydown' : 'keyup', { code: 'Space', bubbles: true, cancelable: true })); }
      else padHold = hold;
      down = hold;
    };
    const tick = () => {
      if (!live) return;
      for (let i = 0; i < speed; i++) {
        if (g.ui.modal) { if (down) set(false); g.ui.closeLetter(); }
        const w = g.playing && g.stage.world; if (!w || g.turn || g.swap || (w.state !== 'play' && w.state !== 'ready')) { if (down) set(false); if (i) break; continue; }
        if (w !== world) { world = w; bot = new Bot(1); if (down) set(false); }
        const d = bot.drive(w, 1 / 60); set(d.hold, d.aim); if (i) { g.input.poll(1 / 60); g.update(1 / 60); }
      }
      requestAnimationFrame(tick);
    };
    tick(); return () => { live = false; if (down) set(false); padOn = false; };
  };
})();`;

const HUD = '(()=>{const h=document.querySelector("#hud");return +getComputedStyle(h).opacity>.9&&h.querySelectorAll(".flames b").length>0&&h.querySelectorAll(".stars b").length>0})()';
const FILL = `(n=12)=>{const k=["hare","heron","whale","serpent","owl","stag","carp","ship","moth","fox","elephant","hand"];novasling.save.data.plates=Object.fromEntries(k.slice(0,n).map(k=>[k,{woken:true,unsinged:true,few:true,note:true,best:6,time:40}]));novasling.save.now();novasling.openTitle();}`;

async function open({ width = 1280, height = 720, dpr = 1, mobile = false, before: inject = '', calm = true, quality = 'low', plates = 0, url } = {}) {
  let at = url; if (!at) { const s = await serve(dir); servers.push(s.server); at = s.url + '/'; }
  const page = await browser.newPage({ width, height, dpr, mobile });
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: inject + DRIVER }); page.at = at;
  page.boot = async (wait = true) => { await page.goto(at, 100); if (!wait) return; await page.until('window.novasling&&novasling.stage&&novasling.ui.screen==="title"', 25000); await page.eval(`window.BotClass=novasling.stage.bot.constructor;novasling.set.calm=${calm};novasling.set.quality='${quality}';novasling.applySettings();0`); };
  page.clean = () => { const bad = page.errors.filter(e => !NOISE.test(e)); assert.deepEqual(bad, []); };
  page.hit = async sel => {
    // Menus rise into place. Click once the button has stopped moving, as a person would.
    await page.until(`(async()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;const a=e.getBoundingClientRect();await new Promise(r=>setTimeout(r,50));const b=e.getBoundingClientRect();return b.width>0&&Math.abs(a.top-b.top)+Math.abs(a.left-b.left)<.3&&!(e.closest('[data-in]')||e).getAnimations().some(q=>q.playState==='running')})()`, 6000).catch(() => {});
    const r = await page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;return {x,y,top:e.contains(document.elementFromPoint(x,y))}})()`); assert.ok(r, `${sel} exists`); assert.ok(r.top, `${sel} can be clicked`); if (mobile) { await page.touch('touchStart', [[r.x, r.y]]); await page.touch('touchEnd', []); } else await page.click(r.x, r.y); };
  page.screen = (name, t = 9000) => page.until(`novasling.ui.screen===${JSON.stringify(name)}&&!novasling.swap&&!(novasling.turn&&novasling.turn.t<.5)`, t);
  page.ready = () => page.until('novasling.playing&&novasling.stage.world.state==="ready"&&!novasling.turn&&!novasling.swap', 12000);
  await page.boot(); if (plates) { await page.eval(`(${FILL})(${plates});0`); await page.screen('title'); } return page;
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'novasling-site-')); build({ out: dir, quiet: true });
  cpSync(fileURLToPath(new URL('../icons', import.meta.url)), join(dir, 'icons'), { recursive: true });
  browser = await launch({ browser: process.env.BROWSER || 'chrome' });
});
after(async () => { await browser?.close(); servers.forEach(s => { s.closeAllConnections?.(); s.close(); }); if (dir) rmSync(dir, { recursive: true, force: true }); });

test('opens straight from the file system', async () => { const p = await open({ url: pathToFileURL(join(dir, 'index.html')).href }); assert.equal(await p.eval('document.title'), 'NOVASLING'); assert.equal(await p.eval('!!document.getElementById("boot")'), false); p.clean(); await p.close(); });

test('every menu opens, and every way back works', async () => {
  const p = await open(); await p.eval(`(${FILL})()`); await p.screen('title');
  for (const name of ['atlas', 'sky', 'sparks', 'settings', 'nightdoor']) { await p.hit(`[data-do="${name}"]`); await p.screen(name); assert.ok(await p.eval('document.querySelector("#screen").innerText.trim().length>10')); await (name === 'sky' ? p.press('Escape') : p.hit('#screen [data-do="back"]')); await p.screen('title'); }
  await p.hit('[data-do="settings"]'); await p.screen('settings');
  for (const q of ['low', 'medium', 'high', 'ultra']) { await p.hit(`[data-do="quality:${q}"]`); await sleep(120); assert.equal(await p.eval('novasling.renderer.quality'), q); }
  for (const k of ['toggle', 'gentle', 'haptics']) { const was = await p.eval(`!!novasling.set.${k}`); await p.hit(`[data-do="flip:${k}"]`); assert.equal(await p.eval(`!!novasling.set.${k}`), !was); }
  await p.hit('[data-do="wipe"]'); await p.screen('wipe'); await p.hit('#screen [data-do="back"]'); await p.screen('settings'); assert.equal(await p.eval('novasling.save.seals()'), 36);
  await p.hit('[data-do="wipe"]'); await p.screen('wipe'); await p.hit('[data-do="wipeyes"]'); await sleep(200); assert.equal(await p.eval('novasling.save.seals()'), 0);
  p.clean(); await p.close();
});

test('menus work with the keyboard alone, and settings survive a reload', async () => {
  const p = await open(); for (let i = 0; i < 6 && !(await p.eval('document.activeElement?.dataset.do==="settings"')); i++) await p.press(i ? 'ArrowRight' : 'ArrowDown');
  await p.press('Enter'); await p.screen('settings'); assert.equal(await p.eval('document.activeElement.dataset.set'), 'master'); await p.press('ArrowDown'); assert.equal(await p.eval('document.activeElement.dataset.set'), 'music');
  await p.eval('const i=document.activeElement;i.value=30;i.dispatchEvent(new Event("input",{bubbles:true}));0'); await p.press('Escape'); await p.screen('title'); await p.eval('novasling.save.flush();0'); await p.boot(); assert.equal(await p.eval('novasling.set.music'), 0.3); p.clean(); await p.close();
});

test('a controller can drive the menus', async () => {
  const p = await open(); await p.eval('pad(true);window.padButton=13;0'); await sleep(120); await p.eval('window.padButton=-1;0'); await sleep(60);
  await p.eval(`document.querySelector('[data-do="settings"]').focus();window.padButton=0;0`); await p.screen('settings'); assert.equal(await p.eval('novasling.input.device'), 'pad'); await p.eval('window.padButton=-1;0'); await sleep(80); await p.eval('window.padButton=1;0'); await p.screen('title'); p.clean(); await p.close();
});

for (const [kind, opts] of [['mouse', { calm: false }], ['touch', { width: 390, height: 844, dpr: 2, mobile: true }], ['keys', {}], ['pad', { width: 844, height: 390 }]]) test(`plate I from first press to seal, by ${kind}`, async () => {
  const p = await open(opts); await p.eval('novasling.set.gentle=true;0'); await p.hit('[data-do="continue"]'); await p.ready();
  // One true press through the browser's own input pipeline first.
  if (kind === 'mouse') { await p.mouse('mouseMoved', 640, 360); await p.mouse('mousePressed', 640, 360); await p.until('novasling.stage.world.strokes>0', 9000); await p.mouse('mouseReleased', 640, 360); await p.until('!novasling.stage.world.ember.star', 2000); }
  if (kind === 'touch') { await p.touch('touchStart', [[195, 420]]); await p.until('novasling.stage.world.strokes>0', 9000); await p.touch('touchEnd', []); await p.until('!novasling.stage.world.ember.star', 2000); }
  if (kind === 'keys') { await p.key('keyDown', 'Space', ' '); await p.until('novasling.stage.world.strokes>0', 9000); await p.key('keyUp', 'Space', ' '); await p.until('!novasling.stage.world.ember.star', 2000); }
  await p.eval(`window.stop=drive('${kind}');0`); await p.until('novasling.stage.world.state==="won"', 40000); await p.screen('result', 15000);
  assert.equal(await p.eval('novasling.input.device'), kind); assert.ok(await p.eval('novasling.save.data.plates.hare.woken')); assert.ok(await p.eval('novasling.save.seals()>=1'));
  await p.eval('stop();0'); if (kind === 'pad') { await p.eval('pad(true);document.querySelector("[data-first]").focus();window.padButton=0;0'); } else if (kind === 'keys') { await p.eval('document.querySelector("[data-first]").focus();0'); await p.press('Enter'); } else await p.hit('[data-do="next"]');
  await p.until('novasling.stage.plate.id==="heron"', 9000); await p.eval('window.padButton=-1;0'); p.clean(); await p.close();
});

test('tap to hold, pause, resume, losing focus, starting over, and leaving', async () => {
  const p = await open(); await p.eval('novasling.set.toggle=true;novasling.applySettings();novasling.play(0);0'); await p.ready();
  await p.click(640, 360); await p.until('!!novasling.stage.world.ember.star', 3000); await sleep(150); assert.ok(await p.eval('!!novasling.stage.world.ember.star'), 'still held after the button is up'); await p.click(640, 360); await p.until('!novasling.stage.world.ember.star', 3000);
  await p.press('Escape'); await p.screen('pause'); const t = await p.eval('novasling.stage.world.time'); await sleep(250); assert.equal(await p.eval('novasling.stage.world.time'), t, 'time stands still'); await p.press('Escape'); await p.until('novasling.playing'); await p.until(HUD, 2000); await sleep(150); assert.ok(await p.eval('novasling.stage.world.time') > t);
  await p.hit('.pause'); await p.screen('pause'); await p.hit('[data-do="settings"]'); await p.screen('settings'); await p.press('Escape'); await p.screen('pause'); await p.hit('[data-do="resume"]'); await p.until('novasling.playing');
  await p.eval('window.dispatchEvent(new Event("blur"));0'); await p.screen('pause'); await p.hit('[data-do="again"]'); await p.until('novasling.playing&&novasling.stage.world.time===0', 9000); await p.ready(); await p.until('document.querySelector("#intro").className==="on"', 2000); await p.press('Escape'); await p.screen('pause'); await p.press('Escape'); await p.until('novasling.playing&&document.querySelector("#intro").className==="on"', 2000); await p.eval('novasling.stage.world.state="play";0'); await p.press('KeyP'); await p.screen('pause'); await p.hit('[data-do="atlas"]'); await p.screen('atlas'); p.clean(); await p.close();
});

test('without a graphics chip the game draws the light way, and stays playable', async () => {
  const soft = await launch({ browser: process.env.BROWSER || 'chrome', args: ['--disable-gpu'] });
  try {
    const p = await soft.newPage({ width: 1280, height: 720 }); await p.goto(pathToFileURL(join(dir, 'index.html')).href, 100);
    await p.until('window.novasling&&novasling.ui.screen==="title"', 25000); assert.equal(await p.eval('novasling.renderer.software'), true, 'this browser should be drawing on the processor');
    assert.match(await p.eval('document.querySelector("#toast").textContent'), /graphics chip/);
    // Asking for more must not bring back two frames a second.
    await p.eval('novasling.save.data.settings.quality="ultra";novasling.save.data.settings.calm=false;novasling.applySettings();0'); assert.equal(await p.eval('novasling.renderer.quality'), 'lite');
    await p.eval('novasling.play(0);0'); await p.until('novasling.turn', 9000); await p.until('novasling.playing&&novasling.stage.world.state==="ready"&&!novasling.turn&&!novasling.swap', 12000);
    await p.eval('document.getElementById("page").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true,pointerId:3,pointerType:"mouse",clientX:600,clientY:300}));0');
    await p.until('novasling.stage.world.litCount>0', 15000); await sleep(1500);
    const fps = await p.eval('new Promise(r=>{let n=0;const t=performance.now(),f=()=>{n++;performance.now()-t<2000?requestAnimationFrame(f):r(n/2)};requestAnimationFrame(f)})');
    assert.ok(fps > 10, `only ${fps} frames a second`); // about 60 on an idle dual-core laptop, but tests share the machine. It used to be 2
    assert.ok(await p.eval('(()=>{const r=novasling.renderer,g=r.gl,a=new Uint8Array(4*r.W*r.H);novasling.draw(0.016);g.readPixels(0,0,r.W,r.H,g.RGBA,g.UNSIGNED_BYTE,a);let lo=255,hi=0;for(let i=0;i<a.length;i+=4){lo=Math.min(lo,a[i]);hi=Math.max(hi,a[i])}return hi-lo>120})()'), 'the page is blank');
    assert.deepEqual(p.errors, []);
  } finally { await soft.close(); }
});

test('auto picture reacts to very slow frames, and leaves a 30-frame battery saver alone', async () => {
  const p = await open({ quality: 'auto' }), feed = (ms, secs) => p.eval(`(()=>{const g=novasling,f=g.watchSpeed;g.perf={ema:16,slow:0,good:0};const t=g.turn;g.turn=null;for(let i=0;i<${secs}*1000/${ms};i++)Game_watch.call(g,${ms}/1000);g.turn=t;return g.renderer.quality+' '+g.renderer.dynamic.toFixed(2)})()`);
  await p.eval('window.Game_watch=Object.getPrototypeOf(novasling).watchSpeed;novasling.watchSpeed=()=>{};0');
  const reset = () => p.eval('novasling.renderer.setQuality("high");novasling.renderer.setDynamic(1);0');
  await reset(); assert.equal(await feed(16.7, 20), 'high 1.00', 'smooth play must not cost quality');
  await reset(); assert.equal(await feed(33.3, 20), 'high 1.00', 'a capped browser must get its picture back');
  await reset(); assert.match(await feed(400, 3), /^lite/, 'very slow frames must be acted on within seconds');
  await p.eval('novasling.set.master=0.4;novasling.applySettings();0'); assert.equal(await p.eval('novasling.renderer.quality'), 'lite', 'changing the volume must not undo it');
  await p.eval('novasling.draw(0.016);0'); await reset(); await p.eval('novasling.draw(0.016);0'); p.clean(); await p.close();
});

test('flames and stars show, however early the first press', async () => {
  for (const calm of [true, false]) {
    const p = await open({ calm }); await p.eval(`(()=>{novasling.play(0);const go=()=>{const w=novasling.stage.world;if(novasling.stage.kind==='plate'&&w.state==='ready'&&!novasling.turn&&!novasling.swap){document.getElementById('page').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:3,pointerType:'mouse',clientX:600,clientY:300}))}else requestAnimationFrame(go)};go();return 0})()`);
    await p.until('novasling.stage.kind==="plate"&&novasling.stage.world.state==="play"', 9000); await p.until(HUD, 2500); p.clean(); await p.close();
  }
});

test('going out, and striking another', async () => {
  const p = await open({ plates: 3 }); await p.eval('novasling.play(1);0'); await p.ready(); await p.eval('const w=novasling.stage.world;w.state="play";w.gentle=false;w.ember.flames=1;w.ember.safe=0;w.hurt({kind:"moth"});0'); await p.screen('lost', 6000); await p.hit('[data-do="again"]'); await p.ready(); assert.equal(await p.eval('novasling.stage.world.ember.flames'), 3); p.clean(); await p.close();
});

test('the long night: an hour, a note in the margin, a reload, and the end', async () => {
  const p = await open(); await p.eval(`(${FILL})();novasling.set.gentle=true;0`); await p.screen('title'); await p.hit('[data-do="nightdoor"]'); await p.screen('nightdoor'); await p.hit('[data-do="night"]'); await p.ready();
  await p.eval(`window.stop=drive('mouse',5);0`); await p.screen('margin', 45000); await p.eval('stop();0'); assert.equal(await p.eval('document.querySelectorAll("[data-do^=margin]").length'), 3); await p.hit('[data-do^="margin:"]'); await p.until('novasling.stage.kind==="hour"&&novasling.stage.plate.index===1', 12000); await p.ready();
  await p.eval('novasling.save.flush();0'); await p.boot(); assert.equal(await p.eval('novasling.save.data.night.run.hour'), 1); await p.hit('[data-do="nightdoor"]'); await p.screen('nightdoor'); await p.hit('[data-do="resumenight"]'); await p.ready(); assert.equal(await p.eval('novasling.run.picks.length'), 1);
  await p.eval('const w=novasling.stage.world;w.state="play";w.gentle=false;w.mods.phoenix=0;w.ember.flames=1;w.ember.safe=0;w.hurt({kind:"moth"});0'); await p.screen('night', 8000); assert.equal(await p.eval('novasling.save.data.night.skies.length'), 1); assert.equal(await p.eval('novasling.save.data.night.run'), null); await p.hit('[data-do="sky"]'); await p.screen('sky'); p.clean(); await p.close();
});

test('every plate starts, runs and draws', async () => {
  const p = await open({ plates: 12 }); await p.eval('novasling.set.gentle=true;0');
  for (let i = 0; i < 12; i++) { await p.eval(`novasling.play(${i});0`); await p.until(`novasling.stage.plate.index===${i}&&novasling.stage.kind==='plate'&&!novasling.turn&&!novasling.swap`); if (!i) await p.eval(`window.stop=drive('mouse',6);0`); await p.until('novasling.stage.world.time>6', 9000).catch(async () => assert.fail(`plate ${i + 1} stalled: ` + await p.eval('(()=>{const g=novasling,w=g.stage.world;return JSON.stringify({state:w.state,t:w.time,screen:g.ui.screen,paused:g.paused,modal:g.ui.modal,turn:!!g.turn,swap:!!g.swap,fade:g.fade,target:!!w.target,star:!!w.ember.star,need:w.needRelease,x:w.ember.x,y:w.ember.y})})()'))); const lit = await p.eval(`(()=>{const g=novasling,gl=g.renderer.gl;g.draw(1/60);const a=new Uint8Array(4*64);let m=0;for(let k=1;k<8;k++){gl.readPixels(gl.drawingBufferWidth*k/8|0,gl.drawingBufferHeight/2|0,8,8,gl.RGBA,gl.UNSIGNED_BYTE,a);m=Math.max(m,...a.filter((_,j)=>j%4<3))}return m+gl.getError()*1e6})()`); assert.ok(lit > 8 && lit < 1000, `plate ${i + 1} draws something (${lit})`); }
  p.clean(); await p.close();
});

test('a damaged save is noticed, explained and survived', async () => {
  const p = await open(); await p.eval(`(${FILL})(5);novasling.save.now();0`); await p.eval(`const a=JSON.parse(localStorage['novasling.save.a']).n,b=JSON.parse(localStorage['novasling.save.b']).n,k=a>b?'a':'b';localStorage['novasling.save.'+k]=localStorage['novasling.save.'+k].slice(0,40);novasling.save.now=novasling.save.flush=()=>0;0`);
  await p.boot(); assert.equal(await p.eval('novasling.save.seals()'), 15); assert.match(await p.eval('document.querySelector("#toast").textContent'), /damaged/);
  await p.eval(`localStorage['novasling.save.a']='}{';localStorage['novasling.save.b']='';novasling.save.now=novasling.save.flush=()=>0;0`); await p.boot(); assert.equal(await p.eval('novasling.save.seals()'), 0); assert.match(await p.eval('document.querySelector("#toast").textContent'), /clean page/); p.clean(); await p.close();
});

test('runs without storage, without sound, and says so plainly without WebGL 2', async () => {
  const p = await open({ before: `Object.defineProperty(window,'localStorage',{get(){throw new DOMException('denied','SecurityError')}});delete window.AudioContext;delete window.webkitAudioContext;` }); await p.eval('novasling.play(0);0'); await p.ready(); await p.click(600, 300); await p.until('novasling.stage.world.state==="play"'); assert.ok(await p.eval('novasling.audio.dead')); p.clean(); await p.close();
  const s = await serve(dir); servers.push(s.server); const q = await browser.newPage(); await q.send('Page.addScriptToEvaluateOnNewDocument', { source: `const f=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return t==='webgl2'?null:f.call(this,t,...a)};` }); await q.goto(s.url, 100); await q.until('/WebGL 2/i.test(document.body?.innerText||"")', 25000); await q.close();
});

test('the graphics card may vanish and return', async () => {
  const p = await open({ plates: 3 }); await p.eval('novasling.play(2);0'); await p.ready(); await p.click(600, 300); await p.until('novasling.stage.world.state==="play"');
  for (let i = 0; i < 2; i++) { await p.eval('window.lose=novasling.renderer.gl.getExtension("WEBGL_lose_context")||window.lose;lose.loseContext();0'); await sleep(400); assert.equal(await p.eval('novasling.ui.screen'), 'pause'); await p.eval('lose.restoreContext();0'); await p.until('!novasling.renderer.gl.isContextLost()'); await sleep(900); await p.eval('novasling.resume();0'); await sleep(250); }
  const lit = await p.eval('(()=>{const g=novasling,gl=g.renderer.gl;g.draw(1/60);const a=new Uint8Array(4);let m=0;for(let k=1;k<40;k++){gl.readPixels(gl.drawingBufferWidth*k/40|0,gl.drawingBufferHeight/2|0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,a);m=Math.max(m,a[0],a[1],a[2])}return m})()'); assert.ok(lit > 20, `the page is drawn again (${lit})`); p.clean(); await p.close();
});

test('any window size, turned any way, at any density', async () => {
  const p = await open({ calm: false, plates: 12, quality: 'high' }); const sizes = [[320, 480, 2], [568, 320, 3], [768, 1024, 2], [1024, 768, 1], [2560, 1080, 1], [300, 900, 1], [1366, 768, 1.25], [844, 390, 3], [3840, 2160, 1], [200, 200, 1]];
  for (const scene of ['novasling.openTitle()', 'novasling.play(4)']) { await p.eval(scene + ';0'); await sleep(900); for (const [w, h, d] of sizes) { await p.viewport(w, h, d, w < 900); await sleep(140); const r = await p.eval('({w:novasling.renderer.cssW,h:novasling.renderer.cssH,px:novasling.canvas.width*novasling.canvas.height,sx:document.documentElement.scrollWidth-innerWidth})'); assert.equal(r.w, w); assert.equal(r.h, h); assert.ok(r.px > 1000 && r.px < 9e6, `${r.px} pixels at ${w}×${h}`); assert.ok(r.sx <= 0, `no sideways scroll at ${w}×${h}`); } }
  p.clean(); await p.close();
});

test('a frame that throws does not end the game', async () => {
  const p = await open(); await p.eval('novasling.play(0);0'); await p.ready(); await p.eval('const w=novasling.stage.world,f=w.step;let n=0;w.step=function(...a){if(n++<2)throw new Error("test tear");return f.apply(this,a)};0'); await sleep(400); assert.equal(await p.eval('novasling.stage.kind'), 'plate', 'two bad frames are shrugged off');
  await p.eval('novasling.stage.world.step=()=>{throw new Error("test tear")};0'); await p.screen('title'); assert.match(await p.eval('document.querySelector("#toast").textContent'), /safe/); await sleep(400); await p.eval('novasling.play(0);0'); await p.ready(); assert.ok(p.errors.every(e => /test tear/.test(e))); await p.close();
});

test('sound plays, does not clip, and stops when asked', async () => {
  const p = await open({ plates: 12 }); await p.click(4, 4); await p.eval(`(async()=>{const a=novasling.audio;a.unlock();await a.ctx.resume();const n=window.meter=a.ctx.createAnalyser();n.fftSize=32768;a.limit.connect(n);window.listen=async ms=>{let peak=0,sum=0,k=0;const b=new Float32Array(32768),t=performance.now();while(performance.now()-t<ms){await new Promise(r=>setTimeout(r,300));n.getFloatTimeDomainData(b);for(const v of b){peak=Math.max(peak,Math.abs(v));sum+=v*v;k++}}return {peak,rms:Math.sqrt(sum/k)}};novasling.set.gentle=true;novasling.play(5);return 0})()`);
  await p.ready(); await p.eval(`window.stop=drive('mouse',1);0`); const loud = await p.eval('listen(6000)'); assert.ok(loud.rms > 0.004, `audible (${loud.rms})`); assert.ok(loud.peak < 1, `no clipping (${loud.peak})`);
  await p.eval('stop();novasling.audio.setVolume("master",0);0'); await sleep(1500); const quiet = await p.eval('listen(900)'); assert.ok(quiet.rms < loud.rms / 8, `quiet at zero (${quiet.rms})`); p.clean(); await p.close();
});

test('a long sitting does not grow', async () => {
  const p = await open(); await p.eval(`(${FILL})();novasling.set.gentle=true;0`); await p.send('HeapProfiler.enable'); const heap = async () => { await p.send('HeapProfiler.collectGarbage'); await sleep(60); return (await p.send('Runtime.getHeapUsage')).usedSize / 1048576; }, dom = () => p.eval('document.querySelectorAll("*").length');
  const round = async () => { for (let i = 0; i < 12; i += 1) { await p.eval(`novasling.play(${i});0`); await p.until(`novasling.stage.plate.index===${i}&&!novasling.swap`); await p.eval(`(async()=>{const g=novasling,w=g.stage.world,b=new BotClass(1);g.stage.bot=b;for(let k=0;k<700;k++){g.update(1/60);if(k%140===0){g.draw(1/60);await 0}}return 0})()`); } await p.eval('novasling.openTitle();0'); await p.screen('title'); };
  await round(); const a = await heap(), d = await dom(); await round(); await round(); const b = await heap(); assert.ok(b - a < 6, `heap went from ${a.toFixed(1)} to ${b.toFixed(1)} MB`); assert.ok(Math.abs(await dom() - d) < 40); p.clean(); await p.close();
});

test('installs, and plays with the network gone', async () => {
  const p = await open(); await p.until('navigator.serviceWorker.ready.then(()=>true)'); await p.until('caches.keys().then(async k=>k.length===1&&(await (await caches.open(k[0])).keys()).length>=5)', 9000); const m = JSON.parse(readFileSync(join(dir, 'manifest.webmanifest'), 'utf8')); assert.ok(m.icons.length >= 3 && m.name && m.start_url);
  const s = servers[servers.length - 1]; s.closeAllConnections?.(); await new Promise(r => s.close(r)); await p.boot(); await p.eval('novasling.play(0);0'); await p.ready(); p.clean(); await p.close();
});
