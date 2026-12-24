import { Game } from './game.js';
import { UI } from './ui/ui.js';

const canvas = document.getElementById('page'), root = document.getElementById('ui'), boot = document.getElementById('boot');
addEventListener('unhandledrejection', e => { console.warn('Unhandled promise', e.reason); e.preventDefault(); });

function begin() {
  try {
    const game = new Game(canvas, root);
    window.novasling = game;
    game.start().catch(e => { console.error(e); game.ui.fatal(e); }).finally(() => boot?.remove());
  } catch (e) {
    console.error(e); boot?.remove();
    UI.prototype.fatal.call({ root }, e);
  }
}
// Let the cover paint before the shaders compile. A hidden tab never gets an
// animation frame, so a timer stands in for it.
let begun = false; const once = () => { if (!begun) { begun = true; begin(); } };
requestAnimationFrame(() => setTimeout(once, 0)); setTimeout(once, 400);

// Installing and playing offline only make sense when served over http(s).
if (/^https?:$/.test(location.protocol) && document.querySelector('meta[name=novasling-app]')) {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: 'manifest.webmanifest' }));
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* offline play is optional */ }));
}
