import { XmegaCPU } from '../../src/xmega.mjs';
import { GPIOController } from '../../src/peripherals/gpio.mjs';
import { registerGeneralPurposeIO } from '../../src/peripherals/general-purpose-io.mjs';
import { PMIC } from '../../src/peripherals/pmic.mjs';
import { NVMController } from '../../src/peripherals/nvm.mjs';
import { EEPROMPageBuffer } from '../../src/peripherals/eeprom-page-buffer.mjs';
import { timerClockDivisors } from '../../src/peripherals/timer-clock.mjs';
import { WatchDisplay } from './display.mjs';
import { ScopeInputs } from './scope.mjs';

const fastHz = 32_000_000;
const resetClockTicks = fastHz / 2_000_000;
const interactive = { trace: false, recordFetch: false };
const rtc = 0x400, tcc1 = 0x840, tcd0 = 0x900, tcd1 = 0x940, tcf0 = 0xb00;
const dma = 0x130, usart = 0x9a0;
const interrupts = [
  // Vector number, flag register, flag bit, level register, level shift
  [10, rtc + 3, 1, rtc + 2, 0], [11, rtc + 3, 2, rtc + 2, 2],
  [14, 0x80c, 1, 0x806, 0], [15, 0x80c, 2, 0x806, 2],
  [22, tcc1 + 12, 0x10, tcc1 + 7, 0], [53, 0xa4c, 1, 0xa46, 0],
  [77, tcd0 + 12, 1, tcd0 + 6, 0], [83, tcd1 + 12, 1, tcd1 + 6, 0],
  [90, usart + 1, 0x40, usart + 3, 2], [104, 0x6ac, 1, 0x6a9, 0],
  [108, tcf0 + 12, 1, tcf0 + 6, 0], [110, tcf0 + 12, 0x10, tcf0 + 7, 0],
];

export class WatchBoard {
  constructor(image, { eeprom = new Uint8Array(4096).fill(255) } = {}) {
    this.cpu = new XmegaCPU(image, { eeprom, directLoadTiming: 'avrxm', readModifyWrite: true });
    const { bus } = this.cpu;
    this.reg = new Uint8Array(0x1000);
    this.display = new WatchDisplay();
    this.scope = new ScopeInputs(this);
    this.rtcEdge = this.eventEdge = this.byteEdge = this.releaseTick = this.tcc0OverflowEdge = Infinity;
    this.tcc1Edge = Infinity;
    this.clockOrigin = this.tickOrigin = 0;
    this.ticksPerClock = resetClockTicks;
    this.nextEdge = Infinity;
    this.sleeping = false;
    this.cpu.onSleep = () => { this.sleeping = Boolean(this.reg[0x48] & 1); };
    this.cpu.onWatchdogReset = () => {}; // WDT is disabled in this profile.
    const fault = (reason, details) => this.cpu.fault(reason, details);
    // Nominal synthetic trim bytes for the unattached USB PHY and scope ADC.
    const signature = new Map([0x1a, 0x1b, 0x1c, 0x20, 0x21].map(addr => [addr, 0x80]));
    const nvm = new NVMController({ powerReduction: true, productionSignature: signature, timeBase: this,
      pageBuffer: new EEPROMPageBuffer(bus.eepromStorage) });
    nvm.register(bus.mmio, { fault, clock: () => this.cpu.cycles });
    // ATxmega256A3U datasheet, Programming Time: atomic EEPROM erase/write
    // takes typically 8 ms, timed by the internal 2 MHz oscillator.
    bus.attachEEPROM(nvm, { mappedWrites: true, programming: { eraseWriteCycles: 16_000, eraseBufferCycles: 64 } });
    this.gp = registerGeneralPurposeIO(bus.mmio);
    this.gpio = new GPIOController();
    this.gpio.register(bus.mmio, { fault });
    this.gpio.setInputSample('F', 255);
    this.gpio.setInputSample('C', 0);
    this.gpio.consumeMultiPinMask = () => {
      const mask = this.reg[0xb0];
      this.reg[0xb0] = 0;
      return mask;
    };
    this.registerIO();
    this.pmic = new PMIC({
      sources: interrupts.map(([vector, flag, bit, ctrl, shift]) => () => {
        const level = (this.reg[ctrl] >> shift) & 3;
        return level && (this.reg[flag] & bit) ? { vectorWord: vector * 2, level, flag, bit } : null;
      }),
      sourcesIdle: () => !this.irqPending,
      onAcknowledge: ({ flag, bit }) => {
        this.reg[flag] &= ~bit;
        this.refreshInterrupts();
      },
    });
    bus.attachPMIC(this.pmic);
  }

