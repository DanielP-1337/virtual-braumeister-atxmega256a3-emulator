import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAt } from '../src/discovery.mjs';
import { ExecutionFault, XmegaCPU } from '../src/xmega.mjs';

function image() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  for (let register = 0; register < 32; register++) {
    const word = 0x9400 | (register << 4);
    flash.set([word & 0xff, word >>> 8], 2 * register);
  }
  present.fill(1, 0, 64);
  return { flash, present };
}

test('COM decodes all 32 registers and changes only Rd and SREG in one AVRxm clock', () => {
  const cpu = new XmegaCPU(image());
  for (let register = 0; register < 32; register++) {
    cpu.pc = register;
    cpu.r.fill(0x55);
    cpu.r[register] = 0xa0;
    cpu.sreg = 0x82;
    const before = cpu.state(), steps = cpu.steps;
    assert.deepEqual(decodeAt(cpu).operands, { register });
    assert.equal(decodeAt(cpu).mnemonic, 'COM');
    const event = cpu.step();
    const registers = [...before.registers];
    registers[register] = 0x5f;
    assert.deepEqual(cpu.state(), { ...before, pcWord: register + 1, cycles: before.cycles + 1, registers, sreg: 0x81 });
    assert.equal(cpu.steps, steps + 1);
    assert.equal(event.mnemonic, 'COM');
    assert.deepEqual(event.accesses.map(a => [a.kind, a.addressByte]),
      [['fetch', 2 * register], ['fetch', 2 * register + 1]]);
  }
});

test('COM complements every byte, sets carry and derives S, N, Z and V for every incoming status', () => {
  const cpu = new XmegaCPU(image());
  for (let value = 0; value < 256; value++) {
    for (let initial = 0; initial < 256; initial++) {
      cpu.pc = 24;
      cpu.r[24] = value;
      cpu.sreg = initial;
      cpu.step();
      const expected = 255 - value;
      const flags = (initial & 0xe0) | (expected >= 128 ? 0x14 : 0) | (expected === 0 ? 2 : 0) | 1;
      assert.equal(cpu.r[24], expected);
      assert.equal(cpu.sreg, flags);
    }
  }
});

test('COM leaves the architectural state intact when its fall-through lies outside flash', () => {
  const fw = image(), end = fw.flash.length - 2;
  fw.flash.set([0x80, 0x95], end);
  fw.present.fill(1, end);
  const cpu = new XmegaCPU(fw);
  cpu.pc = end / 2;
  cpu.r[24] = 0xa0;
  cpu.sreg = 0x82;
  const before = cpu.state();
  assert.throws(() => cpu.step(), ExecutionFault);
  assert.deepEqual(cpu.state(), before);
  assert.equal(cpu.steps, 0);
});
