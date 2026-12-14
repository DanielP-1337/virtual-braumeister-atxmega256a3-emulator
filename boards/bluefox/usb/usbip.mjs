import { createServer } from 'node:net';
import { once } from 'node:events';
import { lab } from './descriptors.mjs';
import { STALL, UsbDevice } from './device.mjs';

// https://docs.kernel.org/usb/usbip_protocol.html
// USB/IP fields are big-endian. The enclosed USB setup packet stays little-endian.
const version = 0x0111, bus = '1-1', devid = 0x00010001;
const limit = 2048 * 1024, maxPending = 64;

function operation(code, status = 0) {
  const out = Buffer.alloc(8);
  out.writeUInt16BE(version);
  out.writeUInt16BE(code, 2);
  out.writeUInt32BE(status, 4);
  return out;
}

function record({ device, configuration, interfaces }, list) {
  const out = Buffer.alloc(312 + (list ? interfaces.size * 4 : 0));
  out.write('/sys/devices/platform/xmega-lab/usb1/' + bus);
  out.write(bus, 256);
  out.writeUInt32BE(devid >>> 16, 288);
  out.writeUInt32BE(devid & 0xffff, 292);
  out.writeUInt32BE(3, 296); // USB_SPEED_HIGH
  for (const pos of [8, 10, 12]) out.writeUInt16BE(device.readUInt16LE(pos), 292 + pos);
  out.set([device[4], device[5], device[6], configuration[5], device[17], interfaces.size], 306);
  if (list) {
    for (const [number, alternatives] of interfaces) {
      out.set(alternatives.get(0).descriptor.subarray(5, 8), 312 + 4 * number);
    }
  }
  return out;
}

function reply(command, seq, status) {
  const out = Buffer.alloc(48);
  out.writeUInt32BE(command);
  out.writeUInt32BE(seq, 4);
  out.writeInt32BE(status, 20);
  return out;
}

function session(socket, profile, trace) {
  const pending = new Map();
  const usb = new UsbDevice(profile, (error, address) => {
    for (const [seq, req] of pending) {
      if (address !== undefined && req.address !== address) continue;
      const data = error ? null : usb.transfer(req.address, req.length);
      if (data === undefined) break;
      pending.delete(seq);
      complete(req, data, error);
    }
  });
  socket.once('close', () => {
    pending.clear();
    usb.close();
  });

  function complete(req, data, error = 0) {
    const actual = data === null ? 0 : req.input ? data.length : req.length;
    let status = error || (data === null ? STALL : 0);
    if (!status && actual < req.length && (req.flags & 1)) status = -121; // -EREMOTEIO
    const header = reply(3, req.seq, status);
    header.writeUInt32BE(actual, 24);
    header.writeUInt32BE(req.packets, 32);
    trace?.({ seq: req.seq, ep: req.address, setup: req.endpoint ? undefined : req.setup.toString('hex'),
      length: req.length, actual, status });
    if (socket.destroyed) return;
    if (socket.writableLength > 2 * limit) return socket.destroy();
    socket.write(header);
    if (req.input && actual) socket.write(data);
  }

  function submit(req, body) {
    let data;
    if (req.endpoint === 0) {
      if (req.length !== req.setup.readUInt16LE(6) || (req.length && req.input !== !!(req.setup[0] & 128))) {
        return complete(req, null);
      }
      data = usb.control(req.setup, body);
    } else data = usb.transfer(req.address, req.length);
    if (data !== undefined) return complete(req, data);
    if (pending.size >= maxPending) return complete(req, null, -28); // -ENOSPC
    pending.set(req.seq, req);
  }

  // A transfer can span any number of TCP segments. Only read an OUT payload
  // after checking the whole header. Non-isochronous clients use 0 or -1.
  return function command(header) {
    const cmd = header.readUInt32BE(), seq = header.readUInt32BE(4);
    if (header.readUInt32BE(8) !== devid || pending.has(seq)) return socket.destroy();
    if (cmd === 2) {
      const target = header.readUInt32BE(20);
      const status = pending.delete(target) ? -104 : 0; // -ECONNRESET, no later RET_SUBMIT
      trace?.({ seq, unlink: target, status });
      socket.write(reply(4, seq, status));
      return;
    }
    const direction = header.readUInt32BE(12), endpoint = header.readUInt32BE(16);
    const flags = header.readUInt32BE(20), length = header.readUInt32BE(24), packets = header.readUInt32BE(32);
    if (cmd !== 1 || direction > 1 || endpoint > 15 || length > limit ||
        (!endpoint && length > 65535) || ![0, 0xffffffff].includes(packets)) return socket.destroy();
    const req = { seq, input: direction === 1, endpoint, address: endpoint | (direction << 7),
      flags, length, packets, setup: header.subarray(40) };
    if (direction === 0 && length) return { length, receive: data => submit(req, data) };
    submit(req, Buffer.alloc(0));
  };
}

export async function serveUsb({ port = 3240, profile = lab, trace } = {}) {
  const clients = new Set();
  let owner = null;
  const server = createServer(socket => {
    clients.add(socket);
    socket.setNoDelay(true);
    socket.setTimeout(10000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.once('close', () => {
      clients.delete(socket);
      if (owner === socket) owner = null;
    });

    let state = 'operation', command, payload;
    socket.on('readable', () => {
      while (!socket.destroyed && state !== 'done') {
        const size = state === 'operation' ? 8 : state === 'import' ? 32 : payload?.length ?? 48;
        const bytes = socket.read(size);
        if (!bytes) return;
        // read(n) may return a short buffer at EOF.
        if (bytes.length !== size || socket.writableLength > 2 * limit) return socket.destroy();
        if (state === 'operation') {
          if (bytes.readUInt16BE() !== version || bytes.readUInt32BE(4)) return socket.destroy();
          const op = bytes.readUInt16BE(2);
          if (op === 0x8005) {
            state = 'done';
            const count = Buffer.alloc(4);
            if (!owner) count.writeUInt32BE(1);
            return socket.end(Buffer.concat([operation(5), count, ...(owner ? [] : [record(profile, true)])]));
          }
          if (op !== 0x8003) return socket.destroy();
          state = 'import';
        } else if (state === 'import') {
          if (owner || bytes.toString('latin1', 0, bytes.indexOf(0)) !== bus) {
            state = 'done';
            return socket.end(operation(3, 1));
          }
          owner = socket;
          socket.setTimeout(0);
          command = session(socket, profile, trace);
          state = 'attached';
          socket.write(Buffer.concat([operation(3), record(profile, false)]));
        } else if (payload) {
          payload.receive(bytes);
          payload = null;
        } else payload = command(bytes);
      }
    });
  });
  server.maxConnections = 12;
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return {
    port: server.address().port,
    close() {
      for (const socket of clients) socket.destroy();
      return new Promise(resolve => server.close(resolve));
    },
  };
}