  refreshInterrupts() {
    this.irqPending = interrupts.some(([, flag, bit, ctrl, shift]) =>
      (this.reg[flag] & bit) && ((this.reg[ctrl] >> shift) & 3));
  }

  word(addr) { return this.reg[addr] | (this.reg[addr + 1] << 8); }
  setWord(addr, value) { this.reg[addr] = value; this.reg[addr + 1] = value >> 8; }
  ticks(cycle = this.cpu.cycles) { return this.tickOrigin + (cycle - this.clockOrigin) * this.ticksPerClock; }
  cycleAt(ticks) { return this.clockOrigin + Math.ceil((ticks - this.tickOrigin) / this.ticksPerClock); }
  deadlineTicks(startCycle, resetCycles) { return this.ticks(startCycle) + resetCycles * resetClockTicks; }

  registerIO() {
    const r = this.reg;
    const map = (address, handler) => this.cpu.mapMMIO(address, handler);
    const latch = (addr, update) => map(addr, {
      read: () => r[addr], write: (v, cycle) => { r[addr] = v; update?.(v, cycle); },
    });
    const flags = (addr, sync) => map(addr, {
      read: cycle => { sync?.(cycle); return r[addr]; },
      write: (v, cycle) => { sync?.(cycle); r[addr] &= ~v; this.refreshInterrupts(); },
    });
    const irq = addr => latch(addr, () => this.refreshInterrupts());
    // Power reduction, oscillator configuration, event muxes and port mapping
    for (const addr of [0x48, 0x52, 0x55, 0xb0, 0xb2, 0xb3, 0x64a, 0x64b, 0x68e, 0x6aa]) latch(addr);
    for (let i = 0; i < 7; i++) latch(0x70 + i);
    for (let i = 0; i < 8; i++) latch(0x180 + i);
    r[0xb2] = 0x10; r[0xb3] = 0x32;
    r[0x50] = 1;
    latch(0x50);
    map(0x51, { read: () => r[0x50] & 0x1f }); // Stable onboard clock sources
    // OSC.XOSCFAIL (XMEGA AU §7.10.4). The board supplies stable clocks,
    // so neither failure flag is raised. Enabled monitors stay on until reset.
    const xoscFail = 0x53;
    map(xoscFail, {
      read: () => r[xoscFail],
      write: (value, _cycle, granted) => {
        r[xoscFail] &= ~(value & 0x0a); // Write one to clear PLLFDIF / XOSCFDIF.
        if (granted) r[xoscFail] |= value & 0x05; // CCP-protected PLLFDEN / XOSCFDEN.
      },
    });
    map(0x40, { read: () => r[0x40], write: (v, edge, granted) => {
      if (!granted) return;
      if (v !== 0 && v !== 4) this.cpu.fault('Unsupported watch system clock');
      this.tickOrigin = this.ticks(edge);
      this.clockOrigin = edge;
      this.ticksPerClock = v === 0 ? resetClockTicks : 1;
      r[0x40] = v;
      this.schedule();
    } });
    map(0x80, { read: () => 0, write: (v, edge, granted) => {
      if (granted && (v & 2)) this.cpu.fault('Enabled watchdog is outside the watch profile');
    } });
    r[0x78] = 1; flags(0x78); // Power-on reset
    irq(0x6a9); flags(0x6ac);
    for (let vp = 0; vp < 4; vp++) {
      const port = () => 'ABCDEF'[(r[0xb2 + (vp >> 1)] >> (4 * (vp & 1))) & 15];
      for (const [offset, real] of [[0, 0], [1, 4], [2, 8]]) {
        map(0x10 + vp * 4 + offset, {
          read: edge => this.gpio.read(port(), real, edge),
          write: (v, edge) => this.gpio.write(port(), real, v, edge),
        });
      }
    }

    // Only the watch's external crystal / 1024 Hz RTC source is wired.
    const startRtc = (_, cycle) => {
      if (r[rtc] && (r[rtc] !== 2 || r[0x43] !== 3)) this.cpu.fault('Unsupported watch RTC clock');
      this.rtcEdge = r[rtc] ? this.ticks(cycle) + fastHz / 512 : Infinity;
      this.schedule();
    };
    latch(0x43, startRtc); latch(rtc, startRtc); irq(rtc + 2); flags(rtc + 3);
    for (const offset of [8, 9, 10, 11, 12, 13]) latch(rtc + offset);
    this.setWord(rtc + 10, 0xffff);
    latch(tcc1 + 3); // CTRLD selects restart on the logic probe's TX edges.
    for (const base of [0x800, tcc1, tcd0, tcd1, 0xa00, 0xa40, tcf0]) {
      this.setWord(base + 0x26, 0xffff);
      const timerLatch = base !== tcc1 ? latch : (addr, update) => map(addr, {
        read: cycle => { this.advanceTcc1(cycle); return r[addr]; },
        write: (v, cycle) => {
          this.advanceTcc1(cycle);
          r[addr] = v;
          this.scheduleTcc1(cycle);
          update?.(v, cycle);
          this.schedule();
        },
      });
      timerLatch(base, (_, cycle) => {
        this.scheduleEventClock(cycle);
        if (base === 0xa40) this.scope.configureClock(cycle);
        if (base === 0x800) {
          // Both the stopwatch and Diagnose feed TCC0 overflows into TCC1.
          const divider = timerClockDivisors[r[base]];
          const remaining = 1 + ((this.word(base + 0x26) - this.word(base + 0x20)) & 0xffff);
          this.tcc0OverflowEdge = divider ? (Math.floor(cycle / divider) + remaining) * divider : Infinity;
          this.schedule();
        }
      });
      for (const offset of [1, 4, 0x20, 0x21, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x2b, 0x36, 0x37]) timerLatch(base + offset);
      irq(base + 6); irq(base + 7);
      flags(base + 12, base === tcc1 ? cycle => this.advanceTcc1(cycle) : undefined);
      map(base + 9, { write: v => {
        if (v === 15 && !r[base]) {
          r.fill(0, base, base + 0x40);
          this.setWord(base + 0x26, 0xffff);
          this.refreshInterrupts();
        } else this.cpu.fault('Unsupported watch timer command');
      } });
    }

    // Synthetic inputs: 3 V supply/reference network and a 4.0 V battery.
    for (const addr of [0x200, 0x202, 0x204, 0x221, 0x240]) latch(addr);
    latch(0x201, (_, cycle) => this.scope.configureClock(cycle));
    flags(0x206);
    for (const offset of [0, 1]) map(0x210 + offset, { read: () => r[0x210 + offset] });
    latch(0x220, v => {
      if (!(v & 0x80)) return;
      if (r[0x221] !== 0x34 && r[0x221] !== 0x38) this.cpu.fault('Unsupported watch ADC input');
      this.setWord(0x210, r[0x221] === 0x34 ? 1365 : 1398);
      r[0x206] |= 1;
      r[0x220] &= 0x7f;
    });
    latch(0x100, v => {
      if (v & 0x40) {
        r.fill(0, 0x110, 0x150); // Reset all four channel register banks.
        this.scope.destinations.clear();
        r[0x100] = 0;
      }
      if (!(r[0x100] & 0x80)) this.byteEdge = Infinity;
      this.schedule();
    });
    for (const offset of [2, 3, 4, 5, 8, 9, 10, 12, 13, 14]) latch(dma + offset);
    latch(dma, (v, cycle) => this.startDisplay(v, cycle));
    for (const offset of [4, 5, 6, 7]) latch(usart + offset);
    irq(usart + 3);
    r[usart + 1] = 0x20; flags(usart + 1);
    this.scope.register(latch, flags);
  }

