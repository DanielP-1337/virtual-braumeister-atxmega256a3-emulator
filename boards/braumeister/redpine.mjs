// Redpine serial peer on the simulated Braumeister board (115200 baud, 8N2).
// The only network operation it exposes is a form POST initiated by the firmware.
const frameClocks = 3061;
const ssid = 'BrewLab';
const station = [192, 0, 2, 2], gateway = [192, 0, 2, 1];
const service = [192, 0, 2, 80];
const mac = [2, 0x42, 0x52, 0x45, 0x57, 1];
const utf8 = new TextEncoder();
const ascii = text => Array.from(text, ch => ch.charCodeAt(0));
const text = data => String.fromCharCode(...data);
const ending = [13, 10];
const listenerId = 2, clientId = 1;
const close = () => [...ascii('AT+RSI_CLOSE'), clientId, ...ending];

export function configureWifiEeprom(bytes) {
  // The firmware migrates the legacy network block on a new EEPROM. Supplying
  // the current marker lets it read the virtual network directly at boot.
  bytes[0x11] = 0xaa; // MySpeidel protocol enabled on the virtual link
  bytes.fill(0, 0x380, 0x3c0);
  bytes.set(ascii(ssid), 0x380);
  bytes.set(ascii('brewlab-test'), 0x3a0);
  bytes[0x400] = 0; // 2.4 GHz
  bytes[0x401] = 1; // DHCP
  bytes[0x404] = 3; // WPA2
  bytes[0x405] = 0xaa;
}

function decodePost(line) {
  const command = /^at\+rsi_snd=(\d+),(\d+),0,(?:0|80),/.exec(line);
  if (!command || Number(command[1]) !== clientId) return null;
  const encoded = line.slice(command[0].length);
  if (/\xdb(?![\xdc\xdd])/.test(encoded)) return null;
  const raw = encoded.replace(/\xdb([\xdc\xdd])/g, (_, ch) => ch === '\xdc' ? '\r\n' : '\xdb');
  if (Number(command[2]) !== 0 && Number(command[2]) !== raw.length) return null;
  const boundary = raw.indexOf('\r\n\r\n');
  if (boundary < 0) return null;
  const [request, ...headers] = raw.slice(0, boundary).split('\r\n');
  if (!/^POST \/braumeister\/connect HTTP\/1\.[01]$/.test(request)) return null;
  const fields = name => headers.filter(h => h.slice(0, h.indexOf(':')).toLowerCase() === name)
    .map(h => h.slice(h.indexOf(':') + 1).trim());
  const lengths = fields('content-length'), hosts = fields('host'), types = fields('content-type');
  const body = raw.slice(boundary + 4);
  if (hosts.length !== 1 || hosts[0].toLowerCase() !== 'api2.myspeidel.com' ||
      fields('transfer-encoding').length || lengths.length !== 1 || !/^\d+$/.test(lengths[0]) ||
      Number(lengths[0]) !== body.length || types.length !== 1) return null;
  return {body: Uint8Array.from(body, ch => ch.charCodeAt(0)), length: raw.length};
}

function readPacket(payload) {
  return [...ascii('AT+RSI_READ'), clientId, payload.length & 255, payload.length >>> 8, ...payload, ...ending];
}

export class RedpineModule {
  constructor({onRequest} = {}) {
    this.onRequest = onRequest;
    this.phase = 'startup';
    this.line = [];
    this.blocks = [];
    this.associated = this.configured = this.resolved = this.client = this.listener = false;
    this.pending = null;
    this.sequence = this.responses = this.timeouts = 0;
  }

  schedule(bytes, start) {
    if (!bytes.length) return;
    const previous = this.blocks.at(-1);
    if (previous) start = Math.max(start, previous.next + (previous.bytes.length - previous.index) * frameClocks);
    this.blocks.push({bytes, next: start, index: 0});
  }

  next() {
    return Math.min(this.blocks[0]?.next ?? Infinity, this.pending?.deadline ?? Infinity);
  }

  take() {
    if (this.pending && this.pending.deadline <= (this.blocks[0]?.next ?? Infinity)) {
      this.schedule(close(), this.pending.deadline);
      this.pending = null;
      this.client = false;
      this.timeouts++;
    }
    const block = this.blocks[0];
    if (!block) throw new RangeError('Empty WLAN receiver');
    const value = block.bytes[block.index++];
    if (block.index === block.bytes.length) this.blocks.shift();
    else block.next += frameClocks;
    return value;
  }

  ok(payload, end) {
    this.schedule([79, 75, ...payload, ...ending], end + 2 * frameClocks);
  }

