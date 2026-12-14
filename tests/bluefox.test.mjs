import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHex } from '../src/hex.mjs';
import { BlueFoxBoard } from '../boards/bluefox/board.mjs';
import { BlueFoxCamera, defaults } from '../boards/bluefox/camera.mjs';
import { expose, FIELD, HEIGHT, MAX_IMAGES, meter, sampleSensor, WIDTH } from '../boards/bluefox/sensor.mjs';
import { colorBars } from '../boards/bluefox/targets.mjs';

const firmware = parseHex(readFileSync(new URL('../examples/bluefox/inspect.hex', import.meta.url), 'utf8'));
const scene = (v = 0) => new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(v);
const capture = (camera, start = camera.cycle) => {
  assert.ok(camera.trigger(start));
  camera.advance(camera.pending.readyAt);
  return camera.last;
};
function report(board, settings = {}) {
  board.camera.configure(settings);
  const next = board.reports + 1, limit = board.cpu.cycles + 400_000;
  while (board.reports < next && board.cpu.cycles < limit) board.step();
  assert.equal(board.reports, next);
  return board.report;
}

test('real AVR program uses a TCC0 interrupt, PC0 request, PA/PB comparison and a PD2 strobe', () => {
  const board = new BlueFoxBoard(firmware);
  const { camera } = board;
  assert.equal(board.pin, null);
  assert.equal(board.report, null);
  assert.equal(board.gpio.drive('D', 0).drive, null);
  const first = report(board);
  assert.deepEqual([first.mean, first.threshold, first.pass, first.timeout], [25, 100, 1, 0]);
  const start = camera.triggeredAt;
  assert.ok(start >= 200_000 && start < 200_100);
  assert.equal(board.overflows, 1);
  assert.equal(board.cpu.r[20], first.mean);
  assert.equal(board.cpu.r[21], first.threshold);
  assert.equal(board.gpio.port('D').out, 5);
  const second = report(board, { offset: 96 });
  assert.ok(Math.abs(camera.triggeredAt - start - 200_000) <= 1);
  assert.ok(second.mean > 150);
  assert.deepEqual([second.pass, second.timeout, board.gpio.port('D').out], [0, 0, 4]);
  const boundary = report(board, { threshold: second.mean });
  assert.equal(boundary.pass, 0, 'equal grey levels are rejected');
  assert.equal(report(board, { threshold: second.mean + 1 }).pass, 1);
  assert.equal(board.snapshot().camera.frames, 4);
});

test('disconnected, late and restored camera cannot reuse a good result', () => {
  const board = new BlueFoxBoard(firmware);
  assert.equal(report(board).pass, 1);
  const timeout = report(board, { connected: false });
  assert.deepEqual([timeout.pass, timeout.timeout, timeout.mean, timeout.frame], [0, 1, null, null]);
  assert.ok(timeout.elapsedUs >= 50_000 && timeout.elapsedUs < 50_020);
  assert.equal(board.camera.last, null);
  assert.equal(board.gpio.port('D').out, 6);
  const late = report(board, { connected: true, exposureMs: 40 });
  assert.deepEqual([late.pass, late.timeout, late.mean], [0, 1, null]);
  assert.ok(board.camera.pending);
  const ok = report(board, { exposureMs: 4 });
  assert.deepEqual([ok.pass, ok.timeout, ok.frame, ok.trigger], [1, 0, 3, 4]);
  assert.equal(board.timeouts, 2);
});

