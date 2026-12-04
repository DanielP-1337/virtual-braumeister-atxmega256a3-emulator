// Taken delay-loop iterations only. Run the last iteration literally so that
// all arithmetic flags, including chained zero and half-carry, come from the CPU.
// The board supplies stable external inputs between instruction boundaries.
const verifiedLoops = new Map([
  [0x135dd, [24, 25, 18]], [0x7dfc, [27, 18, 24]],
  [0xe1d0, [24, 25, 18]], [0x7e95, [25, 26, 27]],
  [0xde5d, [24, 25]],
]);

function stableSpi(spi) {
  return !spi.busy && !spi.selectUnresolved && (!spi.needsClock || spi.selectLevel() === 'output');
}

function horizon(board, limit) {
  const m = board.machine, c = board.cpu, now = c.cycles;
  if (!stableSpi(m.spic) || !stableSpi(m.spie) || m.twi.needsClock || m.adca.needsClock ||
      m.nvm.activity.pending || m.nvm.operation || m.port.unobservedPins || (m.port.int0Mask & ~4)) return now;
  if (!(c.sreg & 0x80)) return limit;
  if (c.steps < c.interruptEnableStep || c.bus.interruptsInhibited() ||
      m.pmic.pending(now) || m.usartd0.interrupts.ctrla || m.pmic.lastLevelWrite === now) return now;
  const ready = board.serial.f0ReadyAt();
  let end = Math.min(limit, ready > now ? ready : Infinity);
  const { divider } = m.timer.snapshot(now);
  if (divider && (m.tcc0.intctrla & 3)) {
    if (m.tcc0.overflowFlag || (m.timer.waveform?.ctrlb & 7)) return now;
    const { cnt, per } = m.counter;
    const wrap = (cnt > per ? 65535 : per) - cnt + 1;
    const toTop = cnt < per ? per - cnt : wrap + per;
    end = Math.min(end, (Math.floor(now / divider) + toTop) * divider);
  }
  return end;
}

export function advanceCountedWait(board, limit) {
  const c = board.cpu, regs = verifiedLoops.get(c.pc);
  if (!regs) return false;
  const wide = regs.length === 3;
  const instructions = wide ? 4 : 2, clocks = wide ? 5 : 4;
  const value = c.r[regs[0]] + 256 * c.r[regs[1]] + (wide ? 65536 * c.r[regs[2]] : 0);
  const count = Math.min(value - 1, Math.floor((horizon(board, limit) - c.cycles) / clocks));
  if (count < 4) return false;
  const skipped = count - 1, remaining = value - skipped;
  for (let i = 0; i < regs.length; i++) c.r[regs[i]] = remaining >>> (8 * i);
  c.steps += skipped * instructions;
  c.advanceCycles(skipped * clocks);
  board.machine.advance(c.cycles);
  for (let i = 0; i < instructions; i++) board.step();
  return true;
}
