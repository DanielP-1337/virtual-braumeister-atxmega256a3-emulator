import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAt } from '../src/discovery.mjs';
import { XmegaCPU } from '../src/xmega.mjs';

function machine() {
  const flash = new Uint8Array(0x42000);
  return new XmegaCPU({ flash, present: new Uint8Array(flash.length).fill(1) });
}

test('MULS decodes every high register pair, writes R1:R0 and retires in two clocks', () => {
  const cpu = machine();
  for (let d = 16; d < 32; d++) for (let r = 16; r < 32; r++) {
    cpu.pc = 0;
    cpu.flash.set([(d - 16) * 16 + r - 16, 0x02]);
    for (let i = 0; i < 32; i++) cpu.r[i] = 128 + i;
    cpu.sreg = 0xff;
    const before = cpu.state();
    const expected = [...before.registers];
    const product = (d - 128) * (r - 128);
    expected[0] = product & 255;
    expected[1] = product >>> 8;
    assert.deepEqual(decodeAt(cpu).operands, {leftRegister: d, rightRegister: r});
    const step = cpu.step();
    assert.equal(step.mnemonic, 'MULS');
    assert.deepEqual(step.after, {...before, pcWord: 1, cycles: before.cycles + 2, registers: expected, sreg: 0xfc});
  }
  cpu.pc = cpu.flash.length / 2 - 1;
  cpu.flash.set([0x98, 0x02], 2 * cpu.pc);
  const before = cpu.state();
  assert.throws(() => cpu.step(), /PC target outside device/);
  assert.deepEqual(cpu.state(), before);
});

test('MULS R25,R24 agrees with signed 8-bit multiplication for all 65,536 input pairs', () => {
  const cpu = machine();
  cpu.flash.set([0x98, 0x02]);
  const signed = Int8Array.from({length: 256}, (_, index) => index);
  for (let left = 0; left < 256; left++) for (let right = 0; right < 256; right++) {
    cpu.pc = 0;
    cpu.r[25] = left;
    cpu.r[24] = right;
    const flags = cpu.sreg = (left ^ right) & 255;
    const product = signed[left] * signed[right];
    cpu.step();
    assert.equal(cpu.pair(0), product & 65535);
    assert.equal(cpu.sreg, (flags & 0xfc) | (product === 0 ? 2 : 0) | (product < 0 ? 1 : 0));
  }
});
