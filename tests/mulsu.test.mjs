import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { decodeAt } from '../src/discovery.mjs';

function machine() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  present.fill(1);
  return new XmegaCPU({ flash, present });
}

function put(cpu, pc, opcode) {
  cpu.flash[2 * pc] = opcode & 255;
  cpu.flash[2 * pc + 1] = opcode >>> 8;
}

test('MULSU uses R16 through R23, updates only R1:R0 and Z/C, and retires in two clocks', () => {
  const cpu = machine();
  for (let d = 16; d <= 23; d++) for (let r = 16; r <= 23; r++) {
    cpu.pc = 0xffff;
    const word = 0x0300 + (d - 16) * 16 + r - 16;
    put(cpu, cpu.pc, word);
    for (let i = 0; i < 32; i++) cpu.r[i] = 128 + i;
    cpu.sreg = (d << 3) ^ r;
    const value = (cpu.r[d] - 256) * cpu.r[r] + 65536;
    const before = cpu.state(), registers = [...before.registers];
    registers[0] = value % 256;
    registers[1] = Math.floor(value / 256);
    assert.deepEqual(decodeAt(cpu).operands, { leftRegister: d, rightRegister: r });
    const step = cpu.step();
    assert.equal(step.mnemonic, 'MULSU');
    assert.deepEqual(step.after, { ...before, registers, sreg: (before.sreg & 0xfc) | 1,
      pcWord: 0x10000, cycles: before.cycles + 2 });
  }
  for (const word of [0x0308, 0x0380, 0x0388]) {
    put(cpu, cpu.pc, word);
    assert.notEqual(decodeAt(cpu).mnemonic, 'MULSU');
  }
  cpu.pc = cpu.flash.length / 2 - 1;
  put(cpu, cpu.pc, 0x0346);
  const before = cpu.state();
  assert.throws(() => cpu.step(), /PC target outside device/);
  assert.deepEqual(cpu.state(), before);
});

test('MULSU agrees with signed partial products for all 65,536 operand byte pairs', () => {
  const cpu = machine();
  put(cpu, 0, 0x0346);
  for (let d = 0; d < 256; d++) for (let r = 0; r < 256; r++) {
    // Bits 0 to 6 have positive weights. The sign bit has weight -128.
    let expected = 0;
    for (let bit = 0; bit < 7; bit++) if (d & (1 << bit)) expected += r << bit;
    if (d & 128) expected -= r << 7;
    const flags = (d + r) & 255;
    cpu.pc = 0;
    cpu.r[20] = d;
    cpu.r[22] = r;
    cpu.sreg = flags;
    cpu.step();
    assert.equal(cpu.pair(0), (expected + 65536) % 65536);
    assert.equal(cpu.sreg, (flags & 0xfc) | (expected === 0 ? 2 : 0) | (expected < 0 ? 1 : 0));
  }
});
