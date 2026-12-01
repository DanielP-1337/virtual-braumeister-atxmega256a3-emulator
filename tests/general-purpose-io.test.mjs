import test from 'node:test';
import assert from 'node:assert/strict';
import { XmegaCPU } from '../src/xmega.mjs';
import { registerGeneralPurposeIO } from '../src/peripherals/general-purpose-io.mjs';

function machine() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(0x42000);
  present.fill(1, 0, 8);
  return new XmegaCPU({flash, present});
}

function execute(cpu, opcode, operand = 0) {
  cpu.pc = 0;
  cpu.flash.set([opcode & 255, opcode >>> 8, operand & 255, operand >>> 8]);
  return cpu.step();
}

test('all sixteen A3 general-purpose I/O registers reset to zero and retain independent bytes', () => {
  const cpu = machine();
  registerGeneralPurposeIO(cpu.bus.mmio);
  for (let address = 0; address < 16; address++) assert.equal(cpu.read(address), 0);
  for (let value = 0; value < 256; value++) {
    for (let address = 0; address < 16; address++) cpu.write(address, (value + address) & 255);
    for (let address = 0; address < 16; address++) assert.equal(cpu.read(address), (value + address) & 255);
  }
  const reset = machine();
  registerGeneralPurposeIO(reset.bus.mmio);
  assert.ok(Array.from({length: 16}, (_, address) => reset.read(address)).every(byte => byte === 0));
});

test('IN, OUT, direct loads and stores, and Z postincrement use the same A3 GPIOR bytes', () => {
  const cpu = machine();
  registerGeneralPurposeIO(cpu.bus.mmio);
  for (let address = 0; address < 16; address++) {
    cpu.r[24] = 0x54;
    execute(cpu, 0xb800 | (24 << 4) | address); // OUT address,R24 (A5:A4 are zero).
    execute(cpu, 0xb000 | (17 << 4) | address); // IN R17,address.
    assert.equal(cpu.r[17], 0x54);
    execute(cpu, 0x6011);                       // ORI R17,1.
    execute(cpu, 0x7f1b);                       // ANDI R17,0xfb.
    execute(cpu, 0xb800 | (17 << 4) | address);
    execute(cpu, 0x9000 | (18 << 4), address);
    assert.equal(cpu.r[18], 0x51);
    cpu.r[19] = 0xa5;
    execute(cpu, 0x9200 | (19 << 4), address);
    cpu.setPair(30, address);
    execute(cpu, 0x9001 | (20 << 4));          // LD R20,Z+.
    assert.equal(cpu.r[20], 0xa5);
    assert.equal(cpu.pair(30), address + 1);
    cpu.setPair(30, address);
    cpu.r[26] = 0x30;
    execute(cpu, 0x9201 | (26 << 4));          // ST Z+,R26 on the observed high path.
    assert.equal(cpu.read(address), 0x30);
    assert.equal(cpu.pair(30), address + 1);
  }
});

test('GPIOR registration detects a collision before modifying the MMIO registry', () => {
  const cpu = machine(), registry = cpu.bus.mmio;
  registry.map(15, {read: () => 0x6a});
  assert.throws(() => registerGeneralPurposeIO(registry), /collision/);
  assert.deepEqual([...registry.handlers.keys()], [15]);
  assert.equal(cpu.read(15), 0x6a);
  assert.throws(() => cpu.read(0x10), {classification: 'UNHANDLED_MMIO'});
});
