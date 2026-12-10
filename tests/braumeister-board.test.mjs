import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHex } from '../src/hex.mjs';
import { BraumeisterBoard, hasVerifiedWaitLoops } from '../boards/braumeister/board.mjs';
import { BrewDisplay } from '../boards/braumeister/display.mjs';
import { MenuRtc } from '../boards/braumeister/rtc.mjs';
import { advanceAdcPoll, advanceCountedWait } from '../boards/braumeister/counted-wait.mjs';
import { XmegaCPU } from '../src/xmega.mjs';
import { panelTestHex } from '../verification/browser/panel-fixture.mjs';
import { Kettle } from '../boards/braumeister/kettle.mjs';
import { createBrewEeprom, sensorCode } from '../boards/braumeister/brew-profile.mjs';
import { ADCASingleConversion } from '../src/peripherals/adca-conversion.mjs';
import { NVM_BASE, NVM_REGISTERS } from '../src/peripherals/nvm.mjs';
import { TIME_TICKS_PER_SECOND } from '../src/peripherals/system-clock.mjs';
import { PanelIdle } from '../boards/braumeister/idle-panel.mjs';
import { advanceLcdTransfer } from '../boards/braumeister/lcd-transfer.mjs';

test('Braumeister buffers mapped EEPROM stores with the erase/write page command selected', () => {
  const { cpu } = new BraumeisterBoard(parseHex(panelTestHex()));
  cpu.write(NVM_BASE + NVM_REGISTERS.CTRLB, 0x08); // EEMAPEN
  cpu.write(NVM_BASE + NVM_REGISTERS.CMD, 0x35);
  cpu.write(0x1380, 0x5a);
  assert.equal(cpu.read(NVM_BASE + NVM_REGISTERS.STATUS) & 0x02, 0x02); // EELOAD
  assert.equal(cpu.read(0x1380), 0xff); // The store only loads the page buffer.
});

test('a folded LCD register write uses the real SPI peer and yields at a deadline inside a command', () => {
  const b = new BraumeisterBoard(parseHex(panelTestHex()));
  const c = b.cpu, base = 0x3000, offset = base - 0x2000;
  c.pc = 0xfd16; c.r[1] = 0;
  c.setPair(28, base); c.setPair(20, base + 0x210); c.setPair(22, base + 0x215);
  c.sram.set([0xc0, 8, 0x40, 6, 16, 8, 0, 0x45, 0, 39], offset);
  c.sram.set([4, 0, 0, 0, 0, 0, 0], offset + 0x210);
  b.machine.gpio.ports.C.dir = 0xb8; b.machine.spic.ctrl = 0x5c;
  assert.equal(advanceLcdTransfer(b, 77), false);
  assert.equal(advanceLcdTransfer(b, 169), true);
  assert.equal(c.cycles, 78);
  assert.equal(b.machine.gpio.ports.C.out & 8, 0);
  assert.ok(advanceLcdTransfer(b, 400));
  assert.equal(b.display.registers[0x45], 39);
  assert.equal(b.machine.spic.completedTransfers, 4);
  assert.deepEqual([c.pc, c.cycles, c.steps], [0xfd46, 327, 197]);
  assert.equal(b.machine.spic.flags, 0);
});

