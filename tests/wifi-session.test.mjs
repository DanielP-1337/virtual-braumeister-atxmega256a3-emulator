import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { MeasuredWifiSession } from '../verification/menu/wifi-session.mjs';
import { decodeConnectPost, receiveLoopbackPost } from '../verification/menu/wifi-loopback.mjs';

const commands = ['fwversion?', 'reset', 'band=0', 'init', 'scan=0,BrewLab', 'network=INFRASTRUCTURE',
  'psk=test-only', 'authmode=3', 'join=BrewLab,0,2'];
const line = arg => Buffer.from('at+rsi_' + arg + '\r\n', 'latin1');
function session(virtual = false) {
  const exchanges = commands.map((cmd, i) => {
    const request = line(cmd);
    const reply = i === 0 ? 'OK4.8.5\r\n' : i === commands.length - 1 ? '' : 'OK\r\n';
    const requestLastStart = (i + 1) * 10000;
    return {name: cmd.split('=')[0], requestBytes: request.length,
      requestSha256: createHash('sha256').update(request).digest('hex'), requestLastStart,
      observedUntil: requestLastStart + 9000, frames: Array.from(Buffer.from(reply), (byte, j) =>
        ({sample: requestLastStart + 700 + 382 * j, byte}))};
  });
  return new MeasuredWifiSession(exchanges, virtual ? {virtualMac: Buffer.from([2,0,0,0,0,1])} : {});
}
function drain(peer) {
  const bytes = [];
  while (Number.isFinite(peer.next())) bytes.push(peer.take());
  return Buffer.from(bytes);
}
function throughJoin(peer) {
  for (const [i, cmd] of commands.entries()) {
    peer.accept(line(cmd), 100000 * i, 101);
    drain(peer);
  }
}
function sendCommand(body = Buffer.from([0x61, 13, 10, 0xdb]), socket = 1) {
  const header = Buffer.from('POST /braumeister/connect HTTP/1.1\r\nHost: api2.myspeidel.com\r\n' +
    'Authorization: UnitTest\r\nContent-Type: application/octet-stream\r\nContent-Length: ' + body.length + '\r\n\r\n');
  const escaped = Buffer.concat([header, body]).toString('latin1').replaceAll('\xdb', '\xdb\xdd').replaceAll('\r\n','\xdb\xdc');
  return line('snd=' + socket + ',0,0,80,' + escaped);
}

test('recorded exchanges use their own wire anchor and reject a different saved network', () => {
  const peer = session();
  peer.accept(line(commands[0]), 123456, 101);
  assert.equal(peer.next(), 123456 + 700 * 8);
  assert.equal(drain(peer).toString(), 'OK4.8.5\r\n');
  for (const cmd of commands.slice(1,4)) {
    peer.accept(line(cmd), 500000, 110);
    drain(peer);
  }
  peer.accept(line('scan=0,Other'), 600000, 122);
  assert.equal(peer.stopReason, 'wifi-request-arguments-differ');
  assert.equal(peer.next(), Infinity);
  assert.equal(JSON.stringify(peer.report).includes('Other'), false);
});

test('the measured join ends without an invented acknowledgment or a socket', () => {
  const peer = session();
  throughJoin(peer);
  assert.equal(peer.stopReason, 'wifi-reply-outside-capture');
  assert.equal(peer.report.commands.at(-1).responseBytes, 0);
  assert.equal(peer.post, null);
});

test('the virtual socket requires association and rejects an out-of-order send', () => {
  const peer = session(true);
  throughJoin(peer);
  assert.equal(peer.stopReason, null);
  assert.equal(peer.report.commands.at(-1).source, 'virtual-wlan');
  peer.accept(sendCommand(), 1000000, 0);
  assert.equal(peer.stopReason, 'wifi-unsupported-virtual-command');
  assert.equal(peer.post, null);
});

test('the idle branch records a disabled cloud option only after the listener opens', () => {
  const peer = session(true);
  throughJoin(peer);
  const cpu = {sram: new Uint8Array(0x4000), pc: 0x14224, cycles: 123};
  cpu.sram[0x45fe - 0x2000] = 0xff;
  cpu.sram[0x27ec - 0x2000] = 7;
  peer.observeIdleMode(cpu);
  assert.equal(peer.stopReason, null);
  peer.accept(line('ipconf=1'), 1000000, 0);
  drain(peer);
  peer.accept(line('ltcp=8080'), 2000000, 0);
  drain(peer);
  peer.observeIdleMode(cpu);
  assert.equal(peer.stopReason, 'wifi-cloud-disabled');
  assert.deepEqual(peer.report.cloudGate, {wordPc: 0x14224, clock: 123, savedMode: 0xff, activeMode: 7});
});

test('virtual network replies reach the transmit parser only after the firmware asks for each operation', () => {
  const peer = session(true);
  throughJoin(peer);
  const ask = (cmd, end) => {
    let clock = end - 3061 * (line(cmd).length - 1);
    for (const byte of line(cmd)) {
      peer.transmit(byte, clock, 0);
      clock += 3061;
    }
    assert.equal(peer.next(), end + 2 * 3061);
    return drain(peer);
  };
  assert.deepEqual([...ask('ipconf=1,0,0', 2000000).subarray(2,-2)],
    [2,0,0,0,0,1, 192,0,2,2, 255,255,255,0, 192,0,2,1]);
  assert.deepEqual([...ask('ltcp=80',2250000).subarray(2,-2)], [1]);
  assert.deepEqual([...ask('ctcp=1',2500000).subarray(2,-2)], [255]);
  assert.deepEqual([...ask('dnsget=api2.myspeidel.com',3000000).subarray(2,-2)], [1,127,0,0,1]);
  assert.deepEqual([...ask('tcp=127.0.0.1,80,0',4000000).subarray(2,-2)], [2]);
  const command = sendCommand(undefined, 2);
  for (const [i, byte] of command.entries()) peer.transmit(byte, 5000000 + i * 3061, 0);
  assert.equal(peer.stopReason, 'wifi-connect-post');
  assert.deepEqual([...peer.post.body], [0x61,13,10,0xdb]);
  assert.equal(peer.report.bridgePosts, 0);
});

test('Redpine framing reconstructs one complete binary-safe POST at the loopback receiver', async () => {
  const request = sendCommand();
  const decoded = decodeConnectPost(request, 1);
  assert.deepEqual([...decoded.body], [0x61,13,10,0xdb]);
  assert.deepEqual(Object.keys(decoded).sort(), ['body','contentType']);
  const result = await receiveLoopbackPost(decoded);
  assert.deepEqual(result, {destination:'127.0.0.1',method:'POST',path:'/braumeister/connect',
    received:1,bodyBytes:4,bodyMatched:true,status:200});
  assert.throws(() => decodeConnectPost(request, 2), /socket/);
  const malformed = Buffer.from(request);
  malformed[malformed.indexOf(0xdb) + 1] = 0xff;
  assert.throws(() => decodeConnectPost(malformed, 1), /escape/);
  assert.throws(() => decodeConnectPost(Buffer.concat([request.subarray(0,-3), Buffer.from('\r\n')]), 1));
});
