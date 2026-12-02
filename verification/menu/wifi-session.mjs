import { createHash } from 'node:crypto';
import { decodeSocketSend, parseConnectPost } from './wifi-loopback.mjs';
import { frameBridgeReply } from './wifi-http-reply.mjs';

const startupOrder = ['fwversion?', 'reset', 'band', 'init', 'scan', 'network', 'psk', 'authmode', 'join'];
const recognized = new Set([...startupOrder, 'mac?', 'ipconf', 'dnsserver', 'dnsget', 'tcp', 'ltcp', 'ctcp',
  'ludp', 'udp', 'snd', 'rssi?', 'cls', 'nwparams?', 'bssid?']);
const ok = Buffer.from('OK'), crlf = Buffer.from('\r\n');
const loopback = [127, 0, 0, 1];

function commandName(line) {
  const match = /^at\+rsi_([a-z0-9_]+\??)(?:=|\r\n)/.exec(line.toString('latin1', 0, 40));
  return recognized.has(match?.[1]) ? match[1] : 'other';
}

function validateExchange(item, i) {
  if (item?.name !== startupOrder[i] || !Number.isInteger(item.requestBytes) ||
      item.requestBytes < 2 || item.requestBytes > 512 || !/^[0-9a-f]{64}$/.test(item.requestSha256) ||
      !Number.isSafeInteger(item.requestLastStart) || !Number.isSafeInteger(item.requestLastStart * 8) || item.requestLastStart < 0 ||
      !Number.isSafeInteger(item.observedUntil) || !Number.isSafeInteger(item.observedUntil * 8) || item.observedUntil <= item.requestLastStart ||
      !Array.isArray(item.frames)) throw new Error('Invalid startup exchange');
  let previous = item.requestLastStart;
  for (const frame of item.frames) {
    if (!Number.isInteger(frame.sample) || frame.sample <= previous || frame.sample >= item.observedUntil ||
        !Number.isInteger(frame.byte) || frame.byte < 0 || frame.byte > 255) throw new Error('Invalid module frame');
    previous = frame.sample;
  }
}

export class MeasuredWifiSession {
  constructor(exchanges, {virtualMac, onRequest} = {}) {
    if (!Array.isArray(exchanges) || exchanges.length !== startupOrder.length) throw new Error('Expected the startup exchanges through join');
    exchanges.forEach(validateExchange);
    if (!Buffer.from(exchanges[0].frames.map(frame => frame.byte)).equals(Buffer.from('OK4.8.5\r\n'))) {
      throw new Error('Expected the measured firmware version');
    }
    this.exchanges = exchanges;
    this.position = 0;
    this.line = [];
    this.rx = [];
    this.rxIndex = 0;
    this.stopReason = null;
    if (virtualMac !== undefined && (!(virtualMac instanceof Uint8Array) || virtualMac.length !== 6)) {
      throw new Error('Expected six address bytes for the virtual Wi-Fi interface');
    }
    this.virtualMac = virtualMac;
    this.onRequest = onRequest;
    this.link = 'down';
    this.listener = null;
    this.client = null;
    this.post = null;
    this.report = {mode: virtualMac ? 'virtual-wlan' : 'capture', commands: [], bridgePosts: 0};
  }

  next() { return this.rx[this.rxIndex]?.clock ?? Infinity; }
  take() {
    const frame = this.rx[this.rxIndex++];
    if (frame.closesSocket) {
      this.client = null;
      this.link = 'resolved';
    }
    return frame.byte;
  }

  deliverHttpResponse(http) {
    if (this.stopReason !== 'wifi-connect-post' || this.report.bridgePosts || !this.post || this.next() !== Infinity) {
      throw new Error('Expected the first completed firmware POST');
    }
    const {responseWire, ...receipt} = http;
    const send = this.report.commands.at(-1);
    const {frames, readLengths} = frameBridgeReply(responseWire, this.client, send.socketBytes, send.end);
    frames.at(-1).closesSocket = true;
    this.rx = frames;
    this.rxIndex = 0;
    this.report.http = receipt;
    this.report.bridgePosts = receipt.received;
    this.report.httpReply = {socket: this.client, readLengths, httpWireBytes: responseWire.length,
      ackBytes: send.socketBytes, uartReads: [], closeDelivered: false, parser: []};
    send.responseBytes = frames.length;
    send.source = 'loopback-http';
    let reads = send.reads;
    this.readMilestones = [['send-ack', 6], ['read-headers', readLengths[0] + 16],
      ['read-body', readLengths[1] + 16], ['socket-close', 15]].map(([event, size]) => ({event, reads: reads += size}));
    this.stopReason = null;
  }

  observeResponseRead(reads, clock) {
    const milestone = this.readMilestones?.[0];
    if (!milestone || reads !== milestone.reads) return;
    this.readMilestones.shift();
    this.report.httpReply.uartReads.push({...milestone, clock});
    if (milestone.event === 'socket-close') this.report.httpReply.closeDelivered = true;
  }

  observeIdleMode(cpu) {
    if (this.listener === null || this.client !== null) return;
    const savedMode = cpu.sram[0x45fe - 0x2000];
    const activeMode = cpu.sram[0x27ec - 0x2000];
    if (savedMode !== 0xff || activeMode !== 7) return;
    this.report.cloudGate = {wordPc: cpu.pc, clock: cpu.cycles, savedMode, activeMode};
    this.stopReason = 'wifi-cloud-disabled';
  }

