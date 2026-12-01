import assert from 'node:assert/strict';
import { TC0Clock } from '../../src/peripherals/tc0-clock.mjs';
import { TC0Counter } from '../../src/peripherals/tc0-counter.mjs';
import { TC0WaveformControl } from '../../src/peripherals/tc0-ctrlb.mjs';
import { TCD1Period } from '../../src/peripherals/tcd1-period.mjs';

// The foreground clock starts at zero at the cold checkpoint. Timer prescaler
// edges remain aligned with power-on even when firmware changes the divider.
function timerRegistry(mmio, origin) {
  return {
    handlers: mmio.handlers,
    map(address, handler) {
      mmio.map(address, {
        read: cycle => handler.read(origin + cycle),
        write: (value, cycle) => handler.write(value, origin + cycle),
      });
    },
  };
}

export function snapshotTimer(counter, absoluteCycle) {
  const clock = counter.clock.snapshot(absoluteCycle);
  const waveform = counter.waveform ?? counter.clock.waveform;
  return { clock, ctrlb: waveform.ctrlb, cnt: counter.cnt, per: counter.per,
    temp: counter.temp, compare: counter.compare.snapshotAll() };
}

export function restoreForegroundTimer(cpu, name, origin, state, onAccess) {
  assert.ok(Number.isSafeInteger(origin) && origin >= 0);
  assert.ok(name === 'TCD0' || name === 'TCD1');
  const registry = timerRegistry(cpu.bus.mmio, origin);
  const wiring = { context: () => ({ pcWord: cpu.pc }), fault: (message, details) => cpu.fault(message, details) };
  let counter;
  if (name === 'TCD0') {
    counter = new TC0Counter(name, { onAccess });
    const clock = new TC0Clock(name, { counter, onAccess });
    const waveform = new TC0WaveformControl(name, { clock, onAccess });
    counter.register(registry, { ...wiring, mapCounter: false, mapPeriod: true, mapCompareC: true, mapCompareD: true });
    clock.register(registry, wiring);
    waveform.register(registry, wiring);
  } else {
    counter = new TCD1Period({ onAccess });
    counter.register(registry, { ...wiring, mapCompareA: true, mapCompareB: true, mapCtrlb: true, mapCtrla: true });
  }
  const clock = counter.clock, waveform = counter.waveform ?? clock.waveform;
  clock.lastCycle = origin;
  clock.ctrla = state.clock.ctrla;
  waveform.ctrlb = state.ctrlb;
  counter.cnt = state.cnt;
  counter.per = state.per;
  counter.temp = state.temp;
  const bank = counter.compare;
  bank.lupd = state.compare.lupd;
  for (const { active, buffer, valid } of bank.channels) {
    bank[active] = state.compare[active];
    bank[buffer] = state.compare[buffer];
    bank[valid] = state.compare[valid];
  }
  assert.deepEqual(snapshotTimer(counter, origin), state);
  return {
    snapshotAt: relativeCycle => snapshotTimer(counter, origin + relativeCycle),
    outputSource: (port, pin) => waveform.outputSource(port, pin),
  };
}
