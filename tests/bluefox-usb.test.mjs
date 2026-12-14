import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createConnection } from 'node:net';
import { setImmediate as tick, setTimeout as delay } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { lab, labGuid, readProfile } from '../boards/bluefox/usb/descriptors.mjs';
import { RESET, STALL, UsbDevice } from '../boards/bluefox/usb/device.mjs';
import { serveUsb } from '../boards/bluefox/usb/usbip.mjs';
import { attach, blockSizes, listCamera, probe } from '../examples/bluefox/usb-host.mjs';
import { files } from '../scripts/build-pages.mjs';

const hex = s => Buffer.from(s, 'hex');
const ctrl = (d, setup, body = '') => d.control(hex(setup), hex(body));
const configure = '0009010000000000', fire = '4042000000000000', info = 'c040000000001800';

test('high-speed enumeration, short reads, strings, unsupported descriptors and EP0 recovery', () => {
  const d = new UsbDevice();
  assert.equal(ctrl(d, '8006000100000800').toString('hex'), '1201000200000040');
  assert.equal(ctrl(d, '0005800000000000'), null);
  assert.equal(ctrl(d, '0005790000000000').length, 0);
  assert.equal(d.address, 121);
  assert.equal(ctrl(d, '800600010000ff00').toString('hex'), '120100020000004009120100000101020301');
  assert.equal(ctrl(d, '8006000200000900').toString('hex'), '090219000101008032');
  assert.equal(ctrl(d, '800600020000ff00').subarray(18).toString('hex'), '07058102000200');
  assert.equal(ctrl(d, '8006000600000a00').toString('hex'), '0a060002000000400100');
  assert.equal(ctrl(d, '800600070000ff00').readUInt16LE(22), 64);
  assert.equal(ctrl(d, '800600030000ff00').toString('hex'), '04030904');
  assert.equal(ctrl(d, '800603030904ff00').toString('utf16le', 2), 'LAB-0001');
  for (const packet of ['8006010200000900', '8006000f00000500', '800699030904ff00',
    '800601030704ff00', '8006000101000800', '00', '0009020000000000', info]) assert.equal(ctrl(d, packet), null);
  assert.equal(ctrl(d, '8008000000000100')[0], 0);
  assert.equal(ctrl(d, configure).length, 0);
  assert.equal(ctrl(d, '8008000000000100')[0], 1);
  assert.equal(ctrl(d, '0005000000000000'), null);
  assert.equal(ctrl(d, '8000000000000200').readUInt16LE(), 0);
  assert.equal(ctrl(d, '8100000000000200').readUInt16LE(), 0);
  assert.equal(ctrl(d, '810a000000000100')[0], 0);
  assert.equal(ctrl(d, '010b010000000000'), null);
  assert.equal(ctrl(d, '010b000000000000').length, 0);
  assert.equal(ctrl(d, '0003010000000000'), null);
  assert.equal(ctrl(d, 'c099000000000800'), null);
  assert.equal(ctrl(d, info).toString('ascii', 0, 4), 'XBF1');
});

test('Microsoft OS 1.0 header probes, compatible ID and interface GUID match the Windows helper', () => {
  const d = new UsbDevice();
  assert.equal(ctrl(d, '8006ee0300001200').toString('hex'), '12034d005300460054003100300030002000');
  const id = ctrl(d, 'c02000000400ff00');
  assert.equal(id.length, id.readUInt32LE());
  assert.deepEqual(ctrl(d, 'c020000004001000'), id.subarray(0, 16));
  assert.equal(id.subarray(16, 26).toString('hex'), '000157494e5553420000');
  const props = ctrl(d, 'c12000000500ff00');
  assert.deepEqual(ctrl(d, 'c120000005000a00'), props.subarray(0, 10));
  assert.equal(props.readUInt32LE(), props.length);
  assert.equal(props.readUInt32LE(10), props.length - 10);
  assert.equal(props.readUInt32LE(14), 7);
  const end = 20 + props.readUInt16LE(18);
  assert.equal(props.toString('utf16le', 20, end), 'DeviceInterfaceGUIDs\0');
  assert.equal(props.readUInt32LE(end), props.length - end - 4);
  assert.equal(props.toString('utf16le', end + 4), labGuid + '\0\0');
  assert.ok(readFileSync(new URL('../examples/bluefox/WindowsUsb.cs', import.meta.url), 'utf8').includes(labGuid.slice(1, -1)));
});

test('USB server, Windows helpers and private profiles stay outside the browser build', () => {
  assert.deepEqual(files.filter(name => /(^|\/)private\/|bluefox\/(usb|.*\.(cs|ps1|json)$)/i.test(name)), []);
});

