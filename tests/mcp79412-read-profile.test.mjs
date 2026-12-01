import assert from 'node:assert/strict';
import test from 'node:test';
import { TWIMaster } from '../src/peripherals/twie.mjs';
import { mcp79412ReadProfile } from '../scripts/mcp79412-read-profile.mjs';

const example = {
  sampleRate: 4_000_000, captureSha256: 'a'.repeat(64),
  transactions: [
    { address: 0x6f, register: 0, start: 5, stop: 100, data: [0x11] },
    { address: 0x57, register: 0xf0, start: 120, stop: 300, data: [0xab, 0x00, 0xcd] },
    { address: 0x6f, register: 0, start: 310, stop: 410, data: [0x12] },
  ],
};

test('capture peer follows committed reads, including repeated register addresses with different values', () => {
  const peer = mcp79412ReadProfile(example);
  const history = [];
  const master = new TWIMaster({ respond: request => peer.respond(request, history), onTransfer: event => history.push(event) });
  let clock = 0;
  const write = (index, value) => master.access(index, 'test', 'write', value, ++clock);
  function finish() {
    while (master.needsClock) master.advanceTo(clock = master.timeline[0].cycle);
  }
  write(1, 0x78);
  write(4, 1);
  for (const { address, register, data } of example.transactions) {
    write(6, address << 1);
    finish();
    write(7, register);
    finish();
    write(6, (address << 1) | 1);
    const bytes = [];
    for (let i = 0; i < data.length; i++) {
      finish();
      bytes.push(master.access(7, 'DATA', 'read', null, ++clock));
      write(3, i + 1 === data.length ? 7 : 2);
    }
    finish();
    assert.deepEqual(bytes, data);
  }
  assert.equal(history.filter(e => e.action === 'stop').length, 3);
  assert.throws(() => write(6, 0xde), { classification: 'TWI_UNKNOWN_ACK' });
  assert.ok(peer.report.transactions.every(t => !Object.hasOwn(t, 'data')));
});

test('failed or repeated look-ahead does not consume captured input', () => {
  const peer = mcp79412ReadProfile(example);
  const req = { action: 'address', address: 0x6f, read: false, repeated: false };
  assert.equal(peer.respond({ ...req, address: 0x57 }, []), undefined);
  assert.equal(peer.respond(req, []), true);
  assert.equal(peer.respond(req, []), true);
  const prefix = [{ action: 'start' }, { ...req, addressByte: 0xde, ack: true }];
  const write = { action: 'write', address: 0x6f, index: 0, value: 0 };
  assert.equal(peer.respond({ ...write, value: 1 }, prefix), undefined);
  assert.equal(peer.respond(write, prefix), true);
  assert.equal(peer.respond(write, [prefix[0], { ...prefix[1], ack: false }]), undefined);
  assert.equal(peer.respond(req, undefined), undefined);
});

test('capture profiles reject invalid payloads, overlapping intervals and unknown device addresses', () => {
  for (const change of [{ data: [] }, { data: [256] }, { address: 0x50 }, { start: 500 }]) {
    assert.throws(() => mcp79412ReadProfile({ ...example, transactions: [{ ...example.transactions[0], ...change }] }));
  }
  assert.throws(() => mcp79412ReadProfile({ ...example, transactions: [example.transactions[0], example.transactions[0]] }));
  assert.throws(() => mcp79412ReadProfile({ ...example, sampleRate: 0 }));
});
