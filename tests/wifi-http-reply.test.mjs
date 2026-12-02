import assert from 'node:assert/strict';
import test from 'node:test';
import { frameBridgeReply, observeHttpParser, verifiedHttpReaction } from '../verification/menu/wifi-http-reply.mjs';
import { receiveLoopbackPost } from '../verification/menu/wifi-loopback.mjs';

const expectedChunk = Buffer.from('11\r\nStart\r\nOK\r\nDone\r\n\r\n0\r\n\r\n');

test('the loopback receiver returns the captured three-line body in one HTTP chunk', async () => {
  const {responseWire, ...receipt} = await receiveLoopbackPost(
    {body: Buffer.from('unit-test'), contentType: 'text/plain'}, {includeResponse: true});
  assert.equal(receipt.received, 1);
  assert.equal(receipt.status, 200);
  assert.equal(receipt.bodyMatched, true);
  const split = responseWire.indexOf('\r\n\r\n') + 4;
  assert.match(responseWire.toString('latin1', 0, split), /^HTTP\/1\.1 200 OK\r\n/);
  assert.match(responseWire.toString('latin1', 0, split), /\r\nTransfer-Encoding: chunked\r\n/i);
  assert.deepEqual(responseWire.subarray(split), expectedChunk);
  assert.equal(responseWire.includes('unit-test'), false);
});

test('binary Redpine ACK, two reads and close preserve the original HTTP wire bytes and socket', () => {
  const header = Buffer.from('HTTP/1.1 200 OK\r\nX-Test: ' + 'x'.repeat(260) + '\r\n\r\n');
  const wire = Buffer.concat([header, expectedChunk]);
  const {frames, readLengths} = frameBridgeReply(wire, 2, 397, 100000);
  const bytes = Buffer.from(frames.map(f => f.byte));
  assert.deepEqual(readLengths, [header.length, expectedChunk.length]);
  assert.deepEqual([...bytes.subarray(0, 6)], [79, 75, 141, 1, 13, 10]);
  let at = 6;
  for (const expected of [header, expectedChunk]) {
    assert.equal(bytes.toString('ascii', at, at + 11), 'AT+RSI_READ');
    assert.equal(bytes[at + 11], 2);
    assert.equal(bytes.readUInt16LE(at + 12), expected.length);
    assert.deepEqual(bytes.subarray(at + 14, at + 14 + expected.length), expected);
    at += 14 + expected.length;
    assert.deepEqual([...bytes.subarray(at, at + 2)], [13, 10]);
    at += 2;
  }
  assert.deepEqual(bytes.subarray(at), Buffer.from('AT+RSI_CLOSE\x02\r\n'));
  assert.equal(frames[0].clock, 100000 + 424 * 8);
  assert.equal(frames[6].clock, 100000 + 234676 * 8);
  assert.ok(frames.every((f, i) => i === 0 || f.clock >= frames[i-1].clock + 3061));
  assert.throws(() => frameBridgeReply(wire, 0, 397, 100000));
  assert.throws(() => frameBridgeReply(wire, 2, 65536, 100000));
  assert.throws(() => frameBridgeReply(header, 2, 397, 100000));
});

test('a successful HTTP reaction requires the application parser and a subsequent firmware POST', () => {
  const reply = {closeDelivered: true, parser: []};
  const cpu = {sram: new Uint8Array(0x4000), cycles: 0, pair: () => 1};
  function observe(pc, line = '') {
    cpu.sram.fill(0, 0x2332, 0x233a);
    cpu.sram.set(Buffer.from(line), 0x2332);
    cpu.pc = pc;
    cpu.cycles++;
    observeHttpParser(cpu, reply, 470);
  }
  observe(0xa3a0);
  observe(0xa3fe, 'StartX');
  assert.equal(reply.parser.length, 1);
  observe(0xa3fe, 'Start\r\n');
  observe(0xa3fe, 'OK\r\n');
  observe(0xa55c);
  observe(0xa3fe, 'Done\r\n');
  observe(0xa465);
  observe(0x142cc);
  observe(0x14558);
  assert.equal(verifiedHttpReaction(reply), false);
  reply.nextPost = {bodyBytes: 132};
  assert.equal(verifiedHttpReaction(reply), true);
  assert.equal(verifiedHttpReaction({...reply, closeDelivered: false}), false);
  assert.equal(verifiedHttpReaction({...reply, parser: reply.parser.filter(e => e.event !== 'Done-branch')}), false);
});
