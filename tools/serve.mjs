// Minimal static server for development. Usage: node tools/serve.mjs [port] [folder]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff': 'font/woff' };

export function serve(root, port = 0, host = '127.0.0.1') {
  root = resolve(root);
  const server = createServer(async (req, res) => {
    try {
      let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (path.endsWith(sep)) path += 'index.html';
      const file = join(root, path);
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); }
  });
  return new Promise((ok, no) => server.once('error', no).listen(port, host, () => ok({ server, port: server.address().port, url: `http://localhost:${server.address().port}` })));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[3] || fileURLToPath(new URL('..', import.meta.url));
  const { url } = await serve(root, Number(process.argv[2] || process.env.PORT || 8080));
  console.log(`NOVASLING dev server: ${url}/dev.html`);
}
