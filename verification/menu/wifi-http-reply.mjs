const readPrefix = Buffer.from('AT+RSI_READ');
const closePrefix = Buffer.from('AT+RSI_CLOSE');
const endLine = Buffer.from('\r\n');

export function frameBridgeReply(wire, socket, sentBytes, transmitEnd) {
  const boundary = wire.indexOf('\r\n\r\n');
  if (boundary < 0 || !wire.subarray(0, 17).equals(Buffer.from('HTTP/1.1 200 OK\r\n')) ||
      !Number.isInteger(socket) || socket < 1 || socket > 255 || !Number.isInteger(sentBytes) ||
      sentBytes < 1 || sentBytes > 0xffff || !Number.isSafeInteger(transmitEnd) || transmitEnd < 0) {
    throw new Error('Invalid local HTTP exchange');
  }
  const parts = [wire.subarray(0, boundary + 4), wire.subarray(boundary + 4)];
  const reads = parts.map(part => {
    if (!part.length || part.length > 0xffff) throw new Error('Invalid Redpine read length');
    const header = Buffer.from([socket, part.length & 255, part.length >>> 8]);
    return Buffer.concat([readPrefix, header, part, endLine]);
  });
  const ack = Buffer.from([0x4f, 0x4b, sentBytes & 255, sentBytes >>> 8, 13, 10]);
  const close = Buffer.concat([closePrefix, Buffer.of(socket), endLine]);
  const frames = [];
  // Start-bit offsets from the last transmitted LF, at 4 MHz, for the first
  // physical menu transaction. Equal UART frame durations cancel at the RX edge.
  const offsets = [424, 234676, 311832, 385960];
  for (const [i, block] of [ack, ...reads, close].entries()) {
    const start = Math.max(transmitEnd + offsets[i] * 8, (frames.at(-1)?.clock ?? transmitEnd) + 3061);
    for (const [index, byte] of block.entries()) frames.push({clock: start + index * 3061, byte});
  }
  return {frames, readLengths: parts.map(part => part.length)};
}

// Probe the verified 1.1.27 image at instruction boundaries. Expose only
// the three public reply lines, status, and firmware state transitions.
export function observeHttpParser(cpu, reply, reads) {
  const pc = cpu.pc;
  let event, value;
  switch (pc) {
    case 0xa3a0: event = 'http-200-recognized'; break;
    case 0xa3fe: {
      const start = 0x4332 - 0x2000;
      const line = cpu.sram.subarray(start, start + 8);
      for (const token of ['Start', 'OK', 'Done']) {
        if (Buffer.from(line.subarray(0, token.length)).equals(Buffer.from(token)) &&
            [0, 13, 10].includes(line[token.length])) event = 'line-' + token;
      }
      break;
    }
    case 0xa55c: event = 'OK-branch'; break;
    case 0xa465: event = 'Done-branch'; break;
    case 0x142cc: event = 'parser-return'; value = cpu.pair(24); break;
    case 0x14558: event = 'caller-success'; break;
    default: return;
  }
  if (!event || reply.parser.some(e => e.event === event && e.value === value)) return;
  reply.parser.push({event, wordPc: pc, clock: cpu.cycles, reads, ...(value === undefined ? {} : {value})});
}

export function verifiedHttpReaction(reply) {
  const needs = ['http-200-recognized', 'line-Start', 'line-OK', 'OK-branch', 'line-Done', 'Done-branch', 'parser-return', 'caller-success'];
  let previous = -1;
  for (const expected of needs) {
    const next = reply?.parser.findIndex((e, i) => i > previous && e.event === expected &&
      (expected !== 'parser-return' || e.value === 1)) ?? -1;
    if (next < 0) return false;
    previous = next;
  }
  return reply.closeDelivered && reply.nextPost?.bodyBytes > 0;
}
