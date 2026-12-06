import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

const pagesOrigin = 'https://danielp-1337.github.io';
const devicePath = '/braumeister/connect';
const limit = 16 * 1024;

async function readBytes(stream, maximum) {
  const chunks = [];
  let length = 0;
  for await (const chunk of stream) {
    length += chunk.length;
    if (length > maximum) throw new RangeError('Body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

// The Bridge uses the controller's virtual HTTP host to select its device
// listener. The destination address comes exclusively from the local CLI.
function forward(target, body) {
  const request = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const outgoing = request(target, { method: 'POST', signal: AbortSignal.timeout(6000),
      headers: { Host: 'api2.myspeidel.com', 'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': body.length, Connection: 'close' } }, async response => {
      try {
        const reply = await readBytes(response, 8192);
        if (response.statusCode !== 200 || !/^Start\r?\n[\s\S]*\r?\nDone\r?\n?$/.test(reply.toString('latin1'))) {
          throw new Error('Expected a Braumeister device reply');
        }
        resolve(reply);
      } catch (error) { reject(error); }
    });
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

export function bridgeRelay(address) {
  const target = new URL(address);
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
      target.search || target.hash || !['/', devicePath].includes(target.pathname) ||
      /(^|\.)myspeidel\.com\.?$/i.test(target.hostname)) {
    throw new Error('Expected the HTTP(S) device listener of your HA Bridge');
  }
  target.pathname = devicePath;
  return async (req, res) => {
    const local = '127.0.0.1:' + req.socket.localPort;
    const origin = req.headers.origin;
    if (req.headers.host !== local || (origin && origin !== pagesOrigin && origin !== 'http://' + local)) {
      res.writeHead(403).end(); return;
    }
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    if (origin) headers['Access-Control-Allow-Origin'] = origin;
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...headers, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Braumeister-Emulator',
        'Access-Control-Allow-Private-Network': 'true' }).end();
      return;
    }
    if (req.headers['x-braumeister-emulator'] !== '1') { res.writeHead(403, headers).end(); return; }
    if (req.method === 'GET') {
      if (req.headers.accept === 'text/event-stream') {
        // Wake a background worker from network I/O even when Chrome batches
        // JavaScript timers. These heartbeats never reach the upstream Bridge.
        res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream' });
        res.write(': tick\n\n');
        const timer = setInterval(() => {
          if (!res.writableNeedDrain) res.write(': tick\n\n');
        }, 125);
        res.once('close', () => clearInterval(timer));
        return;
      }
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end('{"protocol":1}');
      return;
    }
    if (req.method !== 'POST') { res.writeHead(405, headers).end(); return; }
    if (req.headers['content-type'] !== 'application/x-www-form-urlencoded') { res.writeHead(415, headers).end(); return; }
    try {
      const body = await readBytes(req, limit);
      if (!body.length) { res.writeHead(400, headers).end(); return; }
      const reply = await forward(target, body);
      res.writeHead(200, { ...headers, 'Content-Type': 'application/octet-stream' }).end(reply);
    } catch (error) {
      res.writeHead(error instanceof RangeError ? 413 : 502, headers).end();
    }
  };
}
