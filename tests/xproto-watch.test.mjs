import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { WatchBoard } from '../boards/xproto-watch/board.mjs';
import { parseHex } from '../src/hex.mjs';

const load = name => readFileSync(new URL('../examples/xproto-watch/' + name, import.meta.url), 'utf8');
const newWatch = () => new WatchBoard(parseHex(load('watch.hex')), { eeprom: parseHex(load('watch.eep'), 4096).flash });

test('Build 4143 waits for I2C, UART and SPI traffic and returns to live scope acquisition', () => {
  const b = newWatch();
  const runTo = ticks => { while (b.ticks() < ticks) b.step(); };
  const wait = seconds => runTo(b.ticks() + seconds * 32_000_000);
  const press = pin => { b.press(pin); wait(0.2); };
  for (const [seconds, pin] of [[0.2, 5], [1.5, 5], [2.2, 6], [3.1, 3]]) {
    runTo(seconds * 32_000_000);
    b.press(pin); // Dismiss About, open menu, select oscilloscope, enter.
  }
  wait(0.3);
  for (const [mode, keys, trigger, txLength, control] of [
    ['I2C', [3], 0, 2048, 0xa4],
    ['UART', [2, 0, 2], 0x4b, 1280, 0x84], // K2 selects the single buffer.
    ['SPI', [1, 0, 3], 0x4a, 1280, 0xa4],  // K1 selects the repeating buffer.
  ]) {
    if (mode === 'SPI') b.gpio.setInputSample('C', 0x10); // /SS inactive so the firmware arms the slave
    for (const pin of [0, 1, 1, ...keys, 0]) press(pin); // KBR, Logic, Protocol, mode, start
    assert.ok(b.gp[11] & 8, mode + ' analyzer is running');
    assert.equal(b.cpu.read(0x8a1), 0x20, 'USART DREIF set, RXCIF clear');
    assert.equal(b.cpu.read(0x8c2), 0, 'no complete SPI transfer');
    if (mode === 'I2C') assert.equal(b.cpu.read(0x649), 0x0f, 'SDA and SCL interrupts enabled');
    if (mode === 'UART') assert.equal(b.cpu.read(0x8a4), 0x10, 'USART receiver enabled');
    if (mode === 'SPI') assert.ok(b.cpu.read(0x8c0) & 0x40, 'SPI slave enabled');
    const header = b.display.bits.slice();
    assert.ok(header.includes(1), mode + ' displays its pin legend');
    const frames = b.display.frames;
    wait(0.12);
    assert.equal(b.display.frames, frames, mode + ' waits for a first byte');
    for (const [base, source, length] of [[0x110, trigger, 1280], [0x120, 0, txLength]]) {
      assert.equal(b.cpu.read(base), control);
      assert.equal(b.cpu.read(base + 3), source);
      assert.equal(b.word(base + 4), length, mode + ' has no received bytes');
      const start = b.word(base + 12) - 0x2000;
      assert.ok(b.cpu.sram.subarray(start, start + length).every(byte => byte === 0));
    }
    press(5); // KML closes the analyzer.
    assert.equal(b.gp[11] & 8, 0, mode + ' closed');
    assert.equal(b.cpu.read(0x649), 0);
    assert.equal(b.cpu.read(0x8a4), 0);
    assert.equal(b.cpu.read(0x8c0), 0);
    assert.ok(b.display.frames > frames);
    assert.notDeepEqual(b.display.bits, header);
    for (const base of [0x110, 0x120]) {
      const { dest, length } = b.scope.destinations.get(base);
      const samples = b.cpu.sram.subarray(dest - 0x2000, dest - 0x2000 + length);
      assert.ok(new Set(samples).size >= 8, mode + ' returns to the analog waveform');
    }
  }
  b.cpu.write(0x100, 0x40); // DMA controller reset also disarms the capture channels.
  assert.ok(b.reg.subarray(0x110, 0x150).every(byte => byte === 0));
  assert.equal(b.scope.destinations.size, 0);
});

