import assert from 'node:assert/strict';
import test from 'node:test';
import { twieAddressAck } from '../scripts/twie-input.mjs';
import { TWIMaster } from '../src/peripherals/twie.mjs';
import { runCombined } from '../verification/twie/master-read.mjs';

const opening = runCombined({ address: 0x6f, offset: 0, bytes: [1, 2, 3, 4, 5, 6, 7, 8] }).transfers;
const identifier = [0xa5, 0x5a, 0xc3, 0x3c, 0x96, 0x69, 0x87, 0x78];
const eui = runCombined({ address: 0x57, offset: 0xf0, bytes: identifier }).transfers;
const rtcBytes = [0x85, 0x34, 0x12];
const rtc = runCombined({ address: 0x6f, offset: 0, bytes: rtcBytes }).transfers;
const hex = byte => '0x' + byte.toString(16).padStart(2, '0');
const options = { repeatedReadAck: '0xDF', firstReadByte: '0x01', secondReadByte: '0x02', thirdReadByte: '0x03',
  additionalReadBytes: '0x04,0x05,0x06,0x07,0x08', euiRead: 'ack,ack,ack,0xA5', euiNextBytes: identifier.slice(1).map(hex).join(','),
  afterEuiRtcAddress: 'ack', afterEuiRtcOffset: 'ack', afterEuiRtcReadAddress: 'ack' };
const input = (bytes, changes = {}) => twieAddressAck('0xDE', '0x00', { ...options, afterEuiRtcReadBytes: bytes, ...changes });
const read = index => ({ action: 'read', address: 0x6f, index });
const history = [...opening, ...eui];

test('RTC data after the identifier accepts every raw byte and requires its own read-address ACK', () => {
  for (const bad of ['', [], '0xF', '0x100', '0x01,,0x03', '0xGG', '0x02,']) assert.throws(() => input(bad));
  for (const ack of ['nack', undefined]) assert.throws(() => input('0x00', { afterEuiRtcReadAddress: ack }));
  const before = [...history, ...rtc.slice(0, 3)];
  assert.equal(input(undefined).respond(read(0), before), undefined);
  for (let byte = 0; byte < 256; byte++) {
    const peer = input(hex(byte));
    assert.deepEqual(peer.report.rtcAfterEui.readBytes, [byte]);
    assert.equal(peer.respond(read(0), before), byte);
    assert.equal(peer.respond(read(0), opening.slice(0, 3)), 1);
  }
});

test('RTC continuation bytes match only the configured transaction, index, bytes and prior master ACKs', () => {
  const peer = input(rtcBytes.map(hex).join(','));
  const beforeSecond = [...history, ...rtc.slice(0, 6)];
  const beforeThird = [...history, ...rtc.slice(0, 8)];
  assert.equal(peer.respond(read(1), beforeSecond), 0x34);
  assert.equal(peer.respond(read(2), beforeThird), 0x12);
  for (const [index, events] of [[2, beforeSecond], [0, beforeSecond], [3, [...history, ...rtc.slice(0, 10)]],
    [1, [...history, ...rtc.slice(0, 5), { ...rtc[5], value: 0 }]],
    [2, [...history, ...rtc.slice(0, 6), { ...rtc[6], ack: false }, rtc[7]]],
    [0, [...history, ...rtc, ...rtc.slice(0, 3)]], [0, [...history, ...rtc.slice(0, 2), { ...rtc[2], value: 1 }]]]) {
    assert.equal(peer.respond(read(index), events), undefined);
  }
});

test('TWIE exposes each new RTC byte on DATA and preserves the bus when the next byte is open', () => {
  const events = [...history], peer = input(rtcBytes.map(hex).join(','));
  const master = new TWIMaster({ respond: request => peer.respond(request, events), onTransfer: e => events.push(e) });
  const write = (index, value, cycle) => master.access(index, '', 'write', value, cycle);
  write(1, 0x78, 0);
  write(4, 1, 1);
  let cycle = eui.at(-1).cycle + 1;
  write(6, 0xde, cycle);
  cycle += 9 * master.clockPeriod + 1;
  write(7, 0, cycle);
  cycle += 9 * master.clockPeriod + 1;
  write(6, 0xdf, cycle);
  cycle += 17 * master.clockPeriod;
  for (const [i, byte] of rtcBytes.entries()) {
    assert.equal(master.access(7, '', 'read', null, cycle), byte);
    assert.deepEqual([events.at(-1).action, events.at(-1).index, events.at(-1).value], ['read', i, byte]);
    if (i + 1 < rtcBytes.length) {
      write(3, 2, ++cycle);
      cycle += 9 * master.clockPeriod;
    }
  }
  const state = master.snapshot(), length = events.length;
  assert.throws(() => write(3, 2, cycle + 1), { classification: 'TWI_UNKNOWN_DATA' });
  assert.equal(events.length, length);
  assert.deepEqual(master.snapshot(), state);
});
