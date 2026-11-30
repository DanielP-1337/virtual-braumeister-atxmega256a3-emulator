import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAt } from '../src/discovery.mjs';
import { ExecutionFault, XmegaCPU } from '../src/xmega.mjs';

function bitStoreImage() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  for (let register = 0; register < 32; register++) {
    for (let bit = 0; bit < 8; bit++) {
      const index = register * 8 + bit;
      const opcode = 0xfa00 + 16 * register + bit;
      flash.set([opcode & 255, opcode >>> 8], 2 * index);
    }
  }
  present.fill(1, 0, 512);
  return { flash, present };
}

test('BST decodes every register and bit and copies each possible source byte into T in one clock', () => {
  const cpu = new XmegaCPU(bitStoreImage());
  for (let register = 0; register < 32; register++) {
    for (let bit = 0; bit < 8; bit++) {
      const pc = register * 8 + bit;
      const decoded = decodeAt(cpu, pc);
      assert.equal(decoded.mnemonic, 'BST');
      assert.deepEqual(decoded.operands, { register, bit });
      for (let value = 0; value < 256; value++) {
        cpu.pc = pc;
        cpu.r[register] = value;
        // Give T both starting states, independently of the selected source bit.
        const flags = (value + register + 73 * bit) & 255;
        cpu.sreg = flags;
        const before = cpu.state(), event = cpu.step();
        const copied = Math.floor(value / 2 ** bit) % 2;
        const expected = (flags & 0xbf) + 64 * copied;
        assert.deepEqual(event.after, { ...before, pcWord:pc+1, cycles:before.cycles+1, sreg:expected });
        assert.deepEqual(event.accesses.map(a => a.addressByte), [2*pc, 2*pc+1]);
      }
    }
  }
});

test('BST preserves every other SREG bit across both T outcomes and guards the next word before retirement', () => {
  const image = bitStoreImage();
  const cpu = new XmegaCPU(image);
  for (let incoming = 0; incoming < 256; incoming++) {
    for (const source of [0, 128]) {
      cpu.pc = 25 * 8 + 7;
      cpu.r[25] = source;
      cpu.sreg = incoming;
      cpu.step();
      assert.equal(cpu.sreg, (incoming & 0xbf) | (source / 2));
    }
  }
  const last = cpu.flash.length - 2;
  cpu.flash.set([0x97, 0xfb], last);
  cpu.present.fill(1, last);
  cpu.pc = last / 2;
  cpu.sreg = 0;
  cpu.r[25] = 128;
  const before = cpu.state(), steps = cpu.steps;
  assert.throws(() => cpu.step(), ExecutionFault);
  assert.deepEqual(cpu.state(), before);
  assert.equal(cpu.steps, steps);
  cpu.flash[0] = 8; // Fixed zero bit in the encoding.
  cpu.pc = 0;
  assert.equal(decodeAt(cpu).mnemonic, 'UNKNOWN');
  assert.throws(() => cpu.step(), ExecutionFault);
});
