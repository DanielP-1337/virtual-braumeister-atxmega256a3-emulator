import assert from 'node:assert/strict';
import test from 'node:test';
import { twieAddressAck } from '../scripts/twie-input.mjs';
import { TWIMaster } from '../src/peripherals/twie.mjs';
import { runCombined } from '../verification/twie/master-read.mjs';

const opening = runCombined({ address: 0x6f, offset: 0, bytes: [1,2,3,4,5,6,7,8] }).transfers;
const identifier = [0xa5,0x5a,0xc3,0x3c,0x96,0x69,0x87,0x78];
const eui = runCombined({ address: 0x57, offset: 0xf0, bytes: identifier }).transfers;
const options = { repeatedReadAck: '0xDF', firstReadByte: '0x01', secondReadByte: '0x02', thirdReadByte: '0x03',
  additionalReadBytes: '0x04,0x05,0x06,0x07,0x08', euiRead: 'ack,ack,ack,0xA5',
  euiNextBytes: '0x5A,0xC3,0x3C,0x96,0x69,0x87,0x78', afterEuiRtcAddress: 'ack', afterEuiRtcOffset: 'ack' };
const input = (response, changes = {}) => twieAddressAck('0xDE', '0x00', { ...options, afterEuiRtcReadAddress: response, ...changes });
const request = { action: 'address', address: 0x6f, read: true, repeated: true };
const wire = [...opening, ...eui, ...opening.slice(0, 3)];

test('Post-identifier RTC read address requires its own accepted offset and reports its explicit response', () => {
  for (const value of [null, true, '0xDF', 'ack,0x00']) assert.throws(() => input(value));
  for (const offset of [undefined, 'nack']) assert.throws(() => input('ACK', { afterEuiRtcOffset: offset }));
  assert.equal(input(undefined).respond(request, wire), undefined);
  for (const [value, ack] of [['ACK', true], ['nAcK', false]]) {
    const peer = input(value);
    assert.equal(peer.respond(request, wire), ack);
    assert.deepEqual(peer.report.rtcAfterEui, { addressByte: 0xde, ack: true, offset: 0, offsetAck: true,
      readAddressByte: 0xdf, readAddressAck: ack });
    assert.equal(peer.respond({ action: 'read', address: 0x6f, index: 0 }, wire), undefined);
  }
});

test('Post-identifier RTC read response applies only to the first repeated START after offset zero', () => {
  const peer = input('nack'), pointer = wire.at(-1);
  assert.equal(peer.respond(request, opening.slice(0, 3)), true);
  for (const change of [{ value: 0xf0 }, { index: 1 }, { ack: false }, { address: 0x57 }]) {
    assert.equal(peer.respond(request, [...wire.slice(0, -1), { ...pointer, ...change }]), undefined);
  }
  for (const different of [{ repeated: false }, { read: false }, { address: 0x57 }, { action: 'write' }]) {
    assert.equal(peer.respond({ ...request, ...different }, wire), undefined);
  }
  for (const history of [wire.slice(0, -1), [...wire, opening.at(-1)], [...wire, ...opening.slice(0, 3)]]) {
    assert.equal(peer.respond(request, history), undefined);
  }
});

test('TWIE commits a post-identifier read NACK and keeps a read ACK with unknown byte zero retryable', () => {
  for (const ack of [true, false]) {
    const peer = input(ack ? 'ack' : 'nack'), history = [...opening, ...eui], requests = [];
    const twi = new TWIMaster({ respond: req => { requests.push(req); return peer.respond(req, history); },
      onTransfer: event => history.push(event) });
    twi.access(1, 'MASTER.CTRLA', 'write', 0x78, 0);
    twi.access(4, 'MASTER.STATUS', 'write', 1, 1);
    let cycle = history.at(-1).cycle + 1;
    twi.access(6, 'MASTER.ADDR', 'write', 0xde, cycle);
    cycle += 9 * twi.clockPeriod + 1;
    twi.access(7, 'MASTER.DATA', 'write', 0, cycle);
    cycle += 9 * twi.clockPeriod + 1;
    twi.advanceTo(cycle);
    const before = twi.snapshot(), count = history.length;
    if (ack) {
      for (let attempt = 0; attempt < 2; attempt++) {
        assert.throws(() => twi.access(6, 'MASTER.ADDR', 'write', 0xdf, cycle), { classification: 'TWI_UNKNOWN_DATA' });
        assert.deepEqual(twi.snapshot(), before);
        assert.equal(history.length, count);
        assert.deepEqual(requests.at(-1), { action: 'read', address: 0x6f, index: 0 });
      }
    } else {
      twi.access(6, 'MASTER.ADDR', 'write', 0xdf, cycle);
      twi.advanceTo(cycle + 9 * twi.clockPeriod);
      assert.deepEqual(history.slice(count).map(e => e.action), ['repeated-start', 'address']);
      assert.deepEqual([history.at(-1).addressByte, history.at(-1).ack, twi.snapshot().phase], [0xdf, false, 'nacked']);
      assert.equal(requests.filter(r => r.action === 'read').length, 0);
    }
  }
});
