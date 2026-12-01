import assert from 'node:assert/strict';
import test from 'node:test';
import { DACBControl } from '../src/peripherals/dacb.mjs';
import { MMIORegistry } from '../src/peripherals/mmio-registry.mjs';

test('DACB CH0DATAH commits twelve aligned bits and the paired read latches its high byte', () => {
  const dac = new DACBControl(), registry = new MMIORegistry();
  dac.register(registry);
  const at = address => registry.handlers.get(address);
  at(0x0320).write(5, 0);
  let cycle = 0;
  for (const left of [0, 1]) {
    at(0x0322).write(8 | left, ++cycle);
    for (let code = 0; code < 4096; code++) {
      const word = left ? code << 4 : code;
      at(0x0338).write((word & 0xff) | (left ? 15 : 0), ++cycle);
      at(0x0339).write((word >>> 8) | (left ? 0 : 0xf0), ++cycle);
      assert.equal(dac.ch0Data, code);
      assert.equal(dac.ch0LastStart, cycle);
      assert.equal(at(0x0338).read(++cycle), word & 0xff);
      assert.equal(at(0x0339).read(++cycle), word >>> 8);
      assert.equal(at(0x0325).read(++cycle), 1);
    }
  }
  dac.reset();
  assert.deepEqual(dac.dataSnapshot(), { status: 0, temp: 0, ch0Data: 0, ch0Pending: false, ch0LastStart: null });
});

test('DACB retains event-triggered writes, allows replacement and spaces automatic starts at the reset interval', () => {
  const dac = new DACBControl(), registry = new MMIORegistry();
  dac.register(registry);
  const at = address => registry.handlers.get(address);
  at(0x0321).write(1, 0);
  at(0x0320).write(5, 1);
  at(0x0338).write(0x2e, 2);
  at(0x0339).write(8, 3);
  assert.equal(dac.ch0Data, 0x82e);
  assert.equal(at(0x0325).read(4), 0);
  at(0x0339).write(2, 5);
  assert.equal(dac.ch0Data, 0x22e);
  assert.equal(dac.ch0LastStart, null);
  at(0x0321).write(0, 9);
  assert.equal(at(0x0325).read(9), 1);
  assert.equal(dac.ch0LastStart, 9);
  at(0x0339).write(3, 9);
  assert.equal(at(0x0325).read(9), 0);
  assert.equal(at(0x0325).read(10), 1);
  assert.equal(dac.ch0LastStart, 10);
  const subset = new MMIORegistry();
  new DACBControl().register(subset, { mapCh0DataHigh: false });
  assert.equal(subset.handlers.has(0x0339), false);
});
