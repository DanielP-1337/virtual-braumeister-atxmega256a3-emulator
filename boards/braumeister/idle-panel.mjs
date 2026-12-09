// Operator playback for the verified 1.1.27 firmware. At a settled foreground
// dispatcher return, idle polls can wait for the next input or timer event.
// Button acquisition, RTC interrupts, ADC conversions, regulator decisions
// and screen transitions still run on the AVR. Single-step bypasses this path.
const schedulerWords = [0x45f5, 0x45f2, 0x432a, 0x3286, 0x30a8];
const processStates = new Set([101, 2015, 2030, 2300, 2310, 2410, 2501, 2510,
  2610, 2705, 2800, 2810, 2820, 2850, 2900, 2910, 2930, 2960, 3010, 3011, 3070,
  3080, 3400, 3450, 4006, 4007, 6010, 6111, 8101]);
const word = (ram, address) => ram[address - 0x2000] | (ram[address - 0x1fff] << 8);
function putWord(ram, address, value) {
  ram[address - 0x2000] = value;
  ram[address - 0x1fff] = value >>> 8;
}

export class PanelIdle {
  constructor() {
    this.previous = null;
  }

  advance(board, limit) {
    const { cpu: c, machine: m } = board, ram = c.sram, now = c.cycles;
    const state = word(ram, 0x3221), mode = word(ram, 0x4577);
    const observation = [state, mode, board.display.writes, m.gpio.ports.D.out, board.keys.queue.length];
    const unchanged = this.previous?.every((v, i) => v === observation[i]);
    this.previous = observation;
    if (!unchanged || !processStates.has(state) || mode || ram[0x2634] ||
        c.steps < c.interruptEnableStep || !(c.sreg & 0x80) || c.bus.interruptsInhibited() ||
        m.pmic.executingLevel || m.pmic.pending(now) || m.spic.busy || m.spie.busy ||
        m.twi.needsClock || m.adca.needsClock || m.nvm.activity.pending ||
        m.usartd0.interrupts.ctrla || m.port.unobservedPins || m.spic.selectUnresolved || m.spie.selectUnresolved) return false;
    const timer = m.timer.snapshot(now), counter = m.counter;
    if (timer.divider !== 256 || counter.per !== 125 || counter.cnt > counter.per || (m.timer.waveform?.ctrlb & 7) ||
        m.tcc0.intctrla !== 1 || !(m.pmic.ctrl & 1) || m.tcc0.overflowFlag) return false;
    const period = 126 * 256;
    const first = (Math.floor(now / 256) + (counter.cnt < 125 ? 125 - counter.cnt : 126)) * 256;
    const key = ram[0x2752], blink = word(ram, 0x456c);
    let end = limit;
    const ready = board.serial.f0ReadyAt();
    if (ready > now) end = Math.min(end, ready);
    // Keep an actual foreground poll on each half-second blink and when the
    // 250-tick sensor timer or any foreground countdown expires.
    let ticks = Math.min(125, blink >= 500 ? blink - 499 : blink + 1);
    for (const address of schedulerWords) {
      const value = word(ram, address);
      if (value > 0 && value <= 0x7fff) ticks = Math.min(ticks, value);
    }
    if (!word(ram, 0x3286) || blink > 1000 || key > 3 || ram[0x275c] !== (16 << key) ||
        (m.gpio.ports.F.dir & 0xf0) || m.gpio.ports.F.pinctrl.subarray(4).some(v => v & 0x40)) return false;
    // A real timer ISR samples a pressed key and handles bounce or repeats.
    const pendingKey = board.keys.queue.length || ram.subarray(0x10ed, 0x10f5).some(v => v);
    if (pendingKey) ticks = 1;
    // Leave the threshold interrupt itself pending for the normal PMIC. Only
    // intervening released-key timer ticks use the closed form below.
    const threshold = first + (ticks - 1) * period;
    end = Math.min(end, threshold);
    if (end <= now + 64) return false;
    const folded = end > first ? Math.min(ticks - 1, Math.ceil((end - first) / period)) : 0;
    if (folded) {
      for (const address of schedulerWords) {
        const value = word(ram, address);
        if (value > 0 && value <= 0x7fff) putWord(ram, address, Math.max(0, value - folded));
      }
      const nextBlink = (blink - folded + 1001) % 1001;
      putWord(ram, 0x456c, nextBlink);
      putWord(ram, 0x357c, Number(nextBlink >= 500));
      ram[0x2752] = (key + folded) & 3;
      ram[0x275c] = 16 << ram[0x2752];
      m.timer.advanceTo(first + (folded - 1) * period);
      m.tcc0.overflowFlag = false;
    }
    c.advanceCycles(end - now);
    board.updateClock();
    m.advance(end);
    m.timer.advanceTo(end);
    // Run the dispatcher after an external event; it may change phase, sample
    // the ADC or repaint even when the previous pair of polls was identical.
    if (end === threshold || end === board.lastClockEdge) this.previous = null;
    return true;
  }
}
