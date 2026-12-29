// Standard TP1 frame, group destination, unnumbered GroupValueWrite, DPT 1.001.
export function decode(bytes) {
  if (bytes.length !== 9 || bytes[0] !== 0xbc || bytes[5] !== 0xe1 ||
      bytes[6] !== 0 || (bytes[7] & 0xfe) !== 0x80 ||
      bytes.reduce((x,b) => x ^ b, 0) !== 255) return null;
  const [,src,device,dst,sub] = bytes;
  return { source: [src >> 4, src & 15, device].join('.'),
    group: [dst >> 3, dst & 7, sub].join('/'), value: bytes[7] & 1 };
}

export class VirtualBus {
  ports = new Set();
  log = [];
  transmit(sender, cycle, bytes) {
    const frame = decode(bytes);
    if (!frame) return false;
    const peers = [...this.ports].filter(p => p !== sender && p.group === frame.group);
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
      if (byte !== (index === 8 ? 0x48 : 0x80 + index)) {
        this.bytes = [];
        this.enqueue(cycle, [0x0b]);
        return;
      }
      this.command = byte;
      return;
    }
    this.bytes.push(byte);
    if (this.command === 0x48) {
      const ok = this.bus.transmit(this, cycle, this.bytes);
      this.enqueue(cycle, [ok ? 0x8b : 0x0b]);
      this.bytes = [];
    }
    this.command = null;
  }
}
