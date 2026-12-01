import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAt } from '../src/discovery.mjs';
import { ExecutionFault, XmegaCPU } from '../src/xmega.mjs';

test('BLD copies T into any register bit in one clock, preserves flags, and guards fall-through', () => {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  const cpu = new XmegaCPU({flash, present});
  for (let register = 0; register < 32; register++) {
    for (let bit = 0; bit < 8; bit++) {
      const pc = register * 8 + bit, opcode = 0xf800 | (register << 4) | bit;
      flash.set([opcode & 255, opcode >>> 8], 2 * pc);
      present.fill(1, 2 * pc, 2 * pc + 2);
      const decoded = decodeAt(cpu, pc);
      assert.equal(decoded.mnemonic, 'BLD');
      assert.deepEqual(decoded.operands, {register, bit});
      for (let value = 0; value < 256; value++) {
        for (const transfer of [0, 1]) {
          cpu.pc = pc;
          cpu.r[register] = value;
          cpu.sreg = (value & 0xbf) | (transfer << 6);
          const before = cpu.state(), event = cpu.step();
          const registers = before.registers.slice();
          registers[register] = (value & ~(1 << bit)) | (transfer << bit);
          assert.equal(event.mnemonic, 'BLD');
          assert.deepEqual(event.after, {...before, registers, pcWord: pc + 1, cycles: before.cycles + 1});
          assert.deepEqual(event.accesses.map(a => a.addressByte), [2 * pc, 2 * pc + 1]);
        }
      }
    }
  }
  cpu.pc = flash.length / 2 - 1;
  flash.set([0x97, 0xf9], 2 * cpu.pc);
  present.fill(1, 2 * cpu.pc);
  cpu.sreg = 0x40;
  cpu.r[25] = 0;
  const before = cpu.state(), steps = cpu.steps;
  assert.throws(() => cpu.step(), ExecutionFault);
  assert.deepEqual(cpu.state(), before);
  assert.equal(cpu.steps, steps);
});
