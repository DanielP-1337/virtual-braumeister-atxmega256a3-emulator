import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { bridgeRelay } from '../scripts/bridge-relay.mjs';
import { BridgeLink } from '../web/bridge-link.mjs';
import { RedpineModule } from '../boards/braumeister/redpine.mjs';
import { BraumeisterBoard } from '../boards/braumeister/board.mjs';
import { parseHex } from '../src/hex.mjs';
import { panelTestHex } from '../verification/browser/panel-fixture.mjs';

async function listen(t, handler) {
  const server = createServer(handler);
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('the loopback relay forwards a device form and returns binary command bytes from the device listener', async t => {
  const form = Buffer.from('rz=V1.1.27;0200000000000001;0;Beispielsud\r\n ');
  const command = Buffer.from('Start\r\n$k=1\r\nOK\r\nDone\r\n');
  const requests = [];
  const target = await listen(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ path: req.url, host: req.headers.host, type: req.headers['content-type'], auth: req.headers.authorization,
      method: req.method, body: Buffer.concat(chunks) });
    res.writeHead(200).end(command);
  });
  const relay = await listen(t, bridgeRelay(target));
  const headers = { origin: 'https://danielp-1337.github.io', 'X-Braumeister-Emulator': '1',
    'Content-Type': 'application/x-www-form-urlencoded' };
  const res = await fetch(relay + '/emulator/bridge', { method: 'POST', headers, body: form });
  assert.equal(res.status, 200);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), command);
  assert.equal(res.headers.get('access-control-allow-origin'), headers.origin);
  assert.deepEqual(requests, [{ path: '/braumeister/connect', host: 'api2.myspeidel.com', type: headers['Content-Type'],
    auth: undefined, method: 'POST', body: form }]);
  assert.equal((await fetch(relay, { headers: { ...headers, origin: 'https://example.org' } })).status, 403);
  assert.equal((await fetch(relay)).status, 403);
  assert.throws(() => bridgeRelay(target + '/api/devices'));
  assert.equal(requests.length, 1);
});

test('Redpine frames wake the CPU through USARTF0, and a board without the module stays offline', () => {
  const hex = parseHex(panelTestHex());
  const plain = new BraumeisterBoard(hex);
  assert.equal(plain.wifi, null);
  const b = new BraumeisterBoard(hex, { verifiedWaitLoops: true, wifi: {} });
  const m = b.machine, c = b.cpu;
  assert.equal(m.storage.read(0x11), 0xff);
  c.write(0xba4, 0x10); c.write(0xba3, 0x10); c.write(0xa2, 1);
  assert.equal(m.pmic.sourcesIdle(0), true);
  b.wifi.transmit(0x1c, 500);
  const clock = b.wifi.next();
  assert.ok(clock > 500);
  assert.equal(m.pmic.pending(clock - 1), null);
  assert.equal(m.pmic.pending(clock)?.vectorWord, 0xee);
  assert.equal(c.read(0xba1, clock) & 0x80, 0x80);
  assert.equal(c.read(0xba0, clock), 0x55);
  assert.equal(m.pmic.pending(clock), null);
  c.write(0xba3, 0x11, clock);
  assert.equal(m.pmic.pending(clock)?.source, 'dre');
});

test('background clock wakes the worker locally and can be stopped and reopened alongside a firmware exchange', async t => {
  let upstreamPosts = 0;
  const origin = await listen(t, (req, res) => {
    upstreamPosts++;
    res.end('Start\r\nOK\r\nDone\r\n');
  });
  const relay = await listen(t, bridgeRelay(origin));
  const link = new BridgeLink(Number(new URL(relay).port));
  try {
    for (let i = 0; i < 2; i++) {
      const { promise: twoTicks, resolve } = Promise.withResolvers();
      let ticks = 0;
      const clock = link.startClock(() => { if (++ticks === 2) resolve(); });
      const deadline = setTimeout(() => link.stopClock(), 10000);
      try {
        await Promise.race([twoTicks, clock]);
        assert.ok(ticks >= 2, 'Expected two ticks from the test relay');
      } finally { clearTimeout(deadline); }
      assert.equal(link.clockConnected, true);
      assert.equal(upstreamPosts, i);
      assert.equal(new TextDecoder().decode(await link.exchange(new TextEncoder().encode('bm_stat=test'))), 'Start\r\nOK\r\nDone\r\n');
      link.stopClock();
      await clock;
      assert.equal(link.clockConnected, false);
    }
    const status = await fetch(relay, { headers: { 'X-Braumeister-Emulator': '1' } });
    assert.deepEqual(await status.json(), { protocol: 1 });
    assert.equal(upstreamPosts, 2);
  } finally { link.close(); }
});

