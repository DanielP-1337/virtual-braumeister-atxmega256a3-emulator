import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAt } from '../src/discovery.mjs';
import { ExecutionFault, XmegaCPU } from '../src/xmega.mjs';

test('SET sets only the SREG transfer bit in one clock and makes it available to BLD', () => {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  flash.set([0x68, 0x94, 0x97, 0xf9]); // SET followed by BLD R25,7.
  present.fill(1, 0, 4);
  const cpu = new XmegaCPU({flash, present});
  assert.equal(decodeAt(cpu).mnemonic, 'SET');
  for (let flags = 0; flags < 256; flags++) {
    cpu.pc = 0;
    cpu.sreg = flags;
    cpu.r[25] = 0x46;
    const before = cpu.state(), irqStep = cpu.interruptEnableStep;
    const event = cpu.step();
    assert.equal(event.mnemonic, 'SET');
    assert.deepEqual(event.after, {...before, pcWord: 1, cycles: before.cycles + 1, sreg: flags | 0x40});
    assert.deepEqual(event.accesses.map(a => [a.kind, a.addressByte]), [['fetch', 0], ['fetch', 1]]);
    assert.equal(cpu.interruptEnableStep, irqStep);
    cpu.step();
    assert.equal(cpu.r[25], 0xc6);
    assert.equal(cpu.sreg, flags | 0x40);
  }
  cpu.pc = flash.length / 2 - 1;
  flash.set([0x68, 0x94], 2 * cpu.pc);
  present.fill(1, 2 * cpu.pc);
  cpu.sreg = 0x82;
  const before = cpu.state(), steps = cpu.steps;
  assert.throws(() => cpu.step(), ExecutionFault);
  assert.deepEqual(cpu.state(), before);
  assert.equal(cpu.steps, steps);
});
