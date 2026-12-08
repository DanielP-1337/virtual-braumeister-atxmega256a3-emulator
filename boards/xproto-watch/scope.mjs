import { timerClockDivisors } from '../../src/peripherals/timer-clock.mjs';
import { SPIC_BASE, SPIController } from '../../src/peripherals/spic.mjs';

// The two scope probes are wired to fixed bench signals. Conversion events
// clock the circular SRAM buffers configured by the firmware in StartDMAs().
const channel0 = 0x110, adca = 0x200, adcb = 0x240, tce1 = 0xa40;
const usartc0 = 0x8a0;

export class ScopeInputs {
  constructor(board) {
    this.board = board;
    this.edge = Infinity;
    this.destinations = new Map();
    this.samples = 0;
    this.probes = 'lissajous';
  }

  register(latch, flags) {
    const b = this.board;
    // Unconnected USB bus: firmware configures its clock and endpoint table.
    for (const addr of [0x44, 0x56, 0x60, 0x63, 0x65, 0x66, 0x4c0, 0x4c1, 0x4c3,
      0x4c6, 0x4c7, 0x4c8, 0x4c9, 0x4fa, 0x4fb]) latch(addr);
    b.cpu.mapMMIO(0x4c2, { read: () => 0 });
    for (const addr of [0x203, 0x20c, 0x20d, 0x231, 0x242, 0x243, 0x244, 0x260, 0x261]) latch(addr);
    latch(0x241);
    for (const base of [adca, adcb]) {
      for (const offset of [0x24, 0x25]) b.cpu.mapMMIO(base + offset, { read: () => b.reg[base + offset] });
    }
    // DAC channel 1 is an unconnected output.
    for (const addr of [0x320, 0x321, 0x322, 0x323, 0x33b]) latch(addr);
    // The logic probes have static levels. With no serial frames on RX,
    // USARTC0 has an empty TX data register (DREIF) and no RXCIF.
    b.cpu.mapMMIO(usartc0 + 1, { read: () => 0x20 });
    b.reg[usartc0 + 5] = 0x03; // 8 data bits, no parity, one stop bit at reset
    for (const offset of [3, 4, 5, 6, 7]) latch(usartc0 + offset);
    new SPIController({ gpio: b.gpio }).register(b.cpu.bus.mmio, {
      fault: (reason, details) => b.cpu.fault(reason, details),
    });
    latch(0x649); // PORTC.INTCTRL for SDA/SCL and SPI clock edges
    flags(0x64c); // PORTC.INTFLAGS, write one to clear
    for (const base of [channel0, 0x120, 0x140]) {
      for (const off of [2, 3, 4, 5, 8, 9, 10, 12, 13, 14]) latch(base + off);
      latch(base, v => {
        if (v & 0x40) { b.reg.fill(0, base, base + 16); this.destinations.delete(base); }
        else if (v & 0x80) {
          if (base === 0x140) {
            if (v !== 0xa4 || b.reg[base + 3] !== 0x26 || b.word(base + 12) !== 0x33b)
              b.cpu.fault('Unsupported watch DAC DMA');
          } else this.enableCapture(base);
        }
      });
    }
    for (const base of [channel0, 0x120, 0x130]) flags(base + 1);
  }

  enableCapture(base) {
    const b = this.board, r = b.reg;
    const source = b.word(base + 8) | (r[base + 10] << 16);
    const dest = b.word(base + 12) | (r[base + 14] << 16), length = b.word(base + 4);
    const trigger = r[base + 3];
    if (!length || dest < 0x2000 || dest + length > 0x6000) b.cpu.fault('Invalid watch capture DMA destination');
    if (trigger === 0x10) { // Scope sampling event
      if (r[base] !== 0xa4 || r[base + 2] !== 5 || ![0x224, 0x264, 0x1a].includes(source))
        b.cpu.fault('Unsupported watch capture DMA');
      this.destinations.set(base, { source, dest, length });
      return;
    }
    // The protocol analyzer arms single-byte transfers, optionally repeating.
    // Without a software request, SPI byte or USART RXC event, TRFCNT and
    // SRAM stay untouched. A manual channel's source is unused until requested.
    const logicTrigger = trigger === 0 || (trigger === 0x4a && source === SPIC_BASE + 3) ||
      (trigger === 0x4b && source === usartc0);
    if (!logicTrigger || r[base + 2] !== 0x85 || ![0x84, 0xa4].includes(r[base]))
      b.cpu.fault('Unsupported watch logic DMA');
    this.destinations.delete(base);
  }

  configureClock(cycle) {
    const b = this.board, r = b.reg;
    let period = Infinity;
    if (r[tce1] && r[0x180] === 0xe8) {
      const divider = timerClockDivisors[r[tce1]];
      if (!divider) b.cpu.fault('Unsupported ADC event clock');
      period = divider * (1 + b.word(tce1 + 0x26));
    } else if ((r[adca + 1] & 8) && (r[adca] & 1)) {
      period = 4 << r[adca + 4];
    }
    this.period = period;
    this.edge = cycle + period;
    b.schedule();
  }

  sample() {
    const b = this.board, r = b.reg;
    const ticks = b.ticks(this.edge);
    // Signed 8-bit conversions. Front-end gain scales each probe separately.
    // Both probes share the same simulated clock. One 8 ms acquisition at
    // 500 µs/div covers exactly two X periods and three Y periods.
    const phase = 2 * Math.PI * ((ticks % 256000) / 256000);
    const xy = this.probes === 'lissajous';
    const ch1 = Math.sin((xy ? 2 : 8) * phase);
    const ch2 = xy ? Math.sin(3 * phase) : (ticks % 64000 < 32000 ? 1 : -1);
    for (const [base, input] of [[adca, ch1], [adcb, ch2]]) {
      const gain = (r[base + 0x20] >> 2) & 7;
      const result = Math.max(-128, Math.min(127, Math.round(input * 48 * 2 ** gain)));
      r[base + 0x24] = r[base + 0x10] = result;
    }
    for (const [base, { source, dest, length }] of this.destinations) {
      if (!(r[0x100] & r[base] & 0x80) || r[base + 3] !== 0x10) continue;
      const remaining = b.word(base + 4) - 1;
      const offset = length - remaining - 1;
      b.cpu.sram[dest - 0x2000 + offset] = source === 0x1a ? b.gpio.read('C', 8, this.edge) : r[source];
      b.setWord(base + 4, remaining || length);
      b.setWord(base + 12, remaining ? dest + offset + 1 : dest);
      if (!remaining) r[base + 1] |= 0x10;
    }
    if (r[tce1]) r[tce1 + 12] |= 1;
    if (r[0x840] === 9 && r[0x181] === 0x20) b.count(0x840);
    this.samples++;
    this.edge += this.period;
  }
}
