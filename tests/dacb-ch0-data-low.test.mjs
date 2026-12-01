import assert from 'node:assert/strict';
import test from 'node:test';
import { DACBControl } from '../src/peripherals/dacb.mjs';
import { MMIORegistry } from '../src/peripherals/mmio-registry.mjs';

test('DACB CH0DATAL stages the low byte in TEMP and leaves the conversion register empty', () => {
  const dac = new DACBControl();
  const registers = new MMIORegistry();
  dac.register(registers);
  registers.handlers.get(0x0320).write(5, 1);
  const low = registers.handlers.get(0x0338);
  for (let value = 0; value < 256; value++) {
    low.write(value, 2 * value + 2);
    assert.equal(dac.temp, value);
    assert.equal(dac.ch0Data, 0);
    assert.equal(dac.status, 1);
  }
  assert.equal(low.read(514), 0);
  assert.equal(dac.temp, 0);
  const subset = new MMIORegistry();
  new DACBControl().register(subset, { mapCh0DataLow: false });
  assert.equal(subset.handlers.has(0x0338), false);
});