  startDisplay(value, edge) {
    const r = this.reg;
    if (value & 0x40) {
      r.fill(0, dma, dma + 16);
      this.scope.destinations.delete(dma);
      this.byteEdge = Infinity;
    } else if ((value & 0x80) && r[dma + 3] === 0x10) {
      this.scope.enableCapture(dma);
    } else if (value & 0x80) {
      const source = this.word(dma + 8) + (r[dma + 10] << 16);
      const length = this.word(dma + 4);
      if (value !== 0x84 || !(r[0x100] & 0x80) || r[dma + 2] !== 0x10 || r[dma + 3] !== 0x6c ||
          this.word(dma + 12) !== usart || r[dma + 14] || r[usart + 4] !== 8 || r[usart + 5] !== 0xc0 ||
          !length || source < 0x2000 || source + length > 0x6000)
        this.cpu.fault('Unsupported watch DMA channel 2 transfer');
      this.transfer = new Uint8Array(length);
      this.byteIndex = 0;
      this.byteClocks = 16 * (1 + this.word(usart + 6));
      this.byteEdge = edge + this.byteClocks;
    }
    this.schedule();
  }

  transferByte() {
    const source = this.word(dma + 8);
    this.transfer[this.byteIndex++] = this.cpu.sram[source - 0x2000];
    this.setWord(dma + 8, source + 1);
    this.setWord(dma + 4, this.transfer.length - this.byteIndex);
    if (this.byteIndex < this.transfer.length) { this.byteEdge += this.byteClocks; return; }
    if ((this.gpio.port('D').out & 0x25) === 0x25) this.display.receive(this.transfer);
    this.reg[dma] &= 0x7f;
    this.byteEdge = Infinity;
    this.reg[usart + 1] |= 0x40;
    this.refreshInterrupts();
  }

