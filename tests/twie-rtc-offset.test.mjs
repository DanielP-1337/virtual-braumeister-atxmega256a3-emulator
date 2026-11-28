import assert from 'node:assert/strict';
import test from 'node:test';
import { twieAddressAck } from '../scripts/twie-input.mjs';
import { TWIMaster } from '../src/peripherals/twie.mjs';
import { runCombined } from '../verification/twie/master-read.mjs';

const bytes = [1, 2, 3, 4, 5, 6, 7, 8];
const identifier = [0xa5, 0x5a, 0xc3, 0x3c, 0x96, 0x69, 0x87, 0x78];
const opening = runCombined({ address: 0x6f, offset: 0, bytes }).transfers;
const eui = runCombined({ address: 0x57, offset: 0xf0, bytes: identifier }).transfers;
const options = { repeatedReadAck: '0xDF', firstReadByte: '0x01', secondReadByte: '0x02', thirdReadByte: '0x03',
  additionalReadBytes: '0x04,0x05,0x06,0x07,0x08', euiRead: 'ack,ack,ack,0xA5',
  euiNextBytes: '0x5A,0xC3,0x3C,0x96,0x69,0x87,0x78', afterEuiRtcAddress: 'ack' };
const offset = { action: 'write', address: 0x6f, value: 0, index: 0 };
const input = (reply, changes = {}) => twieAddressAck('0xDE', '0x00', { ...options, afterEuiRtcOffset: reply, ...changes });
const beforeOffset = [...opening, ...eui, ...opening.slice(0, 2)];

test('Post-identifier RTC offset accepts an explicit ACK or NACK only after its own address ACK', () => {
  for (const value of [false, '', '0x00', 'ACK,NACK']) assert.throws(() => input(value));
  for (const address of [undefined, 'nack']) assert.throws(() => input('ack', { afterEuiRtcAddress: address }));
  assert.equal(input(undefined).respond(offset, beforeOffset), undefined);
  for (const [value, ack] of [['ACK', true], ['nAcK', false]]) {
    assert.deepEqual(input(value).report.rtcAfterEui, { addressByte: 0xde, ack: true, offset: 0, offsetAck: ack });
    assert.equal(input(value).respond(offset, beforeOffset), ack);
  }
});

test('Post-identifier RTC offset is scoped to one transfer, byte index and acknowledged wire history', () => {
  const peer = input('nack');
  assert.equal(peer.respond(offset, opening.slice(0, 2)), true);
  for (const history of [eui, [...opening, ...eui], beforeOffset.slice(0, -1), [...beforeOffset, opening[2]],
      [...beforeOffset, opening.at(-1), ...opening.slice(0, 2)],
      [...opening, ...eui, { action: 'repeated-start' }, opening[1]],
      [...opening, ...eui, opening[0], { ...opening[1], ack: false }],
      [...opening, ...eui.slice(0,-3), { ...eui.at(-3), value: 0 }, ...eui.slice(-2), ...opening.slice(0, 2)]]) {
    assert.equal(peer.respond(offset, history), undefined);
  }
  for (const other of [{ value: 1 }, { index: 1 }, { address: 0x57 }, { action: 'read' }]) {
    assert.equal(peer.respond({ ...offset, ...other }, beforeOffset), undefined);
  }
});

test('TWIE emits both post-identifier RTC offset outcomes and leaves the following peer query open', () => {
  for (const ack of [true, false]) {
    const history = [...opening, ...eui];
    const peer = input(ack ? 'ack' : 'nack');
    const twi = new TWIMaster({ respond: r => peer.respond(r, history), onTransfer: e => history.push(e) });
    twi.access(1, 'MASTER.CTRLA', 'write', 0x78, 0);
    twi.access(4, 'MASTER.STATUS', 'write', 1, 1);
    const start = history.at(-1).cycle + 1;
    twi.access(6, 'MASTER.ADDR', 'write', 0xde, start);
    const endAddress = start + 9 * twi.clockPeriod;
    twi.advanceTo(endAddress);
    twi.access(7, 'MASTER.DATA', 'write', 0, endAddress + 1);
    twi.advanceTo(endAddress + 1 + 9 * twi.clockPeriod);
    const last = history.at(-1);
    assert.deepEqual([last.action, last.index, last.value, last.ack], ['write', 0, 0, ack]);
    assert.equal(Boolean(twi.snapshot().status & 0x10), !ack);
    assert.equal(peer.respond({ action: 'address', address: 0x6f, read: true, repeated: true }, history), undefined);
    assert.equal(peer.respond({ ...offset, index: 1 }, history), undefined);
  }
});