function verifyPanelIdleDeadlines(state) {
  const b = new BraumeisterBoard(parseHex(panelTestHex()));
  const idle = new PanelIdle(), c = b.cpu, data = new DataView(c.sram.buffer);
  c.sram.fill(0);
  data.setUint16(0x1221, state, true);
  data.setUint16(0x1286, 6, true); // ADC poll in six ticks
  data.setUint16(0x256c, 740, true);
  c.sram[0x275c] = 16;
  c.write(0x826, 125); c.write(0x827, 0); c.write(0x806, 1);
  c.write(0xa2, 1); c.write(0x800, 6); c.sreg = 128;
  assert.equal(idle.advance(b, 60000), false); // First observation at the dispatcher.
  assert.ok(idle.advance(b, 60000));
  assert.equal(c.cycles, 60000);
  assert.equal(data.getUint16(0x1286, true), 5); // One real TOP at 32,000 clocks
  assert.equal(data.getUint16(0x256c, true), 739);
  assert.deepEqual([c.sram[0x2752], c.sram[0x275c]], [1, 32]);
  assert.ok(idle.advance(b, 10e6));
  assert.equal(data.getUint16(0x1286, true), 1); // The last tick must run the AVR handler.
  assert.equal(b.machine.tcc0.overflowFlag, true);
  assert.equal(c.cycles, 32000 + 5 * 32256);
  b.machine.tcc0.acknowledge({ peripheral: 'TCC0', vectorWord: 0x1c }, c.cycles);
  data.setUint16(0x1286, 200, true);
  b.keys.press(4);
  assert.equal(idle.advance(b, 10e6), false);
  assert.ok(idle.advance(b, 10e6));
  assert.equal(data.getUint16(0x1286, true), 200);
  assert.equal(b.machine.tcc0.overflowFlag, true);
}

for (const [screen, state] of [['mash rest', 2820], ['hop alarm', 3080], ['manual temperature editor', 4007], ['recipe list', 6010]]) {
  test(`operator idle sleep in the ${screen} stops before ADC expiry, key scan and physical RTC deadlines`,
    () => verifyPanelIdleDeadlines(state));
}

test('the accelerated ADC polling loop retires the same clocks, flags and samples as literal AVR', () => {
  const image = parseHex(':02000000FFCF30\n:00000001FF');
  const pc = 0x108a4;
  const words = [0xe185, 0x958a, 0xf7f1, 0, 0x9180, 0x206, 0xff80, 0xcff8];
  words.forEach((op, i) => { const at = 2 * (pc + i); image.present.fill(1, at, at + 2); image.flash[at] = op; image.flash[at + 1] = op >>> 8; });
  const slow = new BraumeisterBoard(image), fast = new BraumeisterBoard(image);
  for (const b of [slow, fast]) {
    b.cpu.pc = pc; b.cpu.sreg = 0x6d;
    b.machine.adca.prescaler = 6; b.machine.adca.ch0Muxctrl = 8;
    b.machine.adca.conversion.start(b.machine.adca, 1);
  }
  assert.ok(advanceAdcPoll(fast, 1600));
  while (slow.cpu.cycles < fast.cpu.cycles) slow.step();
  assert.deepEqual(fast.cpu.state(), slow.cpu.state());
  assert.equal(fast.cpu.steps, slow.cpu.steps);
  assert.deepEqual(fast.machine.adca.conversion.snapshot(), slow.machine.adca.conversion.snapshot());
});

test('2 kW heats 10 and 20 litres on the same clock, with heat loss, cooling and a boiling plateau', () => {
  for (const [litres, minutes] of [[10, 20], [20, 39]]) {
    const k = new Kettle(litres);
    assert.equal(k.temperatureAt(0), 12);
    k.setHeater(true, 0);
    assert.ok(k.temperatureAt(60) > (litres === 10 ? 14.6 : 13.3));
    assert.ok(Math.abs(k.temperatureAt(minutes * 60) - 63) < 1);
    const warm = k.temperatureAt(600);
    for (let t = 0; t <= 600; t += 5) k.advanceTo(t);
    assert.ok(Math.abs(k.temperature - warm) < 1e-10);
    k.advanceTo(12000);
    assert.equal(k.temperature, 100);
    k.setHeater(false, 12000);
    assert.ok(k.temperatureAt(12600) < 100);
    assert.ok(k.temperatureAt(12600) > 20);
    assert.throws(() => k.advanceTo(11999), RangeError);
  }
});

