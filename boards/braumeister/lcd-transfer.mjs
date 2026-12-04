// BrewControl 1.1.27 SPIC buffer transmitter at word 0xFD16. The caller
// supplies the first external deadline (including every eligible interrupt).
// Every outgoing byte uses the ordinary SPI master and the board's LCD peer.
export function advanceLcdTransfer(board, horizon) {
  const c = board.cpu, m = board.machine, ram = c.sram, spi = m.spic;
  if (c.pc !== 0xfd16 || c.r[1] !== 0 || spi.ctrl !== 0x5c || spi.busy || spi.flags ||
      spi.observedFlags || spi.selectUnresolved || spi.intctrl || c.cycles + 78 > horizon) return false;
  const y = c.pair(28), base = y - 0x2000;
  if (base < 0 || base + 0x216 >= ram.length || c.pair(20) !== y + 0x210 || c.pair(22) !== y + 0x215 ||
      ram[base] !== 0xc0 || ram[base + 1] !== 8 || ram[base + 2] !== 0x40 || ram[base + 3] !== 6 ||
      ram[base + 5] !== 8 || ram[base + 0x211] !== 0) return false;
  const len = ram[base + 0x210], port = m.gpio.ports.C;
  if ((port.dir & 0xb0) !== 0xb0 || (port.pinctrl[5] & 0x60) || (port.pinctrl[6] & 0x40) ||
      (port.pinctrl[6] & 7) === 7 || (port.pinctrl[7] & 0x60)) return false;
  let index = c.pair(18), repeats = ram[base + 0x215] | (ram[base + 0x216] << 8);
  if (index >= len) return false;
  const start = c.cycles;
  let now = start, steps = 0, lastDest = 0, opcode;
  // Bounded work even when no hardware interrupt is enabled.
  for (let count = 0; count < 256; count++) {
    const second = index === 1, last = index + 1 === len;
    const clocks = (repeats ? 87 : 78) + (second ? 14 : 0) + (last ? repeats ? 13 : 1 : 0);
    if (now + clocks > horizon) break;
    steps += (repeats ? 54 : 48) + (second ? 5 : 0) + (last && repeats ? 8 : 0);
    spi.access(3, 'write', ram[base + 6 + index], now + 16);
    spi.access(2, 'read', null, now + 48);
    const rx = spi.access(3, 'read', null, now + 52);
    lastDest = base + 0x10b + index;
    ram[lastDest] = rx;
    // The routine sets the data/command line after its second byte, including
    // two-byte command transfers that immediately return to the caller.
    if (second) m.gpio.write('C', 5, 8, now + 72);
    now += clocks;
    index++;
    opcode = 0xf580;
    if (last) {
      if (!repeats) break;
      repeats--;
      ram[base + 0x215] = repeats & 255;
      ram[base + 0x216] = repeats >>> 8;
      index = 0;
      opcode = 0xf280;
    }
  }
  if (now === start) return false;
  c.setPair(18, index);
  c.setPair(24, len);
  c.setPair(26, lastDest + 0x2000);
  c.setPair(30, y + 0x210);
  c.sreg = (c.sreg & 0xc0) | (index === len ? 2 : 0x35);
  c.pc = index === len ? 0xfd46 : 0xfd16;
  c.currentOpcode = opcode;
  c.accesses = [];
  c.steps += steps;
  c.advanceCycles(now - start);
  m.advance(now);
  return true;
}