  observeSettingsReturn(cpu) {
    if (this.report.commands.at(-1)?.name !== 'init') return;
    const ram = address => cpu.sram[address - 0x2000];
    const settings = ram(0x200e) | ram(0x200f) << 8;
    if (ram(0x2bbc) !== 7 || ram(0x2bc3) !== 0 || settings < 0x2000 || settings + 0x6a >= 0x6000) return;
    const first = ram(settings + 0x48);
    this.report.settingsGate = {wordPc: cpu.pc, clock: cpu.cycles,
      ssidMissing: first === 0 || first === 255, authModeErased: ram(settings + 0x6a) === 255};
    this.stopReason = 'wifi-saved-network-missing';
  }

  transmit(byte, end, reads) {
    this.line.push(byte);
    if (this.line.length > 8192) {
      this.stopReason = 'wifi-command-too-long';
      return;
    }
    if (byte !== 10 || this.line.at(-2) !== 13) return;
    const request = Buffer.from(this.line);
    this.line.length = 0;
    this.accept(request, end, reads);
  }

  accept(request, end, reads) {
    const name = commandName(request);
    const expected = this.exchanges[this.position];
    const record = {name, expected: expected?.name ?? null, requestBytes: request.length, end, reads};
    this.report.commands.push(record);
    this.onRequest?.(name, end);
    if (this.next() !== Infinity && !(this.report.httpReply && name === 'rssi?')) {
      this.stopReason = 'wifi-previous-response-pending';
      return;
    }
    if (!expected && this.virtualMac) {
      this.virtualReply(name, request, end, record);
      return;
    }
    if (!expected || name !== expected.name) {
      this.stopReason = 'wifi-unmeasured-command';
      return;
    }
    record.requestMatched = request.length === expected.requestBytes &&
      createHash('sha256').update(request).digest('hex') === expected.requestSha256;
    if (!record.requestMatched) {
      this.stopReason = 'wifi-request-arguments-differ';
      return;
    }
    this.position++;
    record.responseBytes = expected.frames.length;
    if (!expected.frames.length) {
      if (this.virtualMac && name === 'join') {
        this.link = 'associated';
        this.reply([], end, record);
        return;
      }
      record.source = 'capture-ended';
      record.observedAfterLastStartSamples = expected.observedUntil - expected.requestLastStart;
      this.stopReason = 'wifi-reply-outside-capture';
      return;
    }
    record.source = 'capture';
    this.rx = expected.frames.map(({sample, byte}) => ({
      clock: end + (sample - expected.requestLastStart) * 8, byte,
    }));
    this.rxIndex = 0;
  }

  // The virtual peer accepts only the configured network and opens no external socket.
  virtualReply(name, request, end, record) {
    const args = request.subarray(7 + name.length, -2).toString('latin1');
    if (name === 'ipconf' && this.link === 'associated' && /^=1(?:,[0-9.,]*)?$/.test(args)) {
      this.link = 'configured';
      this.reply([...this.virtualMac, 192,0,2,2, 255,255,255,0, 192,0,2,1], end, record);
    } else if (name === 'dnsget' && this.link === 'configured' && /^=api2\.myspeidel\.com(?:,1)?$/i.test(args)) {
      this.link = 'resolved';
      this.reply([1, ...loopback], end, record);
    } else if (name === 'ltcp' && ['configured','resolved'].includes(this.link) && this.listener === null &&
               /^=\d{1,5}$/.test(args) && Number(args.slice(1)) > 0 && Number(args.slice(1)) <= 65535) {
      this.listener = 1;
      record.listenPort = Number(args.slice(1));
      record.socket = this.listener;
      this.reply([this.listener], end, record);
    } else if (name === 'ctcp' && this.listener !== null && args === '=' + this.listener) {
      this.reply([0xff], end, record); // The loopback fixture has no inbound Wi-Fi client.
    } else if (name === 'tcp' && this.link === 'resolved' && /^=127\.0\.0\.1,80(?:,\d+)?$/.test(args)) {
      this.link = 'connected';
      this.client = this.listener === 1 ? 2 : 1;
      record.socket = this.client;
      this.reply([this.client], end, record);
    } else if (name === 'rssi?' && this.link !== 'down' && !args.length) {
      this.reply([47], end, record);
    } else if (name === 'snd' && this.link === 'connected') {
      try {
        const data = decodeSocketSend(request, this.client);
        const post = parseConnectPost(data);
        record.socket = this.client;
        record.socketBytes = data.length;
        if (this.report.httpReply) {
          this.report.httpReply.nextPost = {bodyBytes: post.body.length, sameBody: post.body.equals(this.post.body)};
          this.stopReason = 'wifi-post-after-http';
        } else {
          this.post = post;
          this.stopReason = 'wifi-connect-post';
        }
      } catch {
        this.stopReason = 'wifi-unverified-socket-send';
      }
    } else {
      if (name === 'dnsget') {
        const host = args.slice(1).split(',')[0].toLowerCase();
        record.service = ['api2.myspeidel.com', 'firmware.myspeidel.com'].includes(host) ? host : 'other';
      }
      if (name === 'tcp') {
        const [address, port] = args.slice(1).split(',');
        record.loopbackAddress = address === '127.0.0.1';
        record.httpPort = port === '80';
      }
      this.stopReason = 'wifi-unsupported-virtual-command';
    }
  }

  reply(payload, end, record) {
    const bytes = Buffer.concat([ok, Buffer.from(payload), crlf]);
    record.source = 'virtual-wlan';
    record.responseBytes = bytes.length;
    const pending = this.next() !== Infinity;
    const start = pending ? Math.max(end + 6122, this.rx.at(-1).clock + 3061) : end + 6122;
    const frames = Array.from(bytes, (byte, i) => ({clock: start + i * 3061, byte}));
    if (pending) this.rx.push(...frames);
    else { this.rx = frames; this.rxIndex = 0; }
  }
}
