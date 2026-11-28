import assert from 'node:assert/strict';
import test from 'node:test';
import { twieAddressAck } from '../scripts/twie-input.mjs';
import { MMIORegistry } from '../src/peripherals/mmio-registry.mjs';
import { TWIMaster } from '../src/peripherals/twie.mjs';
import { runCombined } from '../verification/twie/master-read.mjs';

const rtc = { repeatedReadAck: '0xDF', firstReadByte: '0x00', secondReadByte: '0x00', thirdReadByte: '0x00',
  additionalReadBytes: '0x00,0x00,0x00,0x00,0x00' };
const rtcWire = runCombined({ address: 0x6f, offset: 0, bytes: Array(8).fill(0) }).transfers;
const bytes = [0xa5, 0x00, 0xff, 0x81, 0x44, 0x05, 0xc2, 0x37];
const euiWire = runCombined({ address: 0x57, offset: 0xf0, bytes }).transfers;
const hex = value => '0x' + value.toString(16).padStart(2, '0');
const peer = (next, plan = 'ack,ack,ack,0xA5') =>
  twieAddressAck('0xDE', '0x00', { ...rtc, euiRead: plan, euiNextBytes: next });

test('TWIE continuation accepts finite EUI bytes after an explicit first byte', () => {
  for (const spec of [null, false, '', '0x1', '0x100', '0x05,', '0x00,,0x01', Array(8).fill('0x00').join(',')]) {
    assert.throws(() => peer(spec));
  }
  for (const plan of ['ack', 'ack,nack', 'ack,ack,nack', 'ack,ack,ack']) assert.throws(() => peer('0x01', plan));
  assert.throws(() => twieAddressAck('0xDE', '0x00', { ...rtc, euiNextBytes: '0x01' }));
  assert.deepEqual(peer('0x00,0xfF').report.euiRead.additionalBytes, [0, 255]);
  assert.equal(peer(undefined).report.euiRead.additionalBytes, undefined);
});

test('TWIE continuation matches each prior EUI byte and the master ACKs in the current transaction', () => {
  const input = peer(bytes.slice(1).map(hex).join(','));
  for (let index = 1; index < bytes.length; index++) {
    const request = { action: 'read', address: 0x57, index };
    const before = euiWire.slice(0, 4 + 2 * index);
    const ask = transfer => input.respond(request, [...rtcWire, ...transfer]);
    assert.equal(ask(before), bytes[index]);
    assert.equal(ask([...before, { action: 'stop' }]), undefined);
    assert.equal(ask(before.slice(0, -1)), undefined);
    for (const [at, change] of [[1, {ack:false}], [2, {value:0}], [3, {action:'start'}], [4, {addressByte:0xdf}],
      [5, {value:0x80}], [before.length - 1, {index}], ...(index >= 2 ? [[6, {ack:false}]] : [])]) {
      assert.equal(ask(before.map((event, i) => i === at ? {...event, ...change} : event)), undefined);
    }
    assert.equal(input.respond({ ...request, address: 0x6f }, [...rtcWire, ...before]), undefined);
  }
  assert.equal(input.respond({ action: 'read', address: 0x57, index: 1 }, [...rtcWire, ...euiWire, ...euiWire.slice(0, 6)]), undefined);
});

test('TWIE continuation commits one master ACK per supplied byte and can retry an open receive', () => {
  for (const length of [2, 3, 4, 8]) {
    let input = peer(bytes.slice(1, length).map(hex).join(','));
    const history = [...rtcWire], mmio = new MMIORegistry();
    const twi = new TWIMaster({ respond: req => input.respond(req, history), onTransfer: e => history.push(e) });
    twi.register(mmio);
    let cycle = history.at(-1).cycle;
    const write = (reg, value) => mmio.handlers.get(reg).write(value, cycle += 1000);
    const read = () => mmio.handlers.get(0x4a7).read(cycle += 1000);
    write(0x4a1, 0x78);
    write(0x4a4, 1);
    write(0x4a6, 0xae);
    write(0x4a7, 0xf0);
    write(0x4a6, 0xaf);
    for (let i = 0; i < length; i++) {
      if (i) write(0x4a3, 2);
      assert.equal(read(), bytes[i]);
    }
    const before = twi.snapshot(), count = history.length;
    assert.throws(() => write(0x4a3, 2), {classification: 'TWI_UNKNOWN_DATA'});
    assert.deepEqual(twi.snapshot(), before);
    assert.equal(history.length, count);
    if (length < bytes.length) {
      input = peer(bytes.slice(1, length + 1).map(hex).join(','));
      write(0x4a3, 2);
      assert.equal(read(), bytes[length]);
      assert.deepEqual(history.slice(count).map(e => [e.action, e.ack ?? e.value]), [['master-ack', true], ['read', bytes[length]]]);
    }
  }
});