test('calibration maps real ADC sample codes to degrees and the seeded recipe defines real holds', () => {
  const { bytes } = createBrewEeprom(), read = new DataView(bytes.buffer);
  assert.equal(bytes[0x0c], 0xaa);
  assert.equal(read.getUint16(2, true), 1);
  assert.equal(read.getUint16(0x200, true), 63);
  assert.equal(read.getUint16(0x202, true), 30);
  assert.equal(read.getUint16(0x218, true), 100);
  const at = 0x100 + 4 * 8;
  assert.equal(sensorCode(12), 968);
  assert.equal(read.getInt16(at, true) + (968 - read.getUint16(at + 2, true)) / read.getFloat32(at + 4, true), 12);
  let code = 968;
  const conversion = new ADCASingleConversion({ clockPhase: 0, sampleInput: (pin, cycle) => {
    assert.deepEqual([pin, cycle], [1, 4]);
    return code;
  } });
  const adc = { prescaler: 0, ch0Muxctrl: 8, ch0Intflags: 0 };
  conversion.start(adc, 1);
  conversion.advanceTo(adc, 4);
  code = 2000;
  conversion.advanceTo(adc, 32);
  assert.equal(conversion.result, 968);
});

test('the actual PD0 driver switches the kettle and a mid-brew volume change preserves heat and time', () => {
  const b = new BraumeisterBoard(parseHex(panelTestHex()), { litres: 10 });
  b.cpu.write(0x665, 1, 0); // High latch, still an input.
  assert.equal(b.kettle.heating, false);
  b.cpu.write(0x661, 1, 0);
  assert.equal(b.kettle.heating, true);
  b.cpu.advanceCycles(b.machine.systemClock.cycleAt(60 * TIME_TICKS_PER_SECOND));
  const hot = b.snapshot().temperature;
  b.setVolume(20);
  assert.equal(b.snapshot().temperature, hot);
  b.cpu.write(0x666, 1, b.cpu.cycles);
  assert.equal(b.snapshot().heating, false);
  assert.throws(() => b.setVolume(15), RangeError);
});

test('one RTC falling edge per simulated second stays latched until the CPU acknowledges it', () => {
  const b = new BraumeisterBoard(parseHex(panelTestHex()));
  const { port, gpio, systemClock } = b.machine;
  gpio.write('E', 0x12, 2, 0);
  b.cpu.write(0x68a, 4, 0);
  b.cpu.write(0x689, 1, 0);
  for (let half = 1; half <= 6; half++) {
    const cycle = systemClock.cycleAt(half * TIME_TICKS_PER_SECOND / 2);
    b.cpu.advanceCycles(cycle - b.cpu.cycles);
    b.updateClock();
    const request = port.request(cycle);
    if (half % 2) {
      assert.equal(request.vectorWord, 0x56);
      assert.deepEqual(port.request(cycle + 1), request);
      b.machine.pmic.acknowledge(request, cycle + 2);
      b.machine.pmic.finishInterrupt();
    } else assert.equal(request, null);
    assert.equal(port.unobservedPins, 0);
  }
  b.rtc.sync();
  assert.equal(b.rtc.rtc[0], 0x83);
});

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

test('the LCD uses the current BGR bit for each display RAM write', () => {
  const display = new BrewDisplay();
  function write(register, ...bytes) {
    display.transfer(0, 0);
    display.transfer(0, register);
    for (const byte of bytes) display.transfer(8, byte);
  }
  write(0x46, 0, 2); // Three pixels in one row.
  write(0x22, 0x16, 0xf2, 0xfe);
  write(0x01, 0x38, 0xef); // BrewControl enables BGR.
  write(0x22, 0x16, 0xf2, 0xfe);
  write(0x01, 0x30, 0xef); // Clear only the BGR bit.
  write(0x22, 0x16, 0xf2, 0xfe);
  assert.deepEqual([...display.rgba.slice(0, 12)], [
    0x16, 0xf2, 0xfe, 255, 0xfe, 0xf2, 0x16, 255, 0x16, 0xf2, 0xfe, 255,
  ]);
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
  for (const [pc, regs] of [[0x135dd, [24,25,18]], [0x7dfc, [27,18,24]], [0x7e95, [25,26,27]],
    [0xde5d, [24,25]], [0xdedc, [24,25]]]) {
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
