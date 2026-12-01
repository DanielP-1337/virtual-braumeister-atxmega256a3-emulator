import assert from 'node:assert/strict';
import test from 'node:test';
import { MMIORegistry } from '../src/peripherals/mmio-registry.mjs';
import { restoreForegroundTimer } from '../verification/menu/foreground-timer.mjs';

test('TCD0 foreground restore keeps both compare channels, shared TEMP and power-on prescaler phase', () => {
  const mmio = new MMIORegistry(), events = [];
  const state = { clock: { ctrla: 4, divider: 8 }, ctrlb: 0xc3, cnt: 2, per: 3, temp: 0x55,
    compare: { ccc: 12, cccbuf: 12, cccbv: false, ccd: 4, ccdbuf: 8, ccdbv: true, lupd: false, temp: 0x55 } };
  const timer = restoreForegroundTimer({ bus: { mmio }, pc: 7 }, 'TCD0', 101, state, event => events.push(event));
  assert.deepEqual(timer.snapshotAt(2), state);
  assert.equal(timer.snapshotAt(3).cnt, 3);
  assert.equal(timer.outputSource('D', 2), 'TCD0.OC0C');
  assert.equal(timer.outputSource('D', 4), null);
  mmio.handlers.get(0x093c).write(0x56, 4);
  assert.equal(timer.snapshotAt(4).compare.cccbuf, 12);
  mmio.handlers.get(0x093d).write(0x05, 5);
  const pending = timer.snapshotAt(10);
  assert.deepEqual([pending.cnt, pending.compare.cccbv, pending.compare.cccbuf, pending.compare.ccc], [3, true, 0x556, 12]);
  const updated = timer.snapshotAt(11);
  assert.deepEqual([updated.cnt, updated.compare.ccc, updated.compare.ccd, updated.compare.cccbv, updated.compare.ccdbv], [0, 0x556, 8, false, false]);
  mmio.handlers.get(0x0900).write(2, 12);
  assert.equal(timer.snapshotAt(13).cnt, 1);
  assert.deepEqual(events.map(e => [e.pcWord, e.register, e.cycle]), [[7, 'CCCBUFL', 105], [7, 'CCCBUFH', 106], [7, 'CTRLA', 113]]);
});
