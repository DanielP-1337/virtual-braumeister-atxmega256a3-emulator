// DPT 9.001 uses a signed 11-bit mantissa and a four-bit exponent.
export function encodeTemperature(celsius) {
  if (!Number.isFinite(celsius) || celsius < -273 || celsius > 670760.96) {
    throw new RangeError('Temperatur außerhalb des Messbereichs.');
  }
  for (let exponent = 0; exponent <= 15; exponent++) {
    const m = Math.round(celsius * 100 / 2 ** exponent);
    if (m >= -2048 && m <= 2047) {
      const word = (m < 0 ? 0x8000 : 0) | (exponent << 11) | (m & 2047);
      return [word >> 8, word & 255];
    }
  }
  throw new RangeError('Ungültiger Messwert.');
}

export function decode(bytes) {
  if (bytes[0] !== 0xbc || bytes[6] !== 0 || bytes.reduce((x,b) => x ^ b, 0) !== 255) return null;
  const [,src,device,dst,sub] = bytes;
  const address = { source: [src >> 4, src & 15, device].join('.'),
    group: [dst >> 3, dst & 7, sub].join('/') };
  if (bytes.length === 9 && bytes[5] === 0xe1 && (bytes[7] & 0xfe) === 0x80) {
    return { ...address, dpt: '1.001', value: bytes[7] & 1 };
  }
  if (bytes.length === 11 && bytes[5] === 0xe3 && bytes[7] === 0x80) {
    const word = bytes[8] << 8 | bytes[9];
    const m = (word & 2047) - (word & 0x8000 ? 2048 : 0);
    const value = m * 2 ** ((word >> 11) & 15) / 100;
    if (value >= -273) return { ...address, dpt: '9.001', value };
  }
  return null;
}

export class VirtualBus {
  ports = new Set();
  log = [];
  transmit(sender, cycle, bytes) {
    const frame = decode(bytes);
    if (!frame) return false;
    const peers = [...this.ports].filter(p => frame.dpt === '1.001' && p !== sender && p.group === frame.group);
    this.log.push({ cycle, ...frame, bytes: [...bytes], recipients: peers.length });
    if (this.log.length > 100) this.log.shift();
    for (const peer of peers) peer.enqueue(cycle, bytes);
    return peers.length > 0;
  }
}

// Byte-level subset of TP-UART2. Each host byte takes 11 bits at 208 cycles/bit.
export class TpUart {
  queue = [];
  bytes = [];
  command = null;
  constructor(bus, group) {
    this.bus = bus;
    this.group = group;
    bus.ports.add(this);
  }
  ready(cycle) { return this.queue[0]?.cycle <= cycle; }
  read() { return this.queue.shift().byte; }
  enqueue(cycle, bytes) {
    let end = Math.max(cycle, this.queue.at(-1)?.cycle ?? 0);
    for (const byte of bytes) this.queue.push({cycle: end += 2288, byte});
  }
  write(cycle, byte) {
    if (this.command === null) {
      if (byte === 1) {
        this.bytes = [];
        this.enqueue(cycle, [3]);
        return;
      }
      if (byte === 0x80) this.bytes = [];
      const index = this.bytes.length;
      const last = this.bytes[5] === 0xe3 ? 10 : 8;
      if (byte !== (index === last ? 0x40 + last : 0x80 + index)) {
        this.bytes = [];
        this.enqueue(cycle, [0x0b]);
        return;
      }
      this.command = byte;
      return;
    }
    this.bytes.push(byte);
    if (this.command === 0x48 || this.command === 0x4a) {
      const ok = this.bus.transmit(this, cycle, this.bytes);
      this.enqueue(cycle, [ok ? 0x8b : 0x0b]);
      this.bytes = [];
    }
    this.command = null;
  }
}
