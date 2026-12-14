import { readFileSync } from 'node:fs';
import { parseHex } from '../../../src/hex.mjs';
import { BlueFoxBoard } from '../board.mjs';
import { HEIGHT, WIDTH } from '../sensor.mjs';

// Private XBF1 test protocol, not an implementation of the mvBlueFOX commands.
const image = parseHex(readFileSync(new URL('../../../examples/bluefox/inspect.hex', import.meta.url), 'utf8'));
const empty = Buffer.alloc(0);

function pack(rgba, color) {
  const data = Buffer.alloc((rgba.length / 4) * (color ? 3 : 1));
  for (let src = 0, dest = 0; src < rgba.length; src += 4) {
    data[dest++] = rgba[src];
    if (color) {
      data[dest++] = rgba[src + 1];
      data[dest++] = rgba[src + 2];
    }
  }
  return data;
}

export class LabCamera {
  constructor(wake) {
    this.wake = wake;
    this.board = new BlueFoxBoard(image);
    this.position = 0;
    this.job = this.frame = this.packed = null;
  }

  close() {
    if (this.job) clearImmediate(this.job);
    this.job = this.frame = this.packed = null;
  }

  status() {
    const { camera, report } = this.board;
    const { color, binning, exposureMs, source, offset, threshold } = camera.settings;
    const info = Buffer.alloc(24);
    info.write('XBF1');
    info.writeUInt16LE(WIDTH / binning, 4);
    info.writeUInt16LE(HEIGHT / binning, 6);
    info.set([color ? 3 : 1, binning, exposureMs, source === 'bars' ? 1 : 0, offset, threshold,
      this.job ? 1 : this.frame ? 2 : 0, report ? report.pass | (report.timeout << 1) : 0], 8);
    info.writeUInt32LE(camera.frames >>> 0, 16);
    info.set([camera.last?.mean ?? 0, report?.threshold ?? 0], 20);
    return info;
  }

  control(type, request, length, data) {
    if (type === 0xc0 && request === 0x40 && length) return this.status();
    if (type !== 0x40 || this.job || this.frame) return null;
    if (request === 0x41 && length === 6) {
      const [channels, binning, exposureMs, bars, offset, threshold] = data;
      if (![1, 3].includes(channels) || bars > 1) return null;
      try {
        this.board.camera.configure({ color: channels === 3, binning, exposureMs,
          source: bars ? 'bars' : 'part', offset, threshold });
      } catch (error) {
        if (error instanceof RangeError) return null;
        throw error;
      }
      return empty;
    }
    if (request === 0x42 && length === 0) {
      // Acknowledge the control transfer first. A bulk URB can already be
      // queued while the AVR is waiting for its next timer interrupt.
      this.job = setImmediate(() => this.acquire());
      return empty;
    }
    return null;
  }

  acquire() {
    this.job = null;
    const { board } = this;
    const { camera } = board;
    const next = board.reports + 1, stop = board.cpu.cycles + 400_000;
    while (board.reports < next && board.cpu.cycles < stop) board.runDemoBatch(stop, next);
    // At 40 ms the AVR times out first. The sensor still delivers this frame.
    while (camera.pending && board.cpu.cycles < stop) board.runDemoBatch(stop);
    if (board.reports !== next || camera.last?.trigger !== next || camera.pending) {
      throw new Error('Unvollständige Aufnahme der AVR-Demo');
    }
    // Unchanged scenes are rendered once, but every exposure is transferable.
    const pixels = camera.takeFrame();
    if (pixels) this.packed = pack(pixels, camera.last.settings.color);
    this.frame = this.packed;
    this.position = 0;
    this.wake();
  }

  read(length) {
    if (!length) return empty;
    if (!this.frame) return undefined;
    const data = this.frame.subarray(this.position, this.position + length);
    this.position += data.length;
    if (this.position === this.frame.length) this.frame = null;
    return data;
  }
}
