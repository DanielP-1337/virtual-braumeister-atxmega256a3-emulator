import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAt } from '../src/discovery.mjs';
import { ExecutionFault, XmegaCPU } from '../src/xmega.mjs';

function shiftImage() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  for (let register = 0; register < 32; register++) {
    const opcode = 0x9406 | (register << 4);
    flash.set([opcode & 255, opcode >>> 8], 2 * register);
  }
  present.fill(1, 0, 64);
  return { flash, present };
}

test('LSR decodes all registers and retires in one AVRxm clock with only two flash fetches', () => {
  const cpu = new XmegaCPU(shiftImage());
  for (let register = 0; register < 32; register++) {
    cpu.pc = register;
    cpu.r.fill(0x55);
    cpu.r[register] = 0x81;
    cpu.sreg = 0xe1;
    const before = cpu.state(), steps = cpu.steps;
    const decoded = decodeAt(cpu);
    assert.equal(decoded.mnemonic, 'LSR');
    assert.deepEqual(decoded.operands, { register });
    const event = cpu.step();
    const registers = [...before.registers];
    registers[register] = 0x40;
    assert.deepEqual(cpu.state(), { ...before, pcWord: register + 1, cycles: before.cycles + 1, registers, sreg: 0xf9 });
    assert.equal(cpu.steps, steps + 1);
    assert.equal(event.mnemonic, 'LSR');
    assert.deepEqual(event.accesses.map(a => [a.kind,a.addressByte]), [['fetch',2*register],['fetch',2*register+1]]);
  }
});

test('LSR zero-fills bit seven and computes every status flag for all input bytes and incoming SREG values', () => {
  const cpu = new XmegaCPU(shiftImage());
  for (let value = 0; value < 256; value++) {
    const quotient = Math.floor(value / 2);
    const odd = value % 2 === 1;
    for (let initial = 0; initial < 256; initial++) {
      cpu.pc = 8;
      cpu.r[8] = value;
      cpu.sreg = initial;
      cpu.step();
      assert.equal(cpu.r[8], quotient);
      // N is zero. V and S both equal the outgoing carry.
      assert.equal(cpu.sreg, (initial & 0xe0) | (odd ? 0x19 : 0) | (quotient === 0 ? 2 : 0));
    }
  }
});

test('LSR validates the next word before changing architectural state', () => {
  const image = shiftImage(), last = image.flash.length - 2;
  image.flash.set([0x86,0x94], last);
  image.present.fill(1, last);
  const cpu = new XmegaCPU(image);
  cpu.pc = last / 2;
  cpu.r[8] = 0x83;
  cpu.sreg = 0x82;
  const before = cpu.state();
  assert.throws(() => cpu.step(), ExecutionFault);
  assert.deepEqual(cpu.state(), before);
  assert.equal(cpu.steps, 0);
});
