// Independent user-mode USB/IP host for the local XBF1 lab. No imports from
// the device implementation, no kernel driver and no access to physical USB.
import { createConnection } from 'node:net';
import { once } from 'node:events';
import assert from 'node:assert/strict';

async function connect(port) {
  const socket = createConnection({ port, host: '127.0.0.1' });
  socket.setTimeout(10000, () => socket.destroy(new Error('USB/IP-Zeitüberschreitung')));
  await once(socket, 'connect');
  const stream = socket.iterator({ destroyOnReturn: false });
  let rest = Buffer.alloc(0);
  async function read(length) {
    const bytes = Buffer.alloc(length);
    for (let offset = 0; offset < length;) {
      if (!rest.length) {
        const { done, value } = await stream.next();
        if (done) throw new Error('USB/IP-Verbindung vorzeitig beendet');
        rest = value;
      }
      const count = rest.copy(bytes, offset);
      rest = rest.subarray(count);
      offset += count;
    }
    return bytes;
  }
  return { socket, read };
}

export async function listCamera(port) {
  const { socket, read } = await connect(port);
  try {
    socket.write(Buffer.from('0111800500000000', 'hex'));
    const header = await read(12);
    assert.equal(header.subarray(0, 8).toString('hex'), '0111000500000000');
    assert.equal(header.readUInt32BE(8), 1, 'Kein freies USB-Gerät. Ist die Kamera schon eingebunden?');
    const device = await read(312);
    assert.equal(device.readUInt32BE(296), 3);
    assert.equal(device.subarray(300, 304).toString('hex'), '12090001', 'Nur für das lokale Testprofil geeignet');
    assert.equal(device[311], 1);
    assert.equal((await read(4)).toString('hex'), 'ff000000');
    return device;
  } finally {
    socket.destroy();
  }
}