test('one frame at a time, invalid settings are atomic, pending capture and stale pixels reset', async () => {
  const events = [], d = new UsbDevice(lab, error => events.push(error));
  assert.equal(d.transfer(0x81, 512), null);
  ctrl(d, configure);
  assert.equal(d.transfer(0x81, 512), undefined);
  assert.equal(d.transfer(0x01, 512), null);
  const before = ctrl(d, info);
  for (const data of ['0102040000', '020204000064', '010204020064', '010304000064', '010229000064', '010204006164']) {
    assert.equal(ctrl(d, '4041000000000600', data), null);
    assert.deepEqual(ctrl(d, info), before);
  }
  assert.equal(ctrl(d, fire).length, 0);
  assert.equal(ctrl(d, info)[14], 1);
  assert.equal(ctrl(d, fire), null);
  assert.equal(ctrl(d, '4041000000000600', '010204006064'), null);
  await tick();
  assert.equal(ctrl(d, info)[14], 2);
  const part = d.transfer(0x81, 512);
  assert.equal(ctrl(d, fire), null);
  const first = Buffer.concat([part, d.transfer(0x81, 1024 * 1024)]);
  assert.equal(first.length, 76800);
  assert.equal(ctrl(d, info)[14], 0);
  ctrl(d, fire);
  await tick();
  assert.equal(ctrl(d, info).readUInt32LE(16), 2);
  assert.deepEqual(d.transfer(0x81, 76800), first);
  ctrl(d, fire);
  ctrl(d, '0009000000000000');
  await tick();
  assert.deepEqual(events, [RESET, undefined, undefined, RESET]);
  assert.equal(ctrl(d, info), null);
  ctrl(d, configure);
  assert.deepEqual(ctrl(d, info), before);
});

const sample = {
  format: 'bluefox-usb-hs-1', device: '12010002ff00004009120200000101020301',
  // Configuration 3 with remote wakeup, two alternate settings. Synthetic only.
  configuration: '09022900010300a032' + '0904000001ff01020007058202000200' + '0904000101ff01020007050202000200',
};
test('captured descriptors define their own topology, never expose lab commands, WinUSB or hardware serials', () => {
  const d = new UsbDevice(readProfile({ ...sample, serial: 'do-not-emit' }));
  assert.equal(ctrl(d, '800600020000ff00').toString('hex'), sample.configuration);
  assert.equal(ctrl(d, '800603030904ff00').toString('utf16le', 2), 'LAB-PROFILE-01');
  assert.equal(ctrl(d, '8006ee0300001200'), null);
  assert.equal(ctrl(d, 'c02000000400ff00'), null);
  assert.equal(ctrl(d, configure), null);
  assert.equal(ctrl(d, '0009030000000000').length, 0);
  assert.equal(ctrl(d, info), null);
  assert.equal(ctrl(d, fire), null);
  assert.equal(d.transfer(0x82, 512), null);
  assert.equal(ctrl(d, '0003010000000000').length, 0);
  assert.equal(ctrl(d, '8000000000000200')[0], 2);
  assert.equal(ctrl(d, '8200000082000200')[0], 0);
  assert.equal(ctrl(d, '010b010000000000').length, 0);
  assert.equal(ctrl(d, '810a000000000100')[0], 1);
  assert.equal(ctrl(d, '8200000082000200'), null);
  assert.equal(ctrl(d, '8200000002000200')[0], 0);
  assert.equal(d.transfer(0x02, 10), null);
});

test('reject incomplete, inconsistent or unsupported profiles before export', () => {
  const c = sample.configuration;
  for (const patch of [
    { format: 1 }, { device: 'zz' }, { device: sample.device.slice(0, -2) + '02' },
    { qualifier: '0a06' }, { otherSpeed: c }, { configuration: c.slice(0, -2) },
    { configuration: c.replace('0904', '0004') }, { configuration: c.replace('0705', '0805') },
    { configuration: c.replace('8202', '8002') }, { configuration: c.replace('01ff', '01aa') },
    { configuration: c.replace('82020002', '82024000') }, { configuration: c.replace('09040001', '09040000') },
  ]) assert.throws(() => readProfile({ ...sample, ...patch }), RangeError);
});

async function serverFor(t, options = {}) {
  const server = await serveUsb({ port: 0, ...options });
  t.after(() => server.close());
  return server.port;
}

test('local TCP host enumerates and checks the four firmware results at all eight SDK block sizes', async t => {
  const port = await serverFor(t);
  for (const size of blockSizes) {
    const sizes = [];
    await probe(port, ({ bytes, channels }) => {
      sizes.push(bytes.length);
      if (channels === 3) {
        assert.deepEqual([...bytes.subarray(120 * 3, 120 * 3 + 3)], [0, 255, 255]);
        assert.deepEqual([...bytes.subarray(520 * 3, 520 * 3 + 3)], [255, 0, 0]);
      }
    }, size);
    assert.deepEqual(sizes, [76800, 76800, 921600, 76800]);
  }
});