test('batch playback matches single stepping at idle, timer TOP, pending captures and the exact report', () => {
  const normal = new BlueFoxBoard(firmware), fast = new BlueFoxBoard(firmware);
  for (const limit of [1001, 15009, 199991, 199999, 200000, 200008, 200023, 238979, 238993, 239001,
    330000, 399999, 400000, 473333, 561309, 620000, 700024, 900000, 1123456]) {
    if (limit === 473333) for (const b of [normal, fast]) b.camera.configure({ connected: false });
    if (limit === 900000) for (const b of [normal, fast]) b.camera.configure({ connected: true, offset: 96 });
    while (normal.cpu.cycles < limit) normal.step();
    while (fast.cpu.cycles < limit) fast.runDemoBatch(limit);
    assert.deepEqual(fast.cpu.state(), normal.cpu.state());
    assert.deepEqual(fast.snapshot(), normal.snapshot());
    assert.deepEqual(fast.cpu.bus.pmic.snapshot(), normal.cpu.bus.pmic.snapshot());
  }
  report(normal);
  const next = fast.camera.triggers + 1;
  while (fast.reports < next && fast.cpu.cycles < 1_500_000) fast.runDemoBatch(1_500_000, next);
  assert.deepEqual(fast.cpu.state(), normal.cpu.state());
  assert.deepEqual(fast.snapshot(), normal.snapshot());
});

test('a different firmware never gets synthetic triggers or decisions, even when PC0 stays high', () => {
  // LDI R16,1 / STS PORTC.DIRSET,R16 / STS PORTC.OUTSET,R16 / RJMP -1
  const flash = firmware.flash.slice();
  flash.set([1, 224, 0, 147, 65, 6, 0, 147, 69, 6, 255, 207]);
  const board = new BlueFoxBoard({ flash, present: firmware.present });
  while (board.cpu.cycles < 100_000) board.step();
  assert.deepEqual([board.camera.triggers, board.camera.frames, board.pin], [1, 1, 1]);
  assert.equal(board.cpu.read(0x648), 3);
  assert.equal(board.cpu.read(0x608), 25);
  assert.equal(board.report, null);
  assert.throws(() => board.cpu.read(0x688), { classification: 'GPIO_UNRESOLVED_INPUT' });
});

test('capture settings latch on the trigger and READY changes at the simulated clock boundary', () => {
  const camera = new BlueFoxCamera();
  assert.equal(camera.trigger(70), true);
  const readyAt = 70 + 2 * (4000 + 10 + 32 + 480 * 32 + 30 * 1.6 + 32);
  assert.equal(camera.pending.readyAt, readyAt);
  camera.configure({ offset: 96, threshold: 40, binning: 1 });
  assert.equal(camera.trigger(100), false);
  assert.equal(camera.overruns, 1);
  assert.equal(camera.threshold, 100);
  camera.advance(readyAt - 1);
  assert.equal(camera.takeFrame(), null);
  assert.equal(camera.ready, false);
  camera.advance(readyAt);
  assert.equal(camera.ready, true);
  assert.deepEqual([camera.last.width, camera.last.height, camera.last.mean], [320, 240, 25]);
  const pixels = camera.takeFrame();
  assert.equal(pixels.length, 320 * 240 * 4);
  structuredClone(pixels, { transfer: [pixels.buffer] });
  assert.equal(camera.takeFrame(), null);
  assert.equal(camera.trigger(readyAt), true);
  assert.equal(camera.ready, false);
  camera.advance(camera.pending.readyAt);
  assert.equal(camera.threshold, 40);
  assert.equal(camera.last.width, WIDTH);
  assert.ok(camera.last.mean > 150);
  assert.throws(() => camera.advance(1), /backwards/);
});

test('disconnect cancels the outstanding trigger and reset clears counters but preserves the settings', () => {
  const camera = new BlueFoxCamera({ color: true });
  camera.trigger(10);
  camera.configure({ connected: false });
  camera.configure({ connected: true });
  camera.advance(500_000);
  assert.equal(camera.ready, false);
  assert.equal(camera.frames, 0);
  capture(camera);
  camera.reset();
  assert.deepEqual(camera.snapshot(), {
    settings: { ...defaults, color: true }, images: 0, playlist: 0, frames: 0, triggers: 0, overruns: 0,
    ready: false, busy: false, last: null,
  });
  assert.equal(camera.takeFrame(), null);
});

