// Taken delay-loop iterations only. Run the last iteration literally so that
// all arithmetic flags, including chained zero and half-carry, come from the CPU.
// The board supplies stable external inputs between instruction boundaries.
const verifiedLoops = new Map([
  [0x135dd, [24, 25, 18]], [0x7dfc, [27, 18, 24]],
  [0xe1d0, [24, 25, 18]], [0x7e95, [25, 26, 27]], [0xdab7, [18, 24, 25]],
  [0xde5d, [24, 25]], [0xdedc, [24, 25]], [0x109f2, [24, 25]], [0x814a, [24, 25]],
]);

function stableSpi(spi) {
  return !spi.busy && !spi.selectUnresolved && (!spi.needsClock || spi.selectLevel() === 'output');
}

export function quietHorizon(board, limit, allowNvm = false, allowAdc = false) {
  const m = board.machine, c = board.cpu, now = c.cycles;
  if (!stableSpi(m.spic) || !stableSpi(m.spie) || (!allowAdc && m.adca.needsClock) ||
      (!allowNvm && (m.nvm.activity.pending || m.nvm.operation)) || m.port.unobservedPins || (m.port.int0Mask & ~4)) return now;
  if (m.twi.needsClock) limit = Math.min(limit, m.twi.timeline[0].cycle);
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
  const count = Math.min(value - 1, Math.floor((quietHorizon(board, limit) - c.cycles) / clocks));
  if (count < 4) return false;
  const skipped = count - 1, remaining = value - skipped;
  for (let i = 0; i < regs.length; i++) c.r[regs[i]] = remaining >>> (8 * i);
  c.steps += skipped * instructions;
  c.advanceCycles(skipped * clocks);
  board.machine.advance(c.cycles);
  for (let i = 0; i < instructions; i++) board.step();
  return true;
}

// LDD r19,Z+15 / SBRC r19,7 / RJMP. During EEPROM programming R19 holds
// the same BUSY status until the NVM deadline. Leave that final read literal.
export function advanceNvmPoll(board, limit) {
  const c = board.cpu, nvm = board.machine.nvm;
  const direct = c.pc === 0x13d7b || c.pc === 0x13d8f;
  if ((!direct && c.pair(30) !== 0x1c0) || !nvm.operation || !nvm.activity.pending) return false;
  const end = Math.min(quietHorizon(board, limit, true), nvm.activity.pending.completeCycle - 1);
  const rounds = Math.floor((end - c.cycles) / 5);
  if (rounds < 2) return false;
  c.r[direct ? 24 : 19] = nvm.activity.status;
  c.steps += 3 * rounds;
  c.advanceCycles(5 * rounds);
  board.machine.advance(c.cycles);
  return true;
}

export function advanceAdcPoll(board, limit) {
  const c = board.cpu, adc = board.machine.adca, pending = adc.conversion?.pending;
  if (!pending || adc.ch0Intflags || c.cycles >= pending.lastComplete) return false;
  const end = Math.min(quietHorizon(board, limit, false, true), pending.lastComplete - 1);
  // The firmware delays with LDI/DEC/BRNE and then samples ADCA.INTFLAGS.
  const count = Math.floor((end - c.cycles) / 69);
  if (count < 2) return false;
  c.r[24] = 0;
  c.sreg = (c.sreg & 0xe1) | 2;
  c.steps += count * 47;
  c.advanceCycles(count * 69);
  board.machine.advance(c.cycles);
  return true;
}

export function advanceByteWait(board, limit) {
  const c = board.cpu;
  const n = Math.min(c.r[18] - 1, Math.floor((quietHorizon(board, limit) - c.cycles) / 3));
  if (n < 3) return false;
  c.r[18] -= n - 1;
  c.steps += 2 * (n - 1);
  c.advanceCycles(3 * (n - 1));
  board.machine.advance(c.cycles);
  board.step(); board.step();
  return true;
}