function urb(seq, { setup, length = 512, input = true, unlink, flags = 0 } = {}) {
  const b = Buffer.alloc(48);
  b.writeUInt32BE(unlink === undefined ? 1 : 2);
  b.writeUInt32BE(seq, 4);
  b.writeUInt32BE(0x10001, 8);
  if (unlink !== undefined) {
    b.writeUInt32BE(unlink, 20);
    return b;
  }
  if (setup) {
    b.set(hex(setup), 40);
    input = !!(b[40] & 128);
    length = b.readUInt16LE(46);
  }
  b.writeUInt32BE(input ? 1 : 0, 12);
  b.writeUInt32BE(setup ? 0 : 1, 16);
  b.writeUInt32BE(flags, 20);
  b.writeUInt32BE(length, 24);
  return b;
}
async function expect(host, seq, status = 0, actual = 0, command = 3) {
  const result = await host.read(48);
  assert.equal(result.readUInt32BE(), command);
  assert.equal(result.readUInt32BE(4), seq);
  assert.deepEqual(result.subarray(8, 20), Buffer.alloc(12));
  assert.equal(result.readInt32BE(20), status);
  assert.equal(result.readUInt32BE(24), actual);
}

test('split headers and OUT bodies, coalesced requests, UNLINK and FIFO completion before/after trigger', async t => {
  const port = await serverFor(t);
  const h = await attach(port, await listCamera(port));
  const send = (...packets) => h.socket.write(Buffer.concat(packets));
  const first = urb(1, { setup: configure });
  send(first.subarray(0, 13));
  await delay(5);
  send(first.subarray(13), urb(2, { setup: '4041000000000600' }), hex('010204'));
  await expect(h, 1);
  send(hex('006064'), urb(3), urb(4, { unlink: 3 }), urb(5, { unlink: 3 }), urb(6),
    urb(7, { length: 2048 * 1024, flags: 1 }), urb(8, { setup: fire }));
  await expect(h, 2, 0, 6);
  await expect(h, 4, -104, 0, 4);
  await expect(h, 5, 0, 0, 4);
  await expect(h, 8);
  await expect(h, 6, 0, 512);
  const part = await h.read(512);
  await expect(h, 7, -121, 76800 - 512);
  const frame = Buffer.concat([part, await h.read(76800 - 512)]);
  assert.ok(frame[120 * 320 + 160] > 100);
  assert.ok(frame[120 * 320 + 208] < 50);
  h.socket.destroy();
});

test('USB halt, clear, configuration reset, queue bound and recovery from unsupported requests', async t => {
  const port = await serverFor(t);
  const h = await attach(port, await listCamera(port));
  const control = (seq, setup) => urb(seq, { setup });
  h.socket.write(Buffer.concat([control(1, configure), urb(2), control(3, '0203000081000000'), urb(4),
    control(5, '8200000081000200'), control(6, '0201000081000000'), urb(7), control(8, configure),
    control(9, 'c0ab000000000800'), control(10, info)]));
  await expect(h, 1);
  await expect(h, 2, STALL);
  await expect(h, 3);
  await expect(h, 4, STALL);
  await expect(h, 5, 0, 2);
  assert.deepEqual(await h.read(2), hex('0100'));
  await expect(h, 6);
  await expect(h, 7, RESET);
  await expect(h, 8);
  await expect(h, 9, STALL);
  await expect(h, 10, 0, 24);
  assert.equal((await h.read(24))[14], 0);
  h.socket.write(Buffer.concat(Array.from({ length: 65 }, (_, i) => urb(i + 11))));
  await expect(h, 75, -28);
  h.socket.destroy();
});

test('one import at a time, invalid lengths close the session, reattach has no pending URBs', async t => {
  const port = await serverFor(t), device = await listCamera(port);
  const h = await attach(port, device);
  await assert.rejects(attach(port, device), /Import/);
  await assert.rejects(listCamera(port), /freies/);
  const closed = once(h.socket, 'close');
  h.socket.write(Buffer.concat([urb(1, { setup: configure }), urb(2), urb(3, { length: 2048 * 1024 + 1 })]));
  await expect(h, 1);
  h.socket.resume();
  await closed;
  const again = await attach(port, device);
  assert.equal((await again.control(0x80, 8, 0, 0, 1))[0], 0);
  again.socket.destroy();
});

test('USB/IP list mirrors the imported interface, and fragmented import rejects a different bus', async t => {
  const port = await serverFor(t, { profile: readProfile(sample) });
  async function request(...chunks) {
    const socket = createConnection(port, '127.0.0.1');
    for (const chunk of chunks) {
      socket.write(chunk);
      await tick();
    }
    const result = [];
    for await (const data of socket) result.push(data);
    return Buffer.concat(result);
  }
  const list = await request(hex('0111'), hex('800500000000'));
  assert.equal(list.length, 328);
  assert.equal(list.subarray(312).toString('hex'), '120900020100ff0000030101ff010200');
  const bus = Buffer.alloc(32);
  bus.write('1-2');
  const reply = await request(hex('0111800300000000'), bus);
  assert.equal(reply.toString('hex'), '0111000300000001');
});