test('an older JSON-only relay falls back to browser timing without opening a stream per slice', async t => {
  let gets = 0, wakes = 0;
  const relay = await listen(t, (req, res) => {
    gets++;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"protocol":1}');
  });
  const link = new BridgeLink(Number(new URL(relay).port));
  await link.startClock(() => wakes++);
  await link.startClock(() => wakes++);
  assert.equal(gets, 1);
  assert.equal(wakes, 1);
  assert.equal(link.clockConnected, false);
});

test('networked reset preserves uploaded EEPROM and the virtual identity belongs to the RTC', () => {
  const hex = parseHex(panelTestHex());
  const eui = Uint8Array.of(2, 1, 2, 3, 4, 5, 6, 7);
  const b = new BraumeisterBoard(hex, { wifi: { eui, onRequest() {} } });
  assert.deepEqual(b.rtc.eeprom.slice(0xf0, 0xf8), eui);
  assert.equal(b.machine.storage.read(0x11), 0xaa);
  b.machine.storage.programByte(0x60, 65);
  const reboot = new BraumeisterBoard(hex, { wifi: { eui, eeprom: b.machine.storage.bytes, onRequest() {} } });
  assert.equal(reboot.machine.storage.read(0x60), 65);
});

test('WiFi Setup in 1.1.27 clears and reads a null tail only at its entry and exit instructions', () => {
  const image = parseHex(panelTestHex());
  const board = new BraumeisterBoard(image, { verifiedWaitLoops: true, wifi: {} });
  const cpu = board.cpu;
  for (const [address, storePc, loadPc] of [[0x27, 0x12e1e, 0x12f27], [0x28, 0x12e1f, 0x12f28]]) {
    cpu.pc = storePc;
    assert.doesNotThrow(() => cpu.write(address, 0));
    assert.throws(() => cpu.write(address, 1), /Unsupported data write/);
    assert.throws(() => cpu.read(address), /Unsupported data read/);
    cpu.pc++;
    assert.throws(() => cpu.write(address, 0), /Unsupported data write/);
    cpu.pc = loadPc;
    assert.equal(cpu.read(address), 0);
    assert.throws(() => cpu.write(address, 0), /Unsupported data write/);
    cpu.r[30] = 1;
    assert.throws(() => cpu.read(address), /Unsupported data read/);
    cpu.r[30] = 0;
    cpu.pc++;
    assert.throws(() => cpu.read(address), /Unsupported data read/);
  }
  for (const options of [{ wifi: {} }, { verifiedWaitLoops: true }]) {
    const other = new BraumeisterBoard(image, options).cpu;
    other.pc = 0x12e1e;
    assert.throws(() => other.write(0x27, 0), /Unsupported data write/);
    other.pc = 0x12f27;
    assert.throws(() => other.read(0x27), /Unsupported data read/);
  }
});

test('one virtual TCP socket carries consecutive binary-safe firmware polls and correlates each Bridge answer', () => {
  const requests = [];
  const peer = new RedpineModule({ onRequest: request => requests.push(request) });
  let now = 0;
  const send = wire => { for (const byte of Buffer.from(wire, 'latin1')) peer.transmit(byte, now += 3061); };
  function drain() {
    const bytes = [];
    while (peer.next() < (peer.pending?.deadline ?? Infinity)) {
      now = peer.next();
      bytes.push(peer.take());
    }
    return Buffer.from(bytes);
  }
  send('\x1c'); assert.deepEqual(drain(), Buffer.of(0x55));
  send('U'); assert.match(drain().toString(), /Firmware upgrade/);
  send('n\r\n'); assert.match(drain().toString(), /Loading Done/);
  for (const line of ['join=BrewLab', 'ipconf=1', 'dnsget=api2.myspeidel.com', 'tcp=192.0.2.80,80']) {
    send('at+rsi_' + line + '\r\n');
    assert.equal(drain().subarray(0, 2).toString(), 'OK');
  }
  const form = Buffer.from('rz=V1;0200000000000001;Rezept\xe4\r\n ', 'latin1');
  function poll(host) {
    const request = 'POST /braumeister/connect HTTP/1.1\r\nHost: ' + host +
      '\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: ' + form.length +
      '\r\n\r\n' + form.toString('latin1');
    send('at+rsi_snd=1,' + request.length + ',0,80,' + request.replaceAll('\r\n', '\xdb\xdc') + '\r\n');
  }
  poll('example.org'); drain(); assert.equal(requests.length, 0);
  for (let id = 1; id <= 2; id++) {
    poll('api2.myspeidel.com');
    assert.deepEqual(requests.at(-1), { id, body: Uint8Array.from(form) });
    assert.equal(peer.respond(id - 1, 'stale', now), false);
    const answer = Buffer.from('Start\r\n$k=1\r\nOK\r\nDone\r\n');
    assert.equal(peer.respond(id, answer, now), true);
    const wire = drain();
    assert.ok(wire.includes(Buffer.from('AT+RSI_READ')));
    assert.ok(wire.includes(answer));
  }
  assert.equal(peer.snapshot().responses, 2);
});
