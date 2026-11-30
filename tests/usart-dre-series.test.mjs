import assert from 'node:assert/strict';
import test from 'node:test';
import {parseDreObservation, USARTF0Control, USARTF0_CTRLB, USARTF0_DATA} from '../src/peripherals/usart.mjs';

test('Each observation in a DRE sequence concerns a distinct accepted DATA write', () => {
  const input = parseDreObservation('200:210:busy:220:empty,220:227:busy,245:252:empty');
  assert.equal(input.observations.length, 3);
  assert.ok(Object.isFrozen(input.observations));
  for (const invalid of [
    '200:205:busy,200:205:empty', '200:205:busy,205:207:empty', '200:208:empty,207:210:empty',
    '200:205:busy:215:empty,210:211:busy', '200:205:empty,', ',200:205:empty',
  ]) assert.throws(() => parseDreObservation(invalid));
});

test('A new queued character uses its own DRE observations and expires the previous ones', () => {
  const observed = parseDreObservation('200:205:busy:210:empty,214:216:busy:220:empty');
  const device = new USARTF0Control({frameFormat: () => ({mode:'asynchronous',dataBits:8}), dreObservation:observed});
  const handlers = new Map();
  device.register({handlers, map: (address, handler) => handlers.set(address, handler)},
    {mapTransmitData:true, mapTransmitQueue:true});
  const write = (byte, cycle) => handlers.get(USARTF0_DATA).write(byte, cycle);
  handlers.get(USARTF0_CTRLB).write(0x18, 12);
  write(0x0A, 100);
  write(0x68, 200);
  assert.deepEqual([205,207,210].map(t => device.dataRegisterEmptyAt(t)), [false,null,true]);
  write(0x67, 214);
  write(0x41, 215);
  assert.equal(device.unresolvedQueuedFrame, 0x67);
  assert.deepEqual([216,218,220].map(t => device.dataRegisterEmptyAt(t)), [false,null,true]);
  write(0x42, 222);
  assert.equal(device.unresolvedQueuedFrame, 0x42);
  assert.equal(device.dataRegisterEmptyAt(300), null);
  device.reset();
  assert.equal(device.transmitBufferEmpty, true);
});
