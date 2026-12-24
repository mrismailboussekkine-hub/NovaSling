// Runs the test suites side by side and prints one line per test.
//   node tools/test.mjs            everything
//   node tools/test.mjs rules      the game rules, headless
//   node tools/test.mjs browser    the built game in Chrome and Edge (add `chrome` or `edge` for one)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), only = process.argv[2];
const RULES = [['core'], ['world'], ['plates', { PART: '0/3' }], ['plates', { PART: '1/3' }], ['plates', { PART: '2/3' }], ['night', { PART: '0/2' }], ['night', { PART: '1/2' }]];
const BROWSER = ['chrome', 'edge'].flatMap(b => ['0/2', '1/2'].map(PART => ['browser', { BROWSER: b, PART }])).filter(([, e]) => !process.argv[3] || e.BROWSER === process.argv[3]);

const run = ([name, env = {}]) => new Promise(done => {
  const file = `tests/${name}.test.mjs`, label = [name, ...Object.values(env)].join(' ');
  if (!existsSync(ROOT + '/' + file)) return done({ pass: 0, fail: 1, text: `✗ ${label}: ${file} is missing\n` });
  const p = spawn(process.execPath, ['--test', '--test-reporter=tap', file], { cwd: ROOT, env: { ...process.env, ...env } });
  let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => {
    // A test that runs out of time is reported as cancelled, not failed. It is a failure here.
    const count = k => +(out.match(new RegExp(`^# ${k} (\\d+)`, 'm'))?.[1] || 0), pass = count('pass'), fail = count('fail') + count('cancelled') || (code ? 1 : 0); let text = '';
    for (const m of out.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)) text += `  ${m[1] === 'ok' ? '✓' : '✗'} [${label}] ${m[2]}\n`;
    if (fail) text += out.split('\n').filter(l => /^\s+(error:|[^ ].*Error|at .*tests|\S.*)/.test(l) && !/duration_ms|^\s+(\.\.\.|---)|type:/.test(l)).slice(0, 60).join('\n') + '\n';
    process.stdout.write(text); done({ pass, fail });
  });
});
const pool = async (jobs, n) => { const out = []; await Promise.all(Array.from({ length: n }, async () => { while (jobs.length) out.push(await run(jobs.shift())); })); return out; };

const t0 = Date.now(), results = [];
if (only !== 'browser') results.push(...await pool(RULES.slice(), 4));
if (only !== 'rules') results.push(...await pool(BROWSER.slice(), 2));
const pass = results.reduce((n, r) => n + r.pass, 0), fail = results.reduce((n, r) => n + r.fail, 0);
console.log(`\n${pass} passed, ${fail} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exitCode = fail ? 1 : 0;
