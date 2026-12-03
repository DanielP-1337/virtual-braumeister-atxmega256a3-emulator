import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { buildPages, files, output } from './build-pages.mjs';

const types = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript' };
const allowed = new Set(files);

export async function servePages({ port = 4173, base = '/' } = {}) {
  await buildPages();
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = path === base ? 'index.html' : path.slice(base.length);
    if (!['GET', 'HEAD'].includes(req.method) || !path.startsWith(base) || !allowed.has(file)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await readFile(join(output, file));
      res.writeHead(200, {
        'Content-Type': (types[extname(file)] ?? 'text/plain') + '; charset=utf-8',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return { server, url: 'http://127.0.0.1:' + server.address().port + base };
}

if (import.meta.main) {
  const { url } = await servePages();
  console.log('XMEGA Labor · ' + url);
}
