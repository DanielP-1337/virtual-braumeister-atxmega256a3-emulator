import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { USARTF0_CTRLB, USARTF0_DATA, USARTF0Control } from '../src/peripherals/usart.mjs';
import { USARTF0_CTRLA, USARTF0InterruptControl } from '../src/peripherals/usart-interrupts.mjs';

function fixture() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  flash.set([0x20,0x83]); present.fill(1,0,2); // ST Z,R18
  const cpu = new XmegaCPU({flash,present}), events=[];
  const control = new USARTF0Control({onAccess:e=>events.push(e)});
  control.register(cpu.bus.mmio,{mapTransmitData:true,fault:(reason,details)=>cpu.fault(reason,details)});
  const interrupt = new USARTF0InterruptControl({dataRegisterEmpty:()=>control.transmitBufferEmpty});
  interrupt.register(cpu.bus.mmio);
  return {cpu,control,interrupt,events};
}

test('USARTF0 holds each DATA byte and TXB8 while TX is disabled and withdraws the DRE request', () => {
  const {cpu,control,interrupt,events}=fixture();
  cpu.write(USARTF0_CTRLA,0x21);
  for(let bit=0;bit<=1;bit++)for(let byte=0;byte<256;byte++){
    control.reset();cpu.write(USARTF0_CTRLB,0x10|bit);
    assert.equal(interrupt.dataRegisterEmptyInterrupt.level,1);
    cpu.write(USARTF0_DATA,byte);
    assert.equal(control.transmitBuffer,256*bit+byte);
    assert.equal(control.transmitBufferEmpty,false);
    assert.equal(interrupt.dataRegisterEmptyInterrupt,null);
    assert.deepEqual([events.at(-1).register,events.at(-1).accepted],['DATA',true]);
    cpu.write(USARTF0_DATA,byte^255);
    assert.equal(events.at(-1).accepted,false);
    assert.equal(control.transmitBuffer,256*bit+byte);
  }
  control.reset();assert.equal(control.transmitBufferEmpty,true);
});

test('USARTF0 rejects an unresolved shift clock before consuming DATA or enabling a pending transmitter', () => {
  const {cpu,control}=fixture();
  cpu.write(USARTF0_CTRLB,0x18);
  cpu.setPair(30,USARTF0_DATA);cpu.r[18]=0x5a;
  const before=cpu.state();
  assert.throws(()=>cpu.step(),e=>e.classification==='USART_TX_SHIFT_TIMING'&&e.addressByte===USARTF0_DATA);
  assert.deepEqual(cpu.state(),before);assert.equal(control.transmitBuffer,null);
  cpu.write(USARTF0_CTRLB,0x10);cpu.step();
  assert.equal(control.transmitBuffer,0x5a);
  assert.throws(()=>cpu.write(USARTF0_CTRLB,0x18),e=>e.classification==='USART_TX_SHIFT_TIMING'&&e.addressByte===USARTF0_CTRLB);
  assert.equal(control.ctrlb,0x10);assert.equal(control.transmitBuffer,0x5a);
  assert.throws(()=>cpu.read(USARTF0_DATA),e=>e.classification==='UNHANDLED_MMIO'&&e.accessKind==='read');
});
