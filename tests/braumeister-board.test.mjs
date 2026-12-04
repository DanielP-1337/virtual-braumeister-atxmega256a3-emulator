import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHex } from '../src/hex.mjs';
import { BraumeisterBoard, hasVerifiedWaitLoops } from '../boards/braumeister/board.mjs';
import { BrewDisplay } from '../boards/braumeister/display.mjs';
import { MenuRtc } from '../boards/braumeister/rtc.mjs';
import { advanceCountedWait } from '../boards/braumeister/counted-wait.mjs';
import { XmegaCPU } from '../src/xmega.mjs';
import { panelTestHex } from '../verification/browser/panel-fixture.mjs';

test('real AVR stores drive the LCD and each key is sampled via PORTF, including repeated presses', async () => {
  const image = parseHex(panelTestHex());
  assert.equal(await hasVerifiedWaitLoops(image), false);
  const board = new BraumeisterBoard(image);
  const pixel = () => [...board.display.rgba.subarray(0, 4)];
  board.runBatch(2000, 2000);
  assert.deepEqual(pixel(), [0, 0x22, 0x33, 255]);
  for (const pin of [4, 5, 6, 7, 7]) {
    assert.ok(board.keys.press(pin));
    const end = board.cpu.cycles + 100000;
    while (board.cpu.cycles < end) board.runBatch(end);
    assert.deepEqual(pixel(), [1 << pin, 0x88, 0x44, 255]);
    assert.equal(board.keys.queue.length, 0);
  }
  assert.equal(board.machine.eTransfers.length, 0);
  assert.ok(board.snapshot().frames > 0);
  assert.equal(new BraumeisterBoard(image).snapshot().pixelWrites, 0);
});

test('LCD stream handles split commands, cursor advance, deselect and clipped full-window writes', () => {
  const d = new BrewDisplay();
  function command(addr) { d.transfer(0, 0); d.transfer(0, addr); }
  function register(addr, value) { command(addr); d.transfer(8, value >>> 8); d.transfer(8, value & 255); }
  register(0x46, 1);
  register(0x44, 0x0100);
  command(0x22);
  for (let i = 0; i < 15; i++) d.transfer(8, i + 1);
  assert.equal(d.writes, 4);
  const frame = d.takeFrame();
  assert.deepEqual([...frame.slice(0, 8)], [1, 2, 3, 255, 4, 5, 6, 255]);
  assert.deepEqual([...frame.slice(1280, 1288)], [7, 8, 9, 255, 10, 11, 12, 255]);
  assert.equal(d.takeFrame(), null);
  d.transfer(0x10, 0x22); d.transfer(8, 1); d.transfer(8, 2); d.transfer(8, 3);
  assert.equal(d.writes, 4);
});

test('synthetic RTC random-read pointer advances on actual transfers and battery SRAM stays in memory', () => {
  const rtc = new MenuRtc();
  const offset = (address, value) => rtc.onTransfer({ action: 'write', address, value, index: 0, ack: true });
  const read = address => rtc.respond({ action: 'read', address, index: 0 });
  offset(0x57, 0xf0);
  assert.equal(read(0x57), 2);
  assert.equal(read(0x57), 2);
  rtc.onTransfer({ action: 'read', address: 0x57 });
  assert.equal(read(0x57), 0);
  offset(0x6f, 0x25);
  rtc.onTransfer({ action: 'write', address: 0x6f, index: 1, ack: true, value: 0x75 });
  offset(0x6f, 0x25);
  assert.equal(read(0x6f), 0x75);
  assert.equal(rtc.respond({ action: 'address', address: 0x60 }), false);
});

test('batching a counted wait agrees with single instructions across borrow and the next TCC0 interrupt', () => {
  for (const [pc, regs] of [[0x135dd, [24,25,18]], [0x7dfc, [27,18,24]], [0x7e95, [25,26,27]], [0xde5d, [24,25]]]) {
    const image = parseHex(':02000000FFCF30\n:00000001FF');
    const wide = regs.length === 3;
    const words = wide ? regs.map((r, i) => (i ? 0x4000 : 0x5001) | ((r - 16) << 4)).concat(0xf7e1) : [0x9701, 0xf7f1];
    words.forEach((op, i) => {
      const a = 2 * (pc + i);
      image.present.fill(1, a, a + 2);
      image.flash[a] = op & 255; image.flash[a + 1] = op >>> 8;
    });
    const slow = new BraumeisterBoard(image), fast = new BraumeisterBoard(image);
    for (const board of [slow, fast]) {
      const c = board.cpu;
      c.pc = pc;
      c.r[regs[0]] = 2; c.r[regs[1]] = wide ? 0 : 1;
      if (wide) c.r[regs[2]] = 1;
      c.sreg = 0xff;
      c.write(0x826, 104); c.write(0x827, 0);
      c.write(0x806, 1); c.write(0xa2, 1); c.write(0x800, 1);
      c.step({ trace: false }); // Advance beyond the PMIC level-write boundary.
      while (c.pc !== pc) board.step();
    }
    assert.ok(advanceCountedWait(fast, 999));
    assert.ok(fast.cpu.cycles <= 104);
    while (slow.cpu.cycles < fast.cpu.cycles) slow.step();
    assert.deepEqual(fast.cpu.state(), slow.cpu.state());
    for (let i = 0; i < 12 && fast.cpu.pc !== 0x1c; i++) { fast.step(); slow.step(); }
    assert.equal(fast.cpu.pc, 0x1c);
    assert.deepEqual(fast.cpu.state(), slow.cpu.state());
    assert.deepEqual(fast.cpu.sram, slow.cpu.sram);
  }
});

test('omitting fetch traces still detects holes in operands and in a skipped instruction', () => {
  for (const [first, second] of [[0x9100, 0], [0x1000, 0x9100]]) {
    const image = parseHex(':02000000FFCF30\n:00000001FF');
    image.flash[0] = first & 255; image.flash[1] = first >>> 8;
    if (second) { image.present.fill(1, 2, 4); image.flash[2] = second & 255; image.flash[3] = second >>> 8; }
    for (const recordFetch of [false, true]) {
      const c = new XmegaCPU(image);
      assert.throws(() => c.step({ trace: false, recordFetch }), { classification: 'FLASH_HOLE', addressByte: second ? 4 : 2 });
      assert.equal(c.steps, 0);
    }
  }
});
