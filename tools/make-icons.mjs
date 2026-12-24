// Draws the app icons with the game's own renderer: one star, one closed loop.
// Usage: node tools/make-icons.mjs
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';
import { serve } from './serve.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { server, url } = await serve(ROOT), browser = await launch({ width: 512, height: 512 });
try {
  const page = await browser.newPage({ width: 512, height: 512 });
  await page.goto(url + '/dev.html', 100);
  await page.until('window.novasling&&novasling.stage&&novasling.ui.screen', 20000);
  // A mark in the same gilded relief as the title: a star, and the stroke nearly closed round it.
  await page.eval(`(async()=>{
    const g=novasling,{bakeCreature}=await import('/src/render/relief.js'),W=1400,H=1400,arc=[],n=30;
    document.getElementById('ui').style.display='none'; g.save.data.settings.quality='ultra'; g.applySettings(); g.frame=()=>{};
    for(let i=0;i<=n;i++){ const t=i/n,a=-0.95+t*5.15; arc.push([Math.cos(a)*1.02,Math.sin(a)*1.02,0.012+0.085*Math.pow(t,0.8)]); }
    const ray=(a,l,w)=>({pts:[[0,0,w],[Math.cos(a)*l*0.45,Math.sin(a)*l*0.45,w*0.52],[Math.cos(a)*l,Math.sin(a)*l,0.006]]});
    const parts=[0,1,2,3].map(k=>ray(k*Math.PI/2+Math.PI/4,0.42,0.11)).concat([0,1,2,3].map(k=>ray(k*Math.PI/2,0.74,0.17)),[{pts:arc}]);
    g.renderer.setPage({id:'icon',w:W,h:H,seed:4},g.palette,'',[]); g.renderer.setRelief(bakeCreature({parts,lines:[],eyes:[]}));
    const end=arc[n],U=230; window.shoot=zoom=>{ g.fx.clear(); g.stage={kind:'blank',plate:{id:'icon',w:W,h:H},world:null,emberC:g.stage.emberC,chart:0.4,emboss:1.5,box:[W/2,H/2,U,0],beast:{solid:true,progress:1,alpha:1,lift:0.2,anim:'wave',amount:0}};
      g.candle={x:W/2+end[0]*U,y:H/2+end[1]*U}; Object.assign(g.cam,{x:W/2,y:H/2,zoom,roll:0}); const o=g.fx.draw.bind(g.fx); g.fx.draw=b=>{ b.style([1,.86,.62],1,0,0); b.glow?.(g.candle.x,g.candle.y,95); o(b); }; for(let i=0;i<4;i++) g.draw(1/60); g.fx.draw=o; };
    return 0 })()`);
  const save = async (file, size, zoom) => {
    await page.viewport(size, size); await sleep(200);
    await page.eval(`novasling.renderer.resize(true);shoot(${zoom} * ${size} / 512);0`);
    await page.shot(`${ROOT}/icons/${file}`);
  };
  // The maskable icon keeps its subject inside the safe zone.
  await save('icon-512.png', 512, 0.9); await save('icon-192.png', 192, 0.9); await save('icon-180.png', 180, 0.9); await save('icon-maskable-512.png', 512, 0.72);
  if (page.errors.length) throw new Error(page.errors[0]);
  console.log('icons written');
} finally { await browser.close(); server.close(); }
