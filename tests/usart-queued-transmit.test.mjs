import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { PMIC } from '../src/peripherals/pmic.mjs';
import { USARTF0_CTRLA, USARTF0InterruptControl } from '../src/peripherals/usart-interrupts.mjs';
import { USARTF0_CTRLB, USARTF0_DATA, USARTF0Control } from '../src/peripherals/usart.mjs';

function setup() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  present.fill(1, 0, 4);
  const cpu = new XmegaCPU({flash, present}), mmio = cpu.bus.mmio;
  const fault = (message, details) => cpu.fault(message, details);
  const control = new USARTF0Control({frameFormat: () => ({mode:'asynchronous',dataBits:9})});
  const interrupt = new USARTF0InterruptControl({dataRegisterEmpty: () => control.transmitBufferEmpty});
  control.register(mmio, {mapTransmitData:true, mapTransmitQueue:true, fault});
  interrupt.register(mmio);
  const pmic = new PMIC({sources:[() => interrupt.dataRegisterEmptyInterrupt]});
  cpu.bus.attachPMIC(pmic);
  return {cpu, control, interrupt, pmic};
}

test('A second USART character is accepted for every payload even while its transfer to the shifter is undetermined', () => {
  const {cpu, control, interrupt} = setup();
  cpu.write(USARTF0_CTRLA, 0x21);
  for (let word = 0; word < 512; word++) {
    control.reset();
    cpu.write(USARTF0_CTRLB, 0x18 | (word >>> 8));
    cpu.write(USARTF0_DATA, 10);
    assert.equal(interrupt.dataRegisterEmptyInterrupt.level, 1);
    cpu.write(USARTF0_DATA, word & 255);
    assert.equal(control.unresolvedQueuedFrame, word);
    assert.equal(control.transmitBufferEmpty, null);
    assert.equal(interrupt.dataRegisterEmptyInterrupt.uncertainty.classification, 'USART_DRE_SHIFT_TIMING');
    assert.throws(() => cpu.write(USARTF0_DATA, 0), e => e.classification === 'USART_TX_SHIFT_TIMING');
    assert.equal(control.unresolvedQueuedFrame, word);
  }
});

test('Only an eligible winning DRE request needs the unknown handoff time', () => {
  const {cpu, control, interrupt, pmic} = setup();
  cpu.write(USARTF0_CTRLB, 0x18);
  cpu.write(USARTF0_DATA, 10);
  cpu.write(USARTF0_DATA, 0x68);
  assert.equal(interrupt.dataRegisterEmptyInterrupt, null);
  cpu.write(USARTF0_CTRLA, 0x21);
  pmic.ctrl = 1;
  pmic.status = 1;
  assert.equal(pmic.pending(20), null);
  pmic.status = 0;
  cpu.sreg = 0x80;
  const before = cpu.state();
  assert.throws(() => cpu.step(), e => e.classification === 'USART_DRE_SHIFT_TIMING' && !e.trace.instructionCompleted);
  assert.deepEqual(cpu.state(), before);
  control.reset();
  assert.equal(control.unresolvedQueuedFrame, null);
  assert.equal(interrupt.dataRegisterEmptyInterrupt.uncertainty, undefined);
});
