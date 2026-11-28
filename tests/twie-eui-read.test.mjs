import assert from 'node:assert/strict';
import test from 'node:test';
import { twieAddressAck } from '../scripts/twie-input.mjs';
import { MMIORegistry } from '../src/peripherals/mmio-registry.mjs';
import { TWIMaster } from '../src/peripherals/twie.mjs';

const rtc = {
  repeatedReadAck: '0xDF', firstReadByte: '0x01', secondReadByte: '0x02', thirdReadByte: '0x03',
  additionalReadBytes: '0x04,0x05,0x06,0x07,0x08',
};

function afterRtc(spec) {
  const input = twieAddressAck('0xDE', '0x00', { ...rtc, euiRead: spec });
  const wire = [], registry = new MMIORegistry();
  const master = new TWIMaster({ respond: req => input.respond(req, wire), onTransfer: e => wire.push(e) });
  master.register(registry);
  let cycle = 0;
  const write = (reg, value) => registry.handlers.get(0x4a0 + reg).write(value, cycle += 1000);
  const read = () => registry.handlers.get(0x4a7).read(cycle += 1000);
  write(1, 0x78);
  write(4, 1);
  write(6, 0xde);
  write(7, 0);
  write(6, 0xdf);
  for (let i = 1; i <= 8; i++) {
    assert.equal(read(), i);
    write(3, i < 8 ? 2 : 7);
  }
  master.advanceTo(cycle += 1000);
  assert.equal(wire.at(-1).action, 'stop');
  return { input, master, wire, write, read };
}

test('TWIE EUI plans require the opening RTC read and end at the first NACK', () => {
  for (const spec of [null, '', 'yes', 'ack,', 'nack,ack', 'ack,nack,ack', 'ack,ack,nack,0x00', 'ack,ack,ack,0x100', 'ack,ack,ack,0x00,0x01']) {
    assert.throws(() => twieAddressAck('0xDE', '0x00', { ...rtc, euiRead: spec }));
  }
  assert.throws(() => twieAddressAck('0xDE', '0x00', { euiRead: 'ack' }), /eight-byte RTC/);
  assert.equal(afterRtc().input.report.euiRead, undefined);
});

test('TWIE EUI offset reply is confined to the first 0x57 write after the RTC STOP', () => {
  const { input, master, wire, write } = afterRtc('ACK,NACK');
  const address = { action: 'address', address: 0x57, read: false, repeated: false };
  assert.equal(input.respond(address, wire.slice(0, -1)), undefined);
  assert.equal(input.respond({ ...address, repeated: true }, wire), undefined);
  write(6, 0xae);
  master.advanceTo(100000);
  const offset = { action: 'write', address: 0x57, index: 0, value: 0xf0 };
  assert.equal(input.respond({ ...offset, value: 0 }, wire), undefined);
  assert.equal(input.respond({ ...offset, index: 1 }, wire), undefined);
  assert.equal(input.respond(offset, wire), false);
  master.access(7, 'MASTER.DATA', 'write', 0xf0, 100001);
  master.advanceTo(100100);
  assert.equal(wire.at(-1).ack, false);
  master.access(3, 'MASTER.CTRLC', 'write', 3, 100101);
  assert.equal(input.respond(address, wire), undefined);
});

test('TWIE EUI read-address NACK commits a repeated START and never schedules a data byte', () => {
  const { master, wire, write } = afterRtc('ack,ack,nack');
  write(6, 0xae);
  write(7, 0xf0);
  write(6, 0xaf);
  master.advanceTo(100000);
  assert.deepEqual(wire.slice(-2).map(e => e.action), ['repeated-start', 'address']);
  assert.deepEqual([wire.at(-1).addressByte, wire.at(-1).ack, master.snapshot().phase], [0xaf, false, 'nacked']);
});

test('TWIE EUI read-address ACK needs a first byte atomically and leaves byte two open', () => {
  for (const spec of ['ack,ack', 'ack,ack,ack']) {
    const { master, wire, write } = afterRtc(spec);
    write(6, 0xae);
    write(7, 0xf0);
    master.advanceTo(100000);
    const before = master.snapshot(), count = wire.length;
    for (const cycle of [100001, 100002]) {
      assert.throws(() => master.access(6, 'MASTER.ADDR', 'write', 0xaf, cycle),
        { classification: spec === 'ack,ack' ? 'TWI_UNKNOWN_ACK' : 'TWI_UNKNOWN_DATA' });
      assert.deepEqual(master.snapshot(), before);
      assert.equal(wire.length, count);
    }
  }
  for (const value of [0, 0xa5, 0xff]) {
    const { wire, write, read } = afterRtc('ack,ack,ack,0x' + value.toString(16).padStart(2, '0'));
    write(6, 0xae);
    write(7, 0xf0);
    write(6, 0xaf);
    assert.equal(read(), value);
    assert.throws(() => write(3, 2), { classification: 'TWI_UNKNOWN_DATA' });
    assert.deepEqual([wire.at(-1).action, wire.at(-1).index, wire.at(-1).value], ['read', 0, value]);
  }
});
