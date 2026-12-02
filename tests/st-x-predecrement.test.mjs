import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { decodeAt } from '../src/discovery.mjs';

function machine() {
  const flash = new Uint8Array(0x42000);
  return new XmegaCPU({flash, present: new Uint8Array(flash.length).fill(1)});
}

test('ST -X stores at X minus one in two AVRxm clocks and rejects overlapping sources', () => {
  const cpu = machine();
  for (let register = 0; register < 32; register++) {
    cpu.pc = 0;
    const opcode = 0x920e | register << 4;
    cpu.flash.set([opcode & 255, opcode >>> 8]);
    cpu.r[register] = 0x93 ^ register;
    cpu.setPair(26, 0x3400);
    cpu.sreg = 0xab;
    const before = cpu.state();
    const decoded = decodeAt(cpu);
    assert.equal(decoded.mnemonic, 'ST -X');
    assert.deepEqual(decoded.operands, {register, pointer: 'X', preDecrement: true,
      addressByte: 0x33ff, value: cpu.r[register]});
    if (register === 26 || register === 27) {
      assert.throws(() => cpu.step(), error => error.classification === 'UNDEFINED_OPERANDS');
      assert.deepEqual(cpu.state(), before);
    } else {
      const step = cpu.step();
      const registers = before.registers.slice();
      registers[26] = 0xff;
      registers[27] = 0x33;
      assert.deepEqual(step.after, {...before, pcWord: 1, cycles: before.cycles + 2, registers});
      assert.deepEqual(step.accesses.at(-1), {space: 'sram', kind: 'write', addressByte: 0x33ff, value: 0x93 ^ register});
      assert.equal(cpu.sram[0x13ff], 0x93 ^ register);
    }
  }
});

test('ST -X writes on clock two and preserves X on a failed or wrapped write', () => {
  const cpu = machine();
  cpu.flash.set([0x0e, 0x92]);
  cpu.r[0] = 0x73;
  const writes = [];
  cpu.mapMMIO(0x8c1, {write(value, cycle) { writes.push([value, cycle]); }});
  cpu.setPair(26, 0x8c2);
  cpu.step();
  assert.deepEqual(writes, [[0x73, 2]]);
  for (const address of [0, 0x806, 0x6001]) {
    cpu.pc = 0;
    cpu.setPair(26, address);
    const before = cpu.state(), steps = cpu.steps;
    assert.throws(() => cpu.step(), error => error.addressByte === ((address - 1) & 0xffff) && error.accessKind === 'write');
    assert.deepEqual(cpu.state(), before);
    assert.equal(cpu.steps, steps);
  }
});
