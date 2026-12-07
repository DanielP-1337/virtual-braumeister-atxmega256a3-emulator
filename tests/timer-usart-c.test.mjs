import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseHex } from '../src/hex.mjs';
import { TimerBoard } from '../src/timer-board.mjs';

const example = new URL('../examples/timer-usart-c/', import.meta.url);
const period = 1_000_000;

function receiveFromReset(image, ticks) {
  const entries = [], bytes = [], stops = [];
  const board = new TimerBoard(image, {
    onTransmit(cycle, byte) { stops.push(cycle); bytes.push(byte); },
  });
  assert.equal(board.cpu.pc, 0);
  while (board.clock.ctrla === 0 && board.cpu.cycles < 10_000) board.step();
  const start = board.cpu.cycles;
  assert.equal(board.snapshot().divider, 64);
  assert.equal(board.counter.per, 15624);
  assert.equal(board.cpu.read(0x0660) & 8, 8); // PORTD.DIR, TX on PD3

  // Keep the CPU and shifter running past RETI and the last stop bit.
  while (board.cpu.cycles < start + ticks * period + 25_000) {
    board.step();
    if (board.overflows !== entries.length) {
      assert.equal(board.cpu.pc, 0x001c); // TCC0_OVF vector, in words
      assert.equal(board.cpu.bus.pmic.executingLevel, 1);
      assert.equal(bytes.length, entries.length * 9);
      entries.push(board.cpu.cycles);
    }
  }
  assert.equal(entries.length, ticks);
  // Free-running /64 prescaler, OVF at TOP, then a 0–1 clock wait
  // for the idle RJMP to retire and two clocks for interrupt entry.
  const firstTop = Math.floor(start / 64) * 64 + 15624 * 64;
  for (const [i, entry] of entries.entries()) {
    const latency = entry - (firstTop + i * period);
    assert.ok(latency === 2 || latency === 3, 'interrupt entry at clock ' + entry);
    if (i > 0) assert.ok(Math.abs(entry - entries[i - 1] - period) <= 1);
    for (let j = 1; j < 9; j++) {
      const index = i * 9 + j;
      assert.equal(stops[index] - stops[index - 1], 2080);
    }
  }
  assert.equal(board.cpu.read(0x09a1), 0x60); // DREIF and TXCIF after draining
  return Buffer.from(bytes);
}

test('the C firmware sends three numbered CRLF lines and restarts at 01 on a fresh board', () => {
  const image = parseHex(readFileSync(new URL('tick.hex', example), 'utf8'));
  assert.deepEqual(receiveFromReset(image, 3), Buffer.from('TICK 01\r\nTICK 02\r\nTICK 03\r\n'));
  assert.deepEqual(receiveFromReset(image, 1), Buffer.from('TICK 01\r\n'));
});

test('the standard AVR build copies the prefix from flash and clears the counter before main', t => {
  if (spawnSync('avr-gcc', ['--version']).error?.code === 'ENOENT') return t.skip('requires avr-gcc and avr-libc');
  const cwd = mkdtempSync(join(tmpdir(), 'timer-usart-c-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync('avr-gcc', ['-mmcu=atxmega256a3', '-DF_CPU=2000000UL', '-std=gnu11', '-Os', '-Wall',
    '-Wextra', '-o', 'tick.elf', fileURLToPath(new URL('main.c', example))], { cwd });
  execFileSync('avr-objcopy', ['-O', 'ihex', '-j', '.text', '-j', '.data', 'tick.elf', 'tick.hex'], { cwd });
  const symbols = execFileSync('avr-nm', ['-n', 'tick.elf'], { cwd, encoding: 'utf8' });
  function address(name, type) {
    const match = symbols.match(new RegExp('^([0-9a-f]+) ' + type + ' ' + name + '\\r?$', 'm'));
    assert.ok(match, 'ELF symbol ' + name + ' of type ' + type);
    return parseInt(match[1], 16);
  }
  const prefix = Buffer.from('TICK \0');
  const prefixSymbol = address('tick_prefix', 'd');
  const load = address('__data_load_start', 'A') + prefixSymbol - address('__data_start', 'D');
  const prefixAddress = prefixSymbol - 0x800000; // ELF data VMA → AVR data address
  const countAddress = address('tick_count', 'b') - 0x800000;
  const main = address('main', 'T') / 2;
  const image = parseHex(readFileSync(join(cwd, 'tick.hex'), 'utf8'));
  assert.deepEqual(Buffer.from(image.flash.subarray(load, load + prefix.length)), prefix);
  assert.ok(image.present.subarray(load, load + prefix.length).every(Boolean));
  assert.deepEqual(receiveFromReset(image, 3), Buffer.from('TICK 01\r\nTICK 02\r\nTICK 03\r\n'));

  const bytes = [];
  const board = new TimerBoard(image, { onTransmit: (_cycle, byte) => bytes.push(byte) });
  assert.equal(board.cpu.read(countAddress), 0xa5); // SRAM power-on fill
  while (board.cpu.pc !== main && board.cpu.cycles < 10_000) board.step();
  assert.equal(board.cpu.pc, main);
  assert.equal(board.cpu.read(countAddress), 0);
  for (const [i, byte] of prefix.entries()) assert.equal(board.cpu.read(prefixAddress + i), byte);

  // Change SRAM after startup to prove the ISR reads .data; exercise the wrap
  // boundary without waiting 128 simulated seconds.
  board.cpu.write(prefixAddress, 'X'.charCodeAt(0));
  board.cpu.write(countAddress, 0xfe);
  while (board.cpu.cycles < 2 * period + 25_000) board.step();
  assert.deepEqual(Buffer.from(bytes), Buffer.from('XICK FF\r\nXICK 00\r\n'));
});
