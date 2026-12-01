import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { decodeAt } from '../src/discovery.mjs';

function machine() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  present.fill(1);
  return new XmegaCPU({ flash, present });
}
const forms = [[0x900e, 26, 'X'], [0x900a, 28, 'Y'], [0x9002, 30, 'Z']];

function prepare(cpu, op, reg, pair, address) {
  cpu.pc = 0;
  const word = op | (reg << 4);
  cpu.flash.set([word & 255, word >>> 8]);
  cpu.setPair(pair, address);
}

test('LD with pre-decrement uses the new address on all 96 encodings and rejects pointer overlap', () => {
  const cpu = machine();
  for (const [op, pair, pointer] of forms) for (let reg = 0; reg < 32; reg++) {
    prepare(cpu, op, reg, pair, 0x3400);
    cpu.sram[0x13ff] = 0x81 ^ reg;
    const before = cpu.state();
    assert.deepEqual(decodeAt(cpu).operands, { register: reg, pointer, preDecrement: true, addressByte: 0x33ff });
    if (reg === pair || reg === pair + 1) {
      assert.throws(() => cpu.step(), e => e.classification === 'UNDEFINED_OPERANDS');
      assert.deepEqual(cpu.state(), before);
    } else {
      const step = cpu.step();
      assert.equal(step.mnemonic, 'LD');
      const registers = [...before.registers];
      registers[pair] = 255;
      registers[pair + 1] = 0x33;
      registers[reg] = 0x81 ^ reg;
      assert.deepEqual(step.after, { ...before, pcWord: 1, cycles: before.cycles + 3, registers });
      assert.deepEqual(step.accesses.at(-1), { space: 'sram', kind: 'read', addressByte: 0x33ff, value: registers[reg] });
    }
  }
});

test('LD pre-decrement samples I/O at the second clock and preserves both the pointer and destination on faults', () => {
  const cpu = machine(), cycles = [];
  cpu.mapMMIO(0x8c1, { read(c) { cycles.push(c); return 0xe7; } });
  for (const [op, pair] of forms) {
    prepare(cpu, op, 12, pair, 0x8c2);
    const start = cpu.cycles;
    cpu.sreg = 255;
    cpu.step();
    assert.deepEqual([cpu.r[12], cpu.pair(pair), cpu.sreg, cpu.cycles, cycles.at(-1)], [0xe7, 0x8c1, 255, start + 2, start + 2]);
    for (const address of [0, 0x806, 0x6001]) {
      prepare(cpu, op, 12, pair, address);
      const before = cpu.state(), steps = cpu.steps;
      assert.throws(() => cpu.step(), e => e.addressByte === ((address - 1) & 0xffff) && e.accessKind === 'read');
      assert.deepEqual(cpu.state(), before);
      assert.equal(cpu.steps, steps);
    }
  }
});
