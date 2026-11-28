import assert from 'node:assert/strict';
import test from 'node:test';
import { twieAddressAck } from '../scripts/twie-input.mjs';
import { TWIMaster } from '../src/peripherals/twie.mjs';
import { runCombined } from '../verification/twie/master-read.mjs';

const rtcBytes = [1, 2, 3, 4, 5, 6, 7, 8];
const identifier = [0xa5, 0x5a, 0xc3, 0x3c, 0x96, 0x69, 0x87, 0x78];
const rtc = runCombined({ address: 0x6f, offset: 0, bytes: rtcBytes }).transfers;
const eui = runCombined({ address: 0x57, offset: 0xf0, bytes: identifier }).transfers;
const options = { repeatedReadAck: '0xDF', firstReadByte: '0x01', secondReadByte: '0x02', thirdReadByte: '0x03',
  additionalReadBytes: '0x04,0x05,0x06,0x07,0x08', euiRead: 'ack,ack,ack,0xA5',
  euiNextBytes: '0x5A,0xC3,0x3C,0x96,0x69,0x87,0x78' };
const request = { action: 'address', address: 0x6f, read: false, repeated: false };
const peer = (reply, changes = {}) => twieAddressAck('0xDE', '0x00', { ...options, afterEuiRtcAddress: reply, ...changes });

test('TWIE post-EUI RTC address requires a complete identifier and an explicit address response', () => {
  for (const reply of [null, true, '', '0xDE', 'ack,nack']) assert.throws(() => peer(reply));
  for (const euiNextBytes of [undefined, '0x00']) assert.throws(() => peer('ACK', { euiNextBytes }));
  assert.equal(peer(undefined).respond(request, [...rtc, ...eui]), undefined);
  for (const [spec, ack] of [['ACK', true], ['nAcK', false]]) {
    assert.deepEqual(peer(spec).report.rtcAfterEui, { addressByte: 0xde, ack });
    assert.equal(peer(spec).respond(request, [...rtc, ...eui]), ack);
    assert.equal(peer(spec).respond(request, []), true);
  }
});

test('TWIE post-EUI RTC response matches the two completed reads and only their immediate successor', () => {
  const input = peer('ack'), wire = [...rtc, ...eui];
  const ask = history => input.respond(request, history);
  for (const history of [rtc, eui, [...eui, ...rtc], wire.slice(0, -1), [...wire, { action: 'start' }], [...wire, ...rtc]]) {
    assert.equal(ask(history), undefined);
  }
  for (const change of [[1, { ack: false }], [5, { value: 0 }], [rtc.length - 2, { ack: true }],
      [rtc.length + 1, { addressByte: 0xde }], [rtc.length + 2, { value: 0 }], [rtc.length + 3, { action: 'start' }],
      [rtc.length + 4, { read: false }], [rtc.length + 6, { ack: false }], [wire.length - 3, { value: 0 }],
      [wire.length - 2, { ack: true }]]) {
    const [index, replacement] = change;
    assert.equal(ask(wire.map((event, i) => i === index ? { ...event, ...replacement } : event)), undefined);
  }
  for (const other of [{ ...request, repeated: true }, { ...request, read: true }, { ...request, address: 0x56 },
      { action: 'write', address: 0x6f, index: 0, value: 0 }]) assert.equal(input.respond(other, wire), undefined);
});

test('TWIE post-EUI RTC START commits the specified ACK or NACK and leaves the offset response open', () => {
  for (const ack of [true, false]) {
    const history = [...rtc, ...eui];
    const input = peer(ack ? 'ack' : 'nack');
    const master = new TWIMaster({ respond: r => input.respond(r, history), onTransfer: e => history.push(e) });
    master.access(1, 'MASTER.CTRLA', 'write', 0x78, 0);
    master.access(4, 'MASTER.STATUS', 'write', 1, 1);
    const start = history.at(-1).cycle + 1;
    master.access(6, 'MASTER.ADDR', 'write', 0xde, start);
    master.advanceTo(start + 9 * master.clockPeriod);
    assert.deepEqual(history.slice(-2).map(e => e.action), ['start', 'address']);
    assert.equal(history.at(-1).ack, ack);
    assert.equal(master.snapshot().phase, ack ? 'write' : 'nacked');
    if (ack) {
      const before = master.snapshot(), length = history.length;
      assert.throws(() => master.access(7, 'MASTER.DATA', 'write', 0, start + 100), { classification: 'TWI_UNKNOWN_ACK' });
      assert.deepEqual(master.snapshot(), before);
      assert.equal(history.length, length);
    }
  }
});