test('the UART bit timer raises compare A each bit period and stops when the receiver closes', () => {
  const b = newWatch(), cpu = b.cpu;
  const cnt = 0x860, per = 0x866, cca = 0x868, flags = 0x84c;
  const tick = cycles => { cpu.advanceCycles(cycles); b.advanceEvents(); };
  cpu.write(per, 9); cpu.write(per + 1, 0);
  cpu.write(cca, 5);
  cpu.write(0x840, 1); // TCC1, peripheral clock / 1
  tick(4);
  assert.equal(cpu.read(cnt), 4);
  assert.equal(cpu.read(flags), 0);
  assert.equal(cpu.read(flags, cpu.cycles + 1), 0x10, 'compare is visible on the MMIO read edge');
  tick(1);
  assert.equal(cpu.read(flags), 0x10);
  cpu.write(flags, 0x10);
  tick(5);
  assert.equal(cpu.read(cnt), 0);
  assert.equal(cpu.read(flags), 1);
  tick(5);
  assert.equal(cpu.read(flags), 0x11);
  cpu.write(0x840, 0);
  cpu.write(flags, 0x11);
  tick(20);
  assert.equal(cpu.read(cnt), 5);
  assert.equal(cpu.read(flags), 0);
});

test('XOSCFAIL monitor enables require CCP and stay set until reset with stable watch clocks', () => {
  const { cpu } = newWatch();
  const fail = 0x53, ccp = 0x34;
  assert.equal(cpu.read(fail), 0);
  cpu.write(fail, 0xff);
  assert.equal(cpu.read(fail), 0);
  for (const [cycle, write, expected] of [[1, 0x01, 0x01], [3, 0xfe, 0x05], [5, 0x00, 0x05]]) {
    cpu.write(ccp, 0xd8, cycle);
    cpu.write(fail, write, cycle + 1);
    assert.equal(cpu.read(fail, cycle + 1), expected);
  }
});

test('Settings / Diagnose displays live timer counts at both clock speeds and returns to Settings', () => {
  const b = newWatch();
  const runTo = seconds => { while (b.ticks() < seconds * 32_000_000) b.step(); };
  for (const [seconds, pin] of [[0.2, 5], [1.5, 5], [2.5, 7]]) {
    runTo(seconds);
    b.press(pin); // Dismiss About, open the menu, move left to Settings.
  }
  runTo(3.5);
  assert.equal(b.gp[14], 4);
  const menu = b.display.bits.slice();
  b.press(2); // K2 opens Diagnose.
  runTo(4);
  assert.notDeepEqual(b.display.bits, menu);
  function checkTimer(until, clockHz) {
    assert.equal(b.snapshot().clockHz, clockHz);
    assert.equal(b.cpu.read(0x53), 0);
    const before = b.word(0x860); // TCC1.CNT, displayed as TMRC
    const start = b.cpu.cycles;
    const frames = b.display.frames;
    runTo(until);
    // Diagnose counts each TCC0 overflow, with CLK/4 and PER = 59999.
    const periods = (b.cpu.cycles - start) / (4 * 60_000);
    assert.ok(periods > 1 && Math.abs(b.word(0x860) - before - periods) < 1);
    assert.ok(b.display.frames > frames);
  }
  checkTimer(4.5, 2_000_000);
  b.press(1); // K3 toggles SPEED.
  runTo(5);
  checkTimer(5.5, 32_000_000);
  b.press(1);
  runTo(6);
  checkTimer(6.5, 2_000_000);
  b.press(5); // KML returns to the Settings menu.
  runTo(7.5);
  assert.deepEqual(b.display.bits, menu);
  assert.equal(b.cpu.read(0x800), 0);
});

