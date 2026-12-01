import assert from 'node:assert/strict';
import test from 'node:test';
import { DACBControl } from '../src/peripherals/dacb.mjs';
import { MMIORegistry } from '../src/peripherals/mmio-registry.mjs';

test('DACB STATUS reports the enabled empty channels and resets with the DAC', () => {
  const dac = new DACBControl();
  const registry = new MMIORegistry();
  dac.register(registry);
  const status = registry.handlers.get(0x0325);
  const enable = registry.handlers.get(0x0320), select = registry.handlers.get(0x0321);
  assert.equal(status.read(0), 0);
  enable.write(5, 1);
  assert.equal(status.read(2), 1);
  select.write(0x40, 3);
  assert.equal(status.read(4), 3);
  enable.write(0, 5);
  assert.equal(status.read(6), 0);
  dac.reset();
  assert.equal(status.read(7), 0);
  assert.equal(status.write, undefined);
  const subset = new MMIORegistry();
  new DACBControl().register(subset, { mapStatus: false });
  assert.equal(subset.handlers.has(0x0325), false);
});
