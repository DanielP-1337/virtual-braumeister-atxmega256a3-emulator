import { createServer, request } from 'node:http';
import { once } from 'node:events';

const connectPath = '/braumeister/connect';
const successBody = Buffer.from('Start\r\nOK\r\nDone\r\n');

// In a Redpine send command DB DC carries CR LF and DB DD carries a literal DB.
export function decodeSocketSend(line, socket) {
  const command = /^at\+rsi_snd=(\d+),(\d+),0,(?:0|80),/.exec(line.toString('latin1', 0, 64));
  if (!command || Number(command[1]) !== socket || !line.subarray(-2).equals(Buffer.from('\r\n'))) {
    throw new Error('Invalid virtual socket send');
  }
  const bytes = [];
  for (let i = command[0].length; i < line.length - 2; i++) {
    if (line[i] !== 0xdb) bytes.push(line[i]);
    else {
      const escaped = line[++i];
      if (escaped === 0xdc) bytes.push(13, 10);
      else if (escaped === 0xdd) bytes.push(0xdb);
      else throw new Error('Invalid Redpine data escape');
    }
  }
  const data = Buffer.from(bytes);
  if (Number(command[2]) !== 0 && Number(command[2]) !== data.length) throw new Error('Invalid Redpine send length');
  return data;
}

export function parseConnectPost(data) {
  const split = data.indexOf('\r\n\r\n');
  if (split < 0) throw new Error('Incomplete HTTP headers');
  const [first, ...headers] = data.toString('latin1', 0, split).split('\r\n');
  if (!/^POST \/braumeister\/connect HTTP\/1\.[01]$/.test(first)) throw new Error('Expected the Braumeister connect POST');
  const fields = name => headers.filter(h => h.slice(0, h.indexOf(':')).toLowerCase() === name)
    .map(h => h.slice(h.indexOf(':') + 1).trim());
  const lengths = fields('content-length'), types = fields('content-type'), hosts = fields('host');
  const body = data.subarray(split + 4);
  if (hosts.length !== 1 || hosts[0].toLowerCase() !== 'api2.myspeidel.com' ||
      fields('transfer-encoding').length || lengths.length !== 1 || !/^\d+$/.test(lengths[0]) ||
      Number(lengths[0]) !== body.length || types.length !== 1) throw new Error('Invalid Braumeister HTTP headers or body length');
  return {body, contentType: types[0]};
}

export function decodeConnectPost(line, socket) {
  return parseConnectPost(decodeSocketSend(line, socket));
}

// The receiver and the HTTP client both address the same ephemeral loopback socket.
// The UART's cloud Host and Authorization fields are never used for routing or forwarded.
export async function receiveLoopbackPost({body, contentType}, {includeResponse = false} = {}) {
  let received = 0, matched = false;
  const rawChunks = [], bodyChunks = [];
  const server = createServer((incoming, response) => {
    const chunks = [];
    incoming.on('data', chunk => chunks.push(chunk));
    incoming.on('end', () => {
      received++;
      matched = incoming.method === 'POST' && incoming.url === connectPath &&
        incoming.headers['content-type'] === contentType && Buffer.concat(chunks).equals(body);
      if (matched && includeResponse) {
        response.writeHead(200, {
          'Content-Type': 'text/plain; charset=UTF-8', 'Transfer-Encoding': 'chunked',
          Date: 'Thu, 01 Jan 1970 00:00:00 GMT', Server: 'Braumeister-Loopback', Connection: 'close',
        });
        response.end(successBody);
      } else {
        response.writeHead(matched ? 200 : 400, {Connection: 'close'});
        response.end();
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const status = await new Promise((resolve, reject) => {
      const outgoing = request({hostname: '127.0.0.1', port: server.address().port, path: connectPath,
        method: 'POST', agent: false, headers: {'Content-Length': body.length, 'Content-Type': contentType}},
      response => {
        response.on('error', reject);
        if (includeResponse) response.on('data', chunk => bodyChunks.push(chunk));
        response.on('end', () => resolve(response.statusCode));
        response.resume();
      });
      if (includeResponse) outgoing.on('socket', socket => socket.on('data', chunk => rawChunks.push(chunk)));
      outgoing.on('error', reject);
      outgoing.setTimeout(5000, () => outgoing.destroy(new Error('Loopback receiver timed out')));
      outgoing.end(body);
    });
    if (received !== 1 || !matched || status !== 200) throw new Error('Loopback POST did not match');
    const result = {destination: '127.0.0.1', method: 'POST', path: connectPath, received, bodyBytes: body.length, bodyMatched: matched, status};
    if (!includeResponse) return result;
    if (!Buffer.concat(bodyChunks).equals(successBody) || !rawChunks.length) throw new Error('Incomplete local HTTP reply');
    return {...result, responseWire: Buffer.concat(rawChunks)};
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}