test('leaving a reopened watch face saves its style while the CPU switches from 2 to 32 MHz', () => {
  const b = newWatch();
  const { programmingNvm: nvm, eeprom } = b.cpu.bus;
  const settings = 0x0d22; // EE_WSettings in build 4143
  const original = eeprom.slice();
  const runTo = ticks => { while (b.ticks() < ticks) b.step(); };
  for (const [seconds, pin] of [[0.2, 5], [1.5, 5], [2.5, 3], [3.5, 6]]) {
    runTo(seconds * 32_000_000);
    b.press(pin); // Dismiss About, open menu, reopen watch, change digital face style.
  }
  runTo(51 * 32_000_000);
  assert.equal(b.gp[13], original[settings] ^ 0x10);
  b.press(5); // KML saves EE_WSettings and returns directly to the menu.
  while (!nvm.operation && b.ticks() < 52 * 32_000_000) b.step();
  assert.deepEqual(nvm.operation, { command: 0x35, address: settings });
  assert.equal(b.snapshot().clockHz, 2_000_000);
  const start = b.ticks(nvm.activity.pending.startCycle);
  const deadline = start + 256_000; // 8 ms in 32 MHz ticks
  runTo(start + 128_000);
  assert.equal(b.snapshot().clockHz, 32_000_000);
  assert.equal(b.cpu.read(0x1cc), 0x0c);
  assert.ok(b.cpu.read(0x1cf) & 0x80);
  assert.equal(eeprom[settings], original[settings]);
  assert.equal(b.ticks(nvm.activity.pending.completeCycle), deadline);
  runTo(deadline);
  assert.equal(b.cpu.read(0x1cf) & 0x80, 0);
  const expected = original.slice();
  expected[settings] ^= 0x10;
  assert.deepEqual(eeprom, expected);
  runTo(52 * 32_000_000);
  assert.equal(b.gp[14], 1); // Watch menu accepts another key after the save.
  b.press(6);
  runTo(53 * 32_000_000);
  assert.equal(b.gp[14], 2); // Oscilloscope menu
});

test('Build 4143 boots, ticks, and draws both scope probes in XY mode through its menus', () => {
  const b = newWatch();
  const runTo = seconds => { while (b.ticks() < seconds * 32_000_000) b.step(); };
  const frame = () => createHash('sha256').update(b.display.bits).digest('hex');
  runTo(0.2);
  assert.equal(b.display.frames, 1);
  assert.equal(frame().slice(0, 20), '7ced8186ac80d57fae01'); // About, date, logo, version
  b.press(5);
  runTo(0.8);
  const clock = frame(), second = b.gp[0];
  assert.equal(clock.slice(0, 20), 'a6f7f96e0cbdee6fff6c');
  runTo(1.5);
  assert.equal(b.gp[0], second + 1);
  assert.notEqual(frame(), clock);
  b.press(5); // KML opens the menu
  runTo(2.2);
  b.press(6); // KUR selects the oscilloscope
  runTo(3.1);
  const menu = frame(), frames = b.display.frames;
  b.press(3); // K1 starts the oscilloscope
  runTo(3.35);
  assert.ok(b.display.frames >= frames + 3);
  assert.notEqual(frame(), menu);
  assert.ok(b.scope.samples > 1024);
  for (const base of [0x110, 0x120]) {
    const { dest, length } = b.scope.destinations.get(base);
    const samples = new Set(b.cpu.sram.subarray(dest - 0x2000, dest - 0x2000 + length));
    assert.ok(samples.size >= 8, 'ADC DMA must fill the channel with a sine wave');
  }
  const normal = frame();
  for (const pin of [0, 0, 0, 3, 1]) {
    b.press(pin);
    runTo(b.ticks() / 32_000_000 + 0.18);
  }
  assert.equal(b.gp[8] & 0x60, 0x40, 'MFFT selects XY mode');
  assert.notEqual(frame(), normal);
  // The LCD plots individual samples. Allow two pixels for quantisation
  // and a different phase at the first conversion of the acquisition.
  let matches = 0;
  for (let i = 0; i < 256; i++) {
    const t = i * 2 * Math.PI / 256;
    const x = Math.round(63.5 - 48 * Math.sin(2 * t));
    const y = Math.round(63.5 + 48 * Math.sin(3 * t));
    let lit = false;
    for (let row = y - 2; row <= y + 2; row++) {
      if (b.display.bits.subarray(row * 128 + x - 2, row * 128 + x + 3).includes(1)) lit = true;
    }
    if (lit) matches++;
  }
  assert.ok(matches >= 240, 'expected a 2:3 Lissajous figure on the firmware LCD, matched ' + matches + '/256 points');
});
