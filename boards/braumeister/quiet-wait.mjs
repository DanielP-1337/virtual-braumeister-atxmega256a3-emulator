// BrewControl 1.1.27. Fold taken SBIW/BRNE pairs only while all external observations are stable.
// The final loop iteration and any pair that straddles an interrupt remain literal.
function idleSpi(spi) {
  return !spi.busy && !spi.selectUnresolved && (!spi.needsClock || spi.selectLevel() === 'output');
}
export function advanceQuietWait(m, state, limit) {
  const {cpu, timer, counter} = m, pc = cpu.pc, now = cpu.cycles;
  if (pc !== 0x13499 && pc !== 0x134b3) return 0;
  const a = 2 * pc;
  if (!cpu.present[a] || !cpu.present[a+1] || !cpu.present[a+2] || !cpu.present[a+3] ||
      cpu.flash[a] !== 0x31 || cpu.flash[a+1] !== 0x97 || cpu.flash[a+2] !== 0xf1 || cpu.flash[a+3] !== 0xf7) return 0;
  const z = cpu.pair(30);
  if (z < 3 || z > 7999 || !(cpu.sreg & 0x80) || m.pmic.executingLevel ||
      cpu.steps < cpu.interruptEnableStep || cpu.bus.interruptsInhibited() ||
      !idleSpi(m.spic) || !idleSpi(m.spie) || m.twi.needsClock || m.adca.needsClock ||
      m.nvm.activity.pending || m.nvm.operation || state.strict || state.d0Level() ||
      m.port.unobservedPins || (m.port.int0Mask & ~4) || now < 4_707_005 || now >= (state.endCycle ?? 8e9) ||
      m.pmic.pending(now)) return 0;
  const {divider} = timer.snapshot(now);
  if (!divider || !(m.tcc0.intctrla & 3) || m.tcc0.overflowFlag || (timer.waveform?.ctrlb & 7)) return 0;
  const firstWrap = (counter.cnt > counter.per ? 0xffff : counter.per) - counter.cnt + 1;
  const firstTop = counter.cnt < counter.per ? counter.per - counter.cnt : firstWrap + counter.per;
  const overflow = (Math.floor(now/divider) + firstTop)*divider;
  const f0Ready = state.f0ReadyAt();
  const boundary = Math.min(overflow, f0Ready > now ? f0Ready : Infinity, limit, state.endCycle ?? 8e9);
  const pairs = Math.min(z-1, Math.floor((boundary-now)/4));
  if (pairs < 2) return 0;
  cpu.setPair(30,z-pairs);
  cpu.sreg &= 0xe0;
  cpu.steps += 2*pairs;
  cpu.advanceCycles(4*pairs);
  m.advance(cpu.cycles);
  return pairs;
}
