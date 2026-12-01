import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { UsartD0 } from '../src/peripherals/usartd0.mjs';

test('USARTD0 STATUS zero write preserves the interrupt levels and data buffer while RX is disabled', () => {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  flash.set([0x10,0x92,0xa1,0x09]);
  present.fill(1,0,4);
  const cpu = new XmegaCPU({flash,present}), events = [];
  const serial = new UsartD0({onAccess:e => events.push(e)});
  serial.register(cpu.bus.mmio, {fault:(m,d) => cpu.fault(m,d)});
  const status = 0x9a1;
  assert.equal(cpu.read(status),0x20);
  cpu.write(0x9a3,1);cpu.write(0x9a0,0x55);
  assert.equal(cpu.read(status),0);
  const before = cpu.state(), peripheral = serial.snapshot();
  const e = cpu.step();
  assert.deepEqual(e.after,{...before,pcWord:2,cycles:2});
  assert.deepEqual(serial.snapshot(),peripheral);
  assert.deepEqual([events.at(-1).register,events.at(-1).value,events.at(-1).cycle],['STATUS',0,2]);
  assert.equal(serial.interrupts.dataRegisterEmptyRequest(2),null);
  for (const value of [1,0x40,0x80,0xc0]) {
    assert.throws(() => cpu.write(status,value), e => e.classification==='USART_STATUS_FLAGS_UNMODELED');
    assert.deepEqual(serial.snapshot(),peripheral);
  }
  serial.reset();assert.equal(cpu.read(status),0x20);
  cpu.write(0x9a4,0x10);
  assert.throws(() => cpu.read(status), e => e.classification==='USART_STATUS_FLAGS_UNMODELED');
});