export async function attach(port, device) {
  const { socket, read } = await connect(port);
  try {
    socket.write(Buffer.concat([Buffer.from('0111800300000000', 'hex'), device.subarray(256, 288)]));
    assert.equal((await read(8)).toString('hex'), '0111000300000000', 'USB/IP-Import abgelehnt');
    assert.deepEqual(await read(312), device);
    const id = device.readUInt32BE(288) * 65536 + device.readUInt32BE(292);
    let seq = 0;
    async function transfer(endpoint, input, length, setup, data) {
      const request = Buffer.alloc(48);
      request.writeUInt32BE(1);
      request.writeUInt32BE(++seq, 4);
      request.writeUInt32BE(id, 8);
      request.writeUInt32BE(input ? 1 : 0, 12);
      request.writeUInt32BE(endpoint, 16);
      request.writeUInt32BE(length, 24);
      request.writeUInt32BE(0xffffffff, 32);
      if (setup) request.set(setup, 40);
      socket.write(data ? Buffer.concat([request, data]) : request);
      const reply = await read(48);
      assert.equal(reply.readUInt32BE(), 3);
      assert.equal(reply.readUInt32BE(4), seq);
      assert.equal(reply.readInt32BE(20), 0, 'Fehler bei USB/IP-Transfer ' + seq);
      const count = reply.readUInt32BE(24);
      assert.ok(count <= length);
      if (input) return read(count);
      assert.equal(count, length);
    }
    return {
      socket, read,
      control(type, code, value, index, length, data) {
        const setup = Buffer.alloc(8);
        setup.set([type, code]);
        setup.writeUInt16LE(value, 2);
        setup.writeUInt16LE(index, 4);
        setup.writeUInt16LE(length, 6);
        return transfer(0, !!(type & 128), length, setup, data);
      },
      bulk(length) { return transfer(1, true, length); },
    };
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

async function enumerate({ control }) {
  const descriptor = (type, index, length, language = 0) => control(0x80, 6, type * 256 + index, language, length);
  const first = await descriptor(1, 0, 8);
  assert.equal(first.toString('hex'), '1201000200000040');
  await control(0, 5, 7, 0, 0);
  const device = await descriptor(1, 0, 18);
  assert.deepEqual(device.subarray(0, 8), first);
  assert.equal(device.subarray(8, 12).toString('hex'), '09120100');
  const header = await descriptor(2, 0, 9);
  const configuration = await descriptor(2, 0, header.readUInt16LE(2));
  assert.deepEqual(configuration.subarray(0, 9), header);
  assert.equal(configuration.subarray(18).toString('hex'), '07058102000200');
  const product = await descriptor(3, device[15], 255, 0x409);
  assert.equal(product.toString('utf16le', 2), 'Virtual inspection camera');
  const os = await descriptor(3, 0xee, 18);
  assert.equal(os.toString('utf16le', 2, 16), 'MSFT100');
  const id = await control(0xc0, os[16], 0, 4, 40);
  assert.equal(id.toString('ascii', 18, 24), 'WINUSB');
  await control(0, 9, header[5], 0, 0);
  assert.equal((await control(0x80, 8, 0, 0, 1))[0], header[5]);
}

// Recompute the same central 48x48 sensor field from the wire, independently
// of the device's reported value. This also checks RGB order and stride.
function mean(bytes, width, height, channels, binning) {
  const radius = 24 / binning;
  let sum = 0;
  for (let y = height / 2 - radius; y < height / 2 + radius; y++) {
    for (let x = width / 2 - radius; x < width / 2 + radius; x++) {
      const p = channels * (width * y + x);
      sum += channels === 1 ? bytes[p] : (77 * bytes[p] + 150 * bytes[p + 1] + 29 * bytes[p + 2] + 128) >> 8;
    }
  }
  return Math.round(sum / (4 * radius * radius));
}

// Block sizes in the public SDK enum TBlueFOXTransferSize. These are host
// buffer lengths, not USB packet sizes or evidence of any specific framing.
export const blockSizes = [16, 32, 64, 128, 256, 512, 1024, 2048];

export async function probe(port, onFrame = () => {}, blockKiB = 16) {
  assert.ok(blockSizes.includes(blockKiB));
  const host = await attach(port, await listCamera(port));
  const status = () => host.control(0xc0, 0x40, 0, 0, 24);
  try {
    await enumerate(host);
    const initial = await status();
    assert.equal(initial.toString('ascii', 0, 4), 'XBF1');
    assert.equal(initial.readUInt32LE(16), 0);
    const cases = [
      // [channels, binning, exposure, bars, offset, threshold], grey, PD0/PD1
      ['mittig', [1, 2, 4, 0, 0, 100], 25, 1],
      ['versetzt', [1, 2, 4, 0, 96, 100], 188, 0],
      ['farbe', [3, 1, 4, 1, 0, 100], 126, 0],
      ['spaet', [1, 2, 40, 0, 0, 100], 238, 2],
    ];
    for (const [i, [name, params, expectedMean, expectedPins]] of cases.entries()) {
      await host.control(0x40, 0x41, 0, 0, 6, Buffer.from(params));
      const info = await status();
      assert.deepEqual(info.subarray(8, 14), Buffer.from(params));
      const width = info.readUInt16LE(4), height = info.readUInt16LE(6), channels = info[8];
      assert.equal(width, 640 / params[1]);
      assert.equal(height, 480 / params[1]);
      await host.control(0x40, 0x42, 0, 0, 0);
      const bytes = Buffer.alloc(width * height * channels);
      for (let pos = 0; pos < bytes.length;) {
        const chunk = await host.bulk(blockKiB * 1024);
        assert.equal(chunk.length, Math.min(blockKiB * 1024, bytes.length - pos));
        pos += chunk.copy(bytes, pos);
      }
      const result = await status();
      assert.equal(result[14], 0);
      assert.equal(result.readUInt32LE(16), i + 1);
      assert.equal(mean(bytes, width, height, channels, params[1]), expectedMean);
      assert.equal(result[20], expectedMean);
      assert.equal(result[15], expectedPins);
      await onFrame({ name, width, height, channels, bytes, mean: result[20], pins: result[15] });
    }
    // Let the server see our FIN and release its exclusive import before
    // the next probe on the same port starts its device-list request.
    const closed = once(host.socket, 'close');
    host.socket.end();
    host.socket.resume();
    await closed;
  } finally {
    host.socket.destroy();
  }
}
