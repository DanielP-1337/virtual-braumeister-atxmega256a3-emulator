import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { decodeAt } from '../src/discovery.mjs';

test('NEG computes the AVR two’s complement and six flags for all input bytes and incoming flags', () => {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  present.fill(1);
  const cpu = new XmegaCPU({ flash, present });
  for (let d = 0; d < 32; d++) {
    const word = 0x9401 | (d << 4);
    flash[2*d] = word & 255;
    flash[2*d+1] = word >>> 8;
    assert.deepEqual([decodeAt(cpu,d).mnemonic, decodeAt(cpu,d).operands.register], ['NEG',d]);
  }
  for (let byte = 0; byte < 256; byte++) for (let flags = 0; flags < 256; flags++) {
    const reg = (byte + flags) % 32, result = (-byte) & 255;
    cpu.pc = reg;
    cpu.r[reg] = byte;
    cpu.sreg = flags;
    const before = cpu.state(), registers = [...before.registers];
    registers[reg] = result;
    const negative = result >= 128, overflow = result === 128;
    const expected = (flags & 0xc0) | ((result | byte) & 8 ? 0x20 : 0) | (negative !== overflow ? 0x10 : 0) |
      (overflow ? 8 : 0) | (negative ? 4 : 0) | (result === 0 ? 2 : 1);
    const e = cpu.step();
    assert.equal(e.mnemonic, 'NEG');
    assert.deepEqual(e.after, { ...before, registers, sreg: expected, pcWord: reg+1, cycles: before.cycles+1 });
  }
  cpu.pc = flash.length/2-1;
  flash.set([0x81,0x95],2*cpu.pc);
  const before = cpu.state();
  assert.throws(() => cpu.step(), /PC target outside device/);
  assert.deepEqual(cpu.state(), before);
});