  transmit(byte, end) {
    if (byte === 0x1c && (this.phase === 'startup' || !this.line.length)) {
      this.phase = 'sync';
      this.schedule([0x55], end + 832000);
      return;
    }
    if (this.phase === 'sync' && byte === 0x55) {
      this.phase = 'upgrade';
      this.schedule(ascii('\r\n WELCOME TO REDPINE SIGNALS\r\n \r\n Firmware upgrade (y/n)'), end + frameClocks);
      return;
    }
    if (this.phase === 'upgrade' && byte === 0x6e) {
      this.phase = 'ready';
      this.line.length = 0;
      this.schedule(ascii('n\r\n Loading... \r\n'), end + frameClocks);
      this.schedule([255], end + 1490000);
      this.schedule(ascii(' Loading Done\r\n'), end + 2370000);
      return;
    }
    if (this.phase !== 'ready') return;
    this.line.push(byte);
    if (this.line.length > 16384) { this.line.length = 0; return; }
    if (byte !== 10 || this.line.at(-2) !== 13) return;
    const line = text(this.line.slice(0, -2));
    this.line.length = 0;
    const match = /^at\+rsi_([a-z0-9_]+\??)(?:=(.*))?$/s.exec(line);
    if (!match) return;
    this.command(match[1], match[2] ?? '', line, end);
  }

  command(name, args, line, end) {
    switch (name) {
      case 'mac?': return this.ok(mac, end);
      case 'fwversion?': return this.ok(ascii('4.8.5'), end);
      case 'reset':
        this.associated = this.configured = this.resolved = this.listener = this.client = false;
        this.pending = null;
        return this.ok([], end);
      case 'band': case 'init': case 'network': case 'psk': case 'authmode':
      case 'dnsserver': return this.ok([], end);
      case 'scan': {
        const network = args.split(',')[1];
        if (network && network !== ssid) break;
        const record = new Uint8Array(34);
        record.set(ascii(ssid)); record[32] = 2; record[33] = 47;
        return this.ok(record, end);
      }
      case 'join':
        if (args.split(',')[0] !== ssid) break;
        this.associated = true;
        return this.ok([], end);
      case 'ipconf':
        if (!this.associated || args.split(',')[0] !== '1') break;
        this.configured = true;
        return this.ok([...mac, ...station, 255, 255, 255, 0, ...gateway], end);
      case 'dnsget':
        if (!this.configured || args.split(',')[0].toLowerCase() !== 'api2.myspeidel.com') break;
        this.resolved = true;
        return this.ok([1, ...service], end);
      case 'rssi?':
        if (this.associated) return this.ok([47], end);
        break;
      case 'ltcp':
        if (this.configured && args === '80') { this.listener = true; return this.ok([listenerId], end); }
        break;
      case 'ctcp':
        if (this.listener && args === String(listenerId)) return this.ok([255], end);
        break;
      case 'tcp':
        if (!this.resolved || args.split(',').slice(0, 2).join(',') !== service.join('.') + ',80') break;
        this.pending = null;
        this.client = true;
        return this.ok([clientId], end);
      case 'cls':
        if (args === String(clientId)) { this.pending = null; this.client = false; }
        if (args === String(listenerId)) this.listener = false;
        return this.ok([], end);
      case 'snd': {
        const post = this.client && !this.pending && decodePost(line);
        if (!post) break;
        this.ok([post.length & 255, post.length >>> 8], end);
        const id = ++this.sequence;
        this.pending = {id, end, deadline: end + 320000000};
        if (this.onRequest) this.onRequest({id, body: post.body});
        else this.respond(id, null, end);
        return;
      }
    }
    // Error return for unknown operations or connections outside the virtual service.
    this.schedule([69, 82, 82, 79, 82, 0, 1, ...ending], end + 2 * frameClocks);
  }

  respond(id, responseBody, cycle = this.pending?.end) {
    const pending = this.pending;
    if (!pending || pending.id !== id || !Number.isSafeInteger(cycle) || cycle >= pending.deadline) return false;
    if (responseBody === null) {
      this.schedule(close(), Math.max(cycle, pending.end) + frameClocks);
      this.client = false;
      this.pending = null;
      return true;
    }
    if (typeof responseBody !== 'string' && !(responseBody instanceof Uint8Array)) return false;
    const body = typeof responseBody === 'string' ? utf8.encode(responseBody) : responseBody;
    if (!body.length || body.length > 8192) return false;
    // BrewControl can reuse the same socket for consecutive recipe/status POSTs.
    // The local HTTP peer preserves it until an explicit close or failed request.
    const headers = ascii('HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=ISO-8859-1\r\nTransfer-Encoding: chunked\r\nConnection: keep-alive\r\n\r\n');
    const chunk = [...ascii(body.length.toString(16) + '\r\n'), ...body, ...ascii('\r\n0\r\n\r\n')];
    const start = Math.max(cycle + frameClocks, pending.end + 1877408);
    this.schedule(readPacket(headers), start);
    this.schedule(readPacket(chunk), start + 617248);
    this.pending = null;
    this.responses++;
    return true;
  }

  snapshot() {
    return {phase: this.phase, present: this.phase === 'ready', associated: this.associated, configured: this.configured,
      requests: this.sequence, responses: this.responses, timeouts: this.timeouts};
  }
}
