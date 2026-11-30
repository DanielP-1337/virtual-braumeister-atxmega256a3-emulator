import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { USARTF0_CTRLB, USARTF0_DATA, USARTF0Control } from '../src/peripherals/usart.mjs';
import { USARTF0_CTRLC, USARTF0FrameControl } from '../src/peripherals/usart-frame.mjs';
import { USARTF0_CTRLA, USARTF0InterruptControl } from '../src/peripherals/usart-interrupts.mjs';

function fixture() {
  const flash = new Uint8Array(0x42000);
  const present = new Uint8Array(flash.length);
  flash.set([0x20, 0x83, 0x20, 0x83]); // Two ST Z,R18 instructions.
  present.fill(1, 0, 4);
  const cpu = new XmegaCPU({flash, present});
  const frame = new USARTF0FrameControl();
  const control = new USARTF0Control({frameFormat: () => frame.snapshot()});
  const interrupt = new USARTF0InterruptControl({dataRegisterEmpty: () => control.transmitBufferEmpty});
  const fault = (reason, detail) => cpu.fault(reason, detail);
  control.register(cpu.bus.mmio, {mapTransmitData: true, fault});
  frame.register(cpu.bus.mmio, {fault});
  interrupt.register(cpu.bus.mmio);
  cpu.write(USARTF0_CTRLA, 0x21);
  return {cpu, control, interrupt};
}

test('An idle asynchronous USART loads exactly the configured character bits and keeps the holding register empty', () => {
  const {cpu, control, interrupt} = fixture();
  for (const [code, bits] of [[0,5], [1,6], [2,7], [3,8], [7,9]]) {
    cpu.write(USARTF0_CTRLC, code | 8);
    for (let word = 0; word < 512; word++) {
      control.reset();
      cpu.write(USARTF0_CTRLB, 0x18 | (word >>> 8));
      cpu.write(USARTF0_DATA, word & 255);
      assert.equal(control.unclockedFrame, word & ((1 << bits) - 1));
      assert.equal(control.transmitBuffer, null);
      assert.equal(interrupt.dataRegisterEmptyInterrupt.level, 1);
    }
  }
});

test('The first ST retires and a second store with unknown frame progress stops before mutation', () => {
  const {cpu, control} = fixture();
  cpu.write(USARTF0_CTRLC, 0x0b);
  cpu.write(USARTF0_CTRLB, 0x18);
  cpu.setPair(30, USARTF0_DATA);
  cpu.r[18] = 10;
  const first = cpu.step();
  assert.deepEqual([first.after.pcWord, first.after.cycles, control.frameLoadedAt, control.unclockedFrame], [1,1,1,10]);
  cpu.r[18] = 99;
  const before = cpu.state();
  assert.throws(() => cpu.step(), e => e.classification === 'USART_TX_SHIFT_TIMING' && e.addressByte === USARTF0_DATA);
  assert.deepEqual(cpu.state(), before);
  assert.equal(control.unclockedFrame, 10);
  assert.throws(() => cpu.write(USARTF0_CTRLB, 0x10), e => e.classification === 'USART_TX_SHIFT_TIMING');
  control.reset();
  assert.equal(control.unclockedFrame, null);
  assert.equal(control.frameLoadedAt, null);
});
