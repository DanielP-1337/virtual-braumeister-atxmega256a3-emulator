import assert from 'node:assert/strict';
import test from 'node:test';
import { MMIORegistry } from '../src/peripherals/mmio-registry.mjs';
import { restoreForegroundTimer } from '../verification/menu/foreground-timer.mjs';

test('TCD1 foreground restore keeps its own TEMP, update lock and B channel independent of TCD0', () => {
  const mmio = new MMIORegistry(), cpu = { bus: { mmio }, pc: 0 };
  const common = { clock: { ctrla: 1, divider: 1 }, cnt: 1, per: 3 };
  const d0 = restoreForegroundTimer(cpu, 'TCD0', 99, { ...common, ctrlb: 0xc3, temp: 0x87,
    compare: { ccc: 13, cccbuf: 37, cccbv: true, ccd: 22, ccdbuf: 22, ccdbv: false, lupd: false, temp: 0x87 } });
  const d1 = restoreForegroundTimer(cpu, 'TCD1', 99, { ...common, ctrlb: 0x33, temp: 0x43,
    compare: { cca: 13, ccabuf: 13, ccabv: false, ccb: 14, ccbbuf: 29, ccbbv: true, lupd: true, temp: 0x43 } });
  mmio.handlers.get(0x0978).write(0x45, 1);
  mmio.handlers.get(0x0979).write(0x03, 2);
  assert.equal(d1.outputSource('D', 4), 'TCD1.OC1A');
  assert.equal(d1.outputSource('D', 2), null);
  const locked = d1.snapshotAt(3);
  assert.deepEqual([locked.cnt, locked.compare.cca, locked.compare.ccabuf, locked.compare.ccabv, locked.compare.ccb],
    [0, 13, 0x345, true, 14]);
  const neighbor = d0.snapshotAt(3);
  assert.deepEqual([neighbor.cnt, neighbor.temp, neighbor.compare.ccc, neighbor.compare.cccbv], [0, 0x87, 37, false]);
  mmio.handlers.get(0x0948).write(2, 4);
  const updated = d1.snapshotAt(7);
  assert.deepEqual([updated.cnt, updated.temp, updated.compare.cca, updated.compare.ccb, updated.compare.ccabv, updated.compare.ccbbv],
    [0, 0x45, 0x345, 29, false, false]);
});
