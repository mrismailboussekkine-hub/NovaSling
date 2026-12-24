// Packs the game into one self-contained index.html (code, styles and font
// inline, so it also runs by double-clicking the file) and writes the files
// that make it installable. No dependencies. Usage: node tools/build.mjs
import { readFileSync, writeFileSync, existsSync, statSync, cpSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), SRC = join(ROOT, 'src');
const read = p => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const IMPORT = /^import\s+(?:\*\s+as\s+(\w+)|\{([^}]*)\})\s+from\s+'([^']+)';?[ \t]*$/gm;

/** Walk the imports depth first, so every module follows what it needs. */
export function bundle(entry) {
  const order = [], state = new Map(), wanted = new Map();
  const visit = (file, from) => {
    if (state.get(file) === 'done') return;
    if (state.get(file) === 'open') throw new Error(`Circular import: ${relative(SRC, from)} and ${relative(SRC, file)}`);
    state.set(file, 'open');
    const code = read(file), deps = [];
    for (const m of code.matchAll(IMPORT)) {
      const dep = resolve(dirname(file), m[3]); visit(dep, file);
      const names = m[1] ? [...code.matchAll(new RegExp(`\\b${m[1]}\\.(\\w+)`, 'g'))].map(x => x[1]) : m[2].split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
      names.forEach(n => wanted.get(dep).add(n)); deps.push(dep);
    }
    state.set(file, 'done'); wanted.set(file, wanted.get(file) || new Set()); order.push({ file, code });
  };
  const seed = f => { if (!wanted.has(f)) wanted.set(f, new Set()); };
  const all = f => { seed(f); for (const m of read(f).matchAll(IMPORT)) { const d = resolve(dirname(f), m[3]); if (!wanted.has(d)) all(d); } };
  all(entry); visit(entry, entry);

  const id = f => '$' + relative(SRC, f).replace(/\\/g, '/').replace(/\.js$/, '').replace(/\W/g, '_');
  return order.map(({ file, code }) => {
    let body = code.replace(IMPORT, (_, star, names, from) => { const dep = id(resolve(dirname(file), from)); return star ? `const ${star} = ${dep};` : `const { ${names.replace(/(\w+)\s+as\s+(\w+)/g, '$1: $2').trim()} } = ${dep};`; });
    if (/^import\b/m.test(body)) throw new Error('Unsupported import in ' + file);
    body = body.replace(/^export (const|let|function|class|async function) /gm, '$1 ');
    if (/^export\b/m.test(body)) throw new Error('Unsupported export in ' + file);
    for (const n of wanted.get(file)) if (!new RegExp(`\\b${n}\\b`).test(body)) throw new Error(`${file} does not export ${n}`);
    body = body.split('\n').filter(l => !/^\s*\/\//.test(l)).map(l => l.replace(/^[ \t]+/, '')).filter(Boolean).join('\n');
    return `const ${id(file)} = (() => {\n${body}\nreturn { ${[...wanted.get(file)].join(', ')} };\n})();`;
  }).join('\n');
}

export function build({ out = ROOT, quiet = false } = {}) {
  const script = `(() => {'use strict';\n${bundle(join(SRC, 'main.js'))}\n})();`.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  new Function(script); // fail the build, not the player, on a syntax error
  const font = readFileSync(join(ROOT, 'assets/novasling-capitals.woff')).toString('base64');
  const css = `@font-face{font-family:"Novasling Capitals";src:url(data:font/woff;base64,${font}) format("woff");font-display:block}\n` + read(join(SRC, 'ui/style.css')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*/g, '\n');
  const html = read(join(SRC, 'index.template.html')).replace('/*STYLE*/', () => css).replace('/*SCRIPT*/', () => script);
  const version = createHash('sha256').update(html).digest('hex').slice(0, 12), put = (f, s) => writeFileSync(join(out, f), s);
  put('index.html', html);
  put('manifest.webmanifest', JSON.stringify({
    name: 'NOVASLING', short_name: 'Novasling', description: 'Swing round stars and redraw a night sky that somebody spilled ink on.', id: './', start_url: './index.html', scope: './',
    display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: 'any', background_color: '#10183a', theme_color: '#141f4a', categories: ['games'],
    icons: [192, 512].map(s => ({ src: `icons/icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' })).concat({ src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }),
  }, null, 2) + '\n');
  put('sw.js', read(join(SRC, 'sw.template.js')).replace('VERSION_HASH', version));
  const missing = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'icon-180.png'].filter(f => !existsSync(join(ROOT, 'icons', f)));
  if (!quiet) { console.log(`index.html  ${(statSync(join(out, 'index.html')).size / 1024).toFixed(0)} KB  version ${version}`); if (missing.length) console.log('Missing icons, run: node tools/make-icons.mjs  (' + missing.join(', ') + ')'); }
  return { html, version };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // With a folder, write a complete site there, ready for any static host.
  const out = process.argv[2] ? resolve(process.argv[2]) : ROOT;
  if (process.argv[2]) { mkdirSync(out, { recursive: true }); cpSync(join(ROOT, 'icons'), join(out, 'icons'), { recursive: true }); }
  build({ out });
}
