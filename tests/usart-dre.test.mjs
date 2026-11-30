import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { PMIC } from '../src/peripherals/pmic.mjs';
import { USARTF0_CTRLA, USARTF0_DRE_VECTOR_WORD, USARTF0InterruptControl } from '../src/peripherals/usart-interrupts.mjs';

function machine(empty) {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  present.fill(1,0,4);
  // USARTF0 DRE is interrupt number 120, with two words per vector on the A3.
  flash.set([0x18,0x95], 2 * 0x00f0); // RETI
  present.fill(1, 2 * 0x00f0, 2 * 0x00f0 + 2);
  const cpu = new XmegaCPU({ flash, present });
  const interrupts = new USARTF0InterruptControl({ dataRegisterEmpty: empty });
  interrupts.register(cpu.bus.mmio);
  const pmic = new PMIC({ sources: [() => interrupts.dataRegisterEmptyInterrupt] });
  cpu.bus.attachPMIC(pmic);
  return { cpu, pmic, interrupts };
}

test('USARTF0 requests the documented DRE vector only for an empty buffer with a selected level', () => {
  let empty = true;
  const { cpu, interrupts } = machine(() => empty);
  assert.equal(USARTF0_DRE_VECTOR_WORD, 0x00f0);
  assert.equal(interrupts.dataRegisterEmptyInterrupt, null);
  for (const state of [false,true]) {
    empty=state;
    for (let control = 0; control < 256; control++) {
      cpu.write(USARTF0_CTRLA,control);
      const level = control & 3;
      const expected = state && level ? { peripheral:'USARTF0', source:'dre', level, vectorWord:0x00f0 } : null;
      assert.deepEqual(interrupts.dataRegisterEmptyInterrupt,expected);
    }
  }
  interrupts.reset();
  assert.equal(interrupts.dataRegisterEmptyInterrupt,null);
});

test('USARTF0 DRE goes through PMIC arbitration and remains asserted across acknowledge until withdrawn', () => {
  let empty = true;
  const { cpu,pmic,interrupts } = machine(() => empty);
  cpu.sreg=0x80;
  cpu.write(USARTF0_CTRLA,0x21);
  assert.equal(cpu.step().mnemonic,'NOP'); // PMIC levels are still disabled.
  cpu.write(0x00a2,1);
  const entry=cpu.step();
  assert.deepEqual([entry.eventType, entry.vectorPcWord, entry.returnPcWord, pmic.status], ['interrupt-entry',0xf0,1,1]);
  assert.deepEqual(entry.accesses.map(a=>a.kind),['write','write','write']);
  assert.equal(interrupts.dataRegisterEmptyInterrupt.level,1);
  assert.equal(cpu.step().mnemonic,'RETI');
  assert.equal(cpu.pc,1);
  empty=false;
  assert.equal(interrupts.dataRegisterEmptyInterrupt,null);
  assert.equal(cpu.step().mnemonic,'NOP');
});