test('local sequence cycles, owns its frames, and replaces the source atomically', () => {
  const camera = new BlueFoxCamera();
  const a = scene(20), b = scene(223);
  camera.loadImages([a, b]);
  a.fill(200);
  for (const [index, mean] of [[0, 20], [1, 223], [0, 20]]) {
    const frame = capture(camera);
    assert.deepEqual([frame.index, frame.mean], [index, mean]);
  }
  camera.trigger(camera.cycle);
  camera.loadImages([scene(75)]);
  camera.advance(camera.pending.readyAt);
  assert.equal(camera.last.mean, 223, 'the pending frame still refers to the previous sequence');
  assert.deepEqual([camera.last.index, camera.last.count, camera.last.playlist], [1, 2, 1]);
  assert.equal(camera.snapshot().playlist, 2);
  assert.throws(() => camera.loadImages([b, new Uint8ClampedArray(4)]), RangeError);
  assert.throws(() => camera.loadImages([]), RangeError);
  assert.throws(() => camera.loadImages(Array(MAX_IMAGES + 1).fill(a)), RangeError);
  assert.equal(capture(camera).mean, 75);
  camera.reset();
  assert.equal(capture(camera).index, 0);
});

test('invalid input cannot change live settings or address outside a frame', () => {
  const camera = new BlueFoxCamera();
  for (const patch of [{ color: 1 }, { threshold: -1 }, { threshold: 256 }, { connected: 'off' },
    { source: 'sequence' }, { source: 'other' }, { exposureMs: 0 }, { exposureMs: 41 },
    { offset: 97 }, { offset: NaN }, { x: 25 }, { x: WIDTH }, { y: 0 }, { binning: 4 }, { extra: true }]) {
    assert.throws(() => camera.configure(patch), RangeError);
    assert.deepEqual(camera.settings, defaults);
  }
});

test('GRBG sampling, bilinear interpolation and reflection retain every edge of a constant colour field', () => {
  const input = scene();
  for (let p = 0; p < input.length; p += 4) {
    input[p] = 180; input[p + 1] = 90; input[p + 2] = 5; input[p + 3] = 255;
  }
  const raw = sampleSensor(input, 4, true);
  assert.deepEqual([raw[0], raw[1], raw[WIDTH], raw[WIDTH + 1]], [90, 180, 5, 90]);
  for (const binning of [1, 2]) {
    const { pixels, width, height } = expose(input, { ...defaults, color: true, binning });
    for (const index of [0, width - 1, width * (height - 1), width * height - 1, width + 1]) {
      assert.deepEqual([...pixels.subarray(index * 4, index * 4 + 4)], [180, 90, 5, 255]);
    }
  }
});

test('mono exposure clips at 255 and binning averages four independent pixels', () => {
  const input = scene(10);
  input.fill(254, 0, 4);
  input.fill(30, 4, 8);
  input.fill(90, 4 * WIDTH, 4 * WIDTH + 4);
  const original = expose(input, { ...defaults, binning: 1 });
  assert.equal(original.pixels[0], 254);
  const binned = expose(input, defaults);
  assert.deepEqual([...binned.pixels.subarray(0, 8)], [96, 96, 96, 255, 10, 10, 10, 255]);
  const high = expose(input, { ...defaults, exposureMs: 8, binning: 1 });
  assert.deepEqual([...high.pixels.subarray(0, 8)], [255, 255, 255, 255, 60, 60, 60, 255]);
});

test('metering addresses the same patch of sensor space at either binning and after a transferred frame', () => {
  for (const binning of [1, 2]) {
    const camera = new BlueFoxCamera({ source: 'bars', color: true, binning, x: FIELD / 2, y: FIELD / 2 });
    assert.equal(capture(camera).mean, 255);
    const pixels = camera.takeFrame();
    structuredClone(pixels, { transfer: [pixels.buffer] });
    camera.configure({ x: WIDTH - FIELD / 2 });
    assert.equal(capture(camera).mean, 0);
    assert.equal(camera.takeFrame(), null, 'unchanged image does not need another worker transfer');
    const image = expose(colorBars(), { ...defaults, binning });
    assert.equal(meter(image, { ...defaults, binning, x: 520 }), 77); // Red bar.
  }
});
