import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseHex } from '../src/hex.mjs';
import { RESET_CLOCK_HZ, TimerBoard } from '../src/timer-board.mjs';
import { PinTrace, WINDOW_CYCLES } from '../web/scope.mjs';

const demo = parseHex(readFileSync(new URL('../examples/timer-blink/blink.hex', import.meta.url), 'utf8'));

test('assembled firmware toggles PC0 from the TCC0 overflow vector every half second', () => {
  const edges = [];
  const board = new TimerBoard(demo, { onPinChange: (cycle, drive) => edges.push([cycle, drive]) });
  assert.equal(board.snapshot().pin, null);
  while (board.cpu.cycles < 1.5 * RESET_CLOCK_HZ + 128) board.step();
  assert.deepEqual(edges.map(edge => edge[1]), [0, 1, 0, 1]);
  // The free-running prescaler is aligned to reset. Instruction boundaries
  // can shift interrupt entry by one clock relative to the previous edge.
  assert.ok(Math.abs(edges[1][0] - RESET_CLOCK_HZ / 2) <= 64);
  for (let i = 2; i < edges.length; i++) {
    assert.ok(Math.abs(edges[i][0] - edges[i - 1][0] - RESET_CLOCK_HZ / 2) <= 1);
  }
  const { period, divider, overflows } = board.snapshot();
  assert.deepEqual([period, divider, overflows], [15624, 64, 3]);
  board.cpu.write(0x0800, 0);
  const until = board.cpu.cycles + RESET_CLOCK_HZ / 2 + 128;
  while (board.cpu.cycles < until) board.step();
  assert.equal(edges.length, 4);
  assert.equal(board.snapshot().overflows, 3);
});

test('interactive and traced steps agree through the timer ISR and its three-byte return', () => {
  const fast = new TimerBoard(demo), traced = new TimerBoard(demo);
  for (const board of [fast, traced]) {
    while (!(board.cpu.sreg & 0x80)) board.step();
    board.cpu.write(0x0826, 3);
    board.cpu.write(0x0827, 0);
  }
  let entries = 0, returns = 0;
  for (let i = 0; i < 500; i++) {
    fast.step();
    const event = traced.step({ trace: true });
    if (event.eventType === 'interrupt-entry') {
      entries++;
      assert.equal(event.vectorPcWord, 0x001c);
    }
    if (event.mnemonic === 'RETI') returns++;
    assert.deepEqual(fast.cpu.state(), traced.cpu.state());
    assert.deepEqual(fast.snapshot(), traced.snapshot());
  }
  assert.ok(entries >= 2 && returns >= 2);
  assert.deepEqual(fast.cpu.sram, traced.cpu.sram);
});

test('a different reset program leaves the LED high impedance; faults identify the actual opcode', () => {
  const idle = new TimerBoard(parseHex(':02000000FFCF30\n:00000001FF'));
  for (let i = 0; i < 5000; i++) idle.step();
  assert.deepEqual(idle.snapshot(), {
    cycles: 10000, steps: 5000, pcWord: 0, pin: null, overflows: 0,
    counter: 0, period: 0xffff, divider: 0,
  });
  const unknown = new TimerBoard(parseHex(':02000000FFFF00\n:00000001FF'));
  assert.throws(() => unknown.step(), { pcWord: 0, opcode: 0xffff });
  assert.throws(() => parseHex(':' + '00'.repeat(261) + '\n:00000001FF'), /length mismatch/);
});

test('USARTD0 transmit-complete vector entry clears TXCIF and counts no TCC0 overflow', () => {
  const board = new TimerBoard(parseHex(':02000000FFCF30\n:00000001FF')); // RJMP to self
  const { cpu } = board;
  cpu.write(0x09a5, 3); // 8N1, reset baud divisor: 160 clocks/frame
  cpu.write(0x09a4, 8);
  cpu.write(0x09a3, 4); // TXC low level
  cpu.write(0x00a2, 1);
  cpu.sreg = 0x80;
  cpu.write(0x09a0, 0x41);
  while (cpu.cycles < 160) board.step();
  assert.equal(cpu.read(0x09a1), 0x60);
  const entry = board.step({ trace: true });
  assert.equal(entry.eventType, 'interrupt-entry');
  assert.equal(entry.vectorPcWord, 0x00b4);
  assert.equal(cpu.read(0x09a1), 0x20);
  assert.equal(board.overflows, 0);
});

test('scope history retains the starting level and bounds dense traces without filling unknown time', () => {
  const trace = new PinTrace(3);
  trace.record(10, 0);
  trace.record(20, 1);
  assert.deepEqual(trace.window(WINDOW_CYCLES + 10), [{ cycle: 10, level: 0 }, { cycle: 20, level: 1 }]);
  trace.record(30, 0);
  assert.equal(trace.window(40)[0].cycle, 10);
  assert.deepEqual(trace.window(3 * WINDOW_CYCLES), [{ cycle: 30, level: 0 }]);
});
