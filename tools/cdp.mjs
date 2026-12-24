// A tiny Chrome DevTools Protocol driver, so browser tests need no dependencies.
// Uses Node's built-in WebSocket and an installed Chromium-family browser.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = {
  chrome: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ],
  edge: [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
};

export function findBrowser(name = 'chrome') {
  if (process.env.BROWSER_PATH) return process.env.BROWSER_PATH;
  const hit = (CANDIDATES[name] || []).find(existsSync);
  if (!hit) throw new Error(`No ${name} browser found. Set BROWSER_PATH.`);
  return hit;
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch({ browser = 'chrome', width = 1280, height = 720, args = [] } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'novasling-'));
  const child = spawn(findBrowser(browser), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--enable-gpu', '--ignore-gpu-blocklist', `--window-size=${width},${height}`, ...args, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const t = setTimeout(() => reject(new Error('Browser did not start: ' + buf.slice(-400))), 20000);
    child.stderr.on('data', d => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(t); resolve(m[1]); }
    });
    child.on('exit', c => { clearTimeout(t); reject(new Error('Browser exited early: ' + c)); });
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const waiting = new Map(), listeners = new Set();
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else listeners.forEach(fn => fn(msg));
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id;
    waiting.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });

  async function newPage({ width: w = width, height: h = height, dpr = 1, mobile = false } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const logs = [], errors = [];
    listeners.add(msg => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map(a => a.value ?? a.description ?? '').join(' ');
        logs.push(`[${msg.params.type}] ${text}`);
        if (msg.params.type === 'error') errors.push(text);
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const e = msg.params.exceptionDetails;
        errors.push(e.exception?.description || e.text);
      }
    });
    await s('Page.enable'); await s('Runtime.enable'); await s('Log.enable');
    const page = {
      send: s, logs, errors,
      async viewport(width, height, dpr = 1, mobile = false) {
        await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
        await s('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
      },
      async goto(url, wait = 600) { await s('Page.navigate', { url }); await sleep(wait); },
      async eval(expression) {
        const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      async until(expression, timeout = 10000) {
        const t0 = Date.now();
        while (Date.now() - t0 < timeout) { if (await page.eval(expression)) return true; await sleep(60); }
        throw new Error('Timed out waiting for: ' + expression);
      },
      async shot(file, opts = {}) {
        const r = await s('Page.captureScreenshot', { format: file.endsWith('.jpg') ? 'jpeg' : 'png', quality: file.endsWith('.jpg') ? 88 : undefined, ...opts });
        writeFileSync(file, Buffer.from(r.data, 'base64'));
      },
      mouse: (type, x, y, button = 'left') => s('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : button, buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 }),
      async click(x, y) { await page.mouse('mouseMoved', x, y); await page.mouse('mousePressed', x, y); await page.mouse('mouseReleased', x, y); },
      touch: (type, pts) => s('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) }),
      key: (type, code, key = code) => s('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: KEYCODES[code] || 0, ...(type === 'keyDown' && TEXT[code] ? { text: TEXT[code] } : {}) }),
      async press(code, key) { await page.key('keyDown', code, key); await sleep(40); await page.key('keyUp', code, key); },
      close: () => send('Target.closeTarget', { targetId }),
    };
    await page.viewport(w, h, dpr, mobile);
    return page;
  }

  return {
    newPage, send,
    async close() {
      try { await Promise.race([send('Browser.close'), sleep(1500)]); } catch { /* already gone */ }
      try { ws.close(); } catch { /* ignore */ }
      if (child.exitCode === null) { child.kill(); await sleep(300); }
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }); } catch { /* the OS will clean the temp folder */ }
    },
  };
}

const TEXT = { Enter: '\r', Space: ' ' };
const KEYCODES = { Space: 32, Enter: 13, Escape: 27, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, KeyP: 80, KeyR: 82, KeyM: 77, KeyF: 70 };