  scheduleEventClock(cycle) {
    const active = this.reg[tcd0] === 14 || this.reg[tcd1] === 14;
    if (!active) this.eventEdge = Infinity;
    else if (!Number.isFinite(this.eventEdge)) this.eventEdge = cycle + this.eventDivider();
    this.schedule();
  }
  eventDivider() {
    const mux = this.reg[0x186];
    if (mux !== 0x8d && mux !== 0x8f) this.cpu.fault('Unsupported watch event clock');
    return 2 ** (mux - 0x80);
  }
  count(base) {
    const old = this.word(base + 0x20), overflow = old === this.word(base + 0x26);
    const count = overflow ? 0 : (old + 1) & 0xffff;
    this.setWord(base + 0x20, count);
    if (overflow) this.reg[base + 12] |= 1;
    if (count === this.word(base + 0x28)) this.reg[base + 12] |= 0x10;
  }
  // The UART analyzer samples the TX probe in the TCC1 compare-A ISR.
  // Event-clocked modes still receive individual pulses through count().
  scheduleTcc1(cycle) {
    this.tcc1Clock = cycle;
    const divider = timerClockDivisors[this.reg[tcc1]];
    if (!divider) { this.tcc1Edge = Infinity; return; }
    const count = this.word(tcc1 + 0x20), period = this.word(tcc1 + 0x26), compare = this.word(tcc1 + 0x28);
    const top = count > period ? 0xffff : period;
    const match = compare > count && compare <= top;
    this.tcc1NextCount = match ? compare : 0;
    this.tcc1Edge = (Math.floor(cycle / divider) + (match ? compare : top + 1) - count) * divider;
  }
  advanceTcc1(cycle) {
    const divider = timerClockDivisors[this.reg[tcc1]];
    if (!divider) return;
    while (this.tcc1Edge <= cycle) {
      const count = this.tcc1NextCount;
      this.setWord(tcc1 + 0x20, count);
      if (count === 0) this.reg[tcc1 + 12] |= 1;
      if (count === this.word(tcc1 + 0x28)) this.reg[tcc1 + 12] |= 0x10;
      this.scheduleTcc1(this.tcc1Edge);
    }
    const ticks = Math.floor(cycle / divider) - Math.floor(this.tcc1Clock / divider);
    this.setWord(tcc1 + 0x20, this.word(tcc1 + 0x20) + ticks);
    this.tcc1Clock = cycle;
  }
  schedule() {
    this.nextEdge = Math.min(this.tcc0OverflowEdge, this.tcc1Edge, this.scope.edge, this.byteEdge, this.eventEdge, this.cycleAt(Math.min(this.rtcEdge, this.releaseTick)));
  }
  countSplit(base) {
    let lowUnderflow = false;
    for (let half = 0; half < 2; half++) {
      const count = base + 0x20 + half;
      if (this.reg[count] === 0) {
        this.reg[count] = this.reg[base + 0x26 + half];
        this.reg[base + 12] |= 1 << half;
        if (!half) lowUnderflow = true;
      } else this.reg[count]--;
    }
    return lowUnderflow;
  }
  advanceEvents() {
    const cycle = this.cpu.cycles;
    while (this.byteEdge <= cycle) this.transferByte();
    while (this.scope.edge <= cycle) this.scope.sample();
    if (this.tcc1Edge <= cycle) this.advanceTcc1(cycle);
    while (this.tcc0OverflowEdge <= cycle) {
      this.tcc0OverflowEdge += (1 + this.word(0x826)) * timerClockDivisors[this.reg[0x800]];
      this.reg[0x80c] |= 1;
      if (this.reg[0x180] === 0xc0 && this.reg[0x840] === 8) this.count(0x840);
    }
    while (this.eventEdge <= cycle) {
      if (this.reg[tcd0] === 14) {
        if (this.reg[tcd0 + 4] === 2) {
          if (this.countSplit(tcd0) && this.reg[0x187] === 0xd0 && this.reg[0x800] === 15) this.countSplit(0x800);
        } else this.count(tcd0);
      }
      if (this.reg[tcd1] === 14) this.count(tcd1);
      this.eventEdge += this.eventDivider();
    }
    const ticks = this.ticks();
    while (this.rtcEdge <= ticks) {
      const overflow = this.word(rtc + 8) === this.word(rtc + 10);
      const count = overflow ? 0 : (this.word(rtc + 8) + 1) & 0xffff;
      this.setWord(rtc + 8, count);
      if (overflow) {
        this.reg[rtc + 3] |= 1;
        if (this.reg[0x184] === 8 && this.reg[tcf0] === 12) this.count(tcf0);
      }
      if (count === this.word(rtc + 12)) this.reg[rtc + 3] |= 2;
      this.rtcEdge += fastHz / 512;
    }
    if (ticks >= this.releaseTick) { this.releaseTick = Infinity; this.setKeys(0); }
    this.refreshInterrupts();
    this.schedule();
  }
  setKeys(mask) {
    const port = this.gpio.port('F'), change = port.inputSample ^ (255 ^ mask);
    this.gpio.setInputSample('F', 255 ^ mask);
    if (change & this.reg[0x6aa]) this.reg[0x6ac] |= 1;
    this.refreshInterrupts();
  }
  press(pin) {
    if (!Number.isInteger(pin) || pin < 0 || pin > 7) throw new RangeError('Invalid watch key');
    this.setKeys(1 << pin);
    this.releaseTick = this.ticks() + fastHz * 0.12;
    this.schedule();
  }
  step() {
    if (this.sleeping && !this.pmic.pending(this.cpu.cycles)) {
      if (!Number.isFinite(this.nextEdge)) this.cpu.fault('Watch asleep without an active wake source');
      this.cpu.advanceCycles(Math.max(0, this.nextEdge - this.cpu.cycles));
    } else {
      this.sleeping = false;
      this.cpu.step(interactive);
    }
    if (this.cpu.cycles >= this.nextEdge) this.advanceEvents();
  }
  snapshot() {
    return { cycles: this.cpu.cycles, steps: this.cpu.steps, pcWord: this.cpu.pc,
      elapsedSeconds: this.ticks() / fastHz, clockHz: fastHz / this.ticksPerClock,
      frames: this.display.frames, pixelWrites: this.display.frames * 128 * 128 };
  }
}
