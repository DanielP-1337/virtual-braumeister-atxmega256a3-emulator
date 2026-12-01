import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { TC0Clock } from '../src/peripherals/tc0-clock.mjs';
import { TC0Counter } from '../src/peripherals/tc0-counter.mjs';
import { TC0WaveformControl } from '../src/peripherals/tc0-ctrlb.mjs';

function fixture() {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  flash.set([0x10,0x92,0x02,0x09]);  // STS TCD0.CTRLC,R1
  present.fill(1,0,4);
  const cpu = new XmegaCPU({flash,present}), bus = cpu.bus, events = [];
  const counter = new TC0Counter('TCD0'), clock = new TC0Clock('TCD0',{counter});
  const control = new TC0WaveformControl('TCD0',{clock,onAccess:e=>events.push(e)});
  counter.register(bus.mmio); clock.register(bus.mmio);
  const wiring = {mapCompareOutput:true,context:()=>({pcWord:cpu.pc}),fault:(m,d)=>cpu.fault(m,d)};
  return {cpu,bus,clock,counter,control,events,wiring};
}

test('TCD0 CTRLC stores four compare outputs with the timer stopped and preserves the prescaler and CPU flags', () => {
  const {cpu,bus,control,events,wiring} = fixture();
  control.register(bus.mmio,wiring);
  assert.equal(bus.read(0x902,0),0);
  for (let value=0;value<256;value++) {
    cpu.pc=0;cpu.r[1]=value;cpu.sreg=0xb6;
    const before=cpu.state(),event=cpu.step();
    assert.deepEqual(cpu.state(),{...before,pcWord:2,cycles:before.cycles+2});
    assert.equal(event.mnemonic,'STS');
    assert.deepEqual([events.at(-1).addressByte,events.at(-1).cycle,events.at(-1).value],[0x902,cpu.cycles,value]);
    assert.equal(bus.read(0x902,cpu.cycles),value&15);
  }
});

test('TCD0 CTRLC rejects clocked access, retains stopped writes, and tracks loss of output evidence across PWM edges', () => {
  const {cpu,bus,counter,control,wiring} = fixture();
  control.register(bus.mmio,wiring);
  bus.write(0x902,13,0);bus.write(0x901,0xc3,0);bus.write(0x900,5,0);
  assert.throws(()=>bus.write(0x902,7,1),e=>e.classification==='TCD0_COMPARE_OUTPUT_RUNNING');
  bus.write(0x900,0,1);assert.equal(bus.read(0x902,1),13);
  bus.write(0x900,5,1);bus.write(0x900,0,64);
  assert.throws(()=>bus.read(0x902,64),e=>e.classification==='TCD0_COMPARE_OUTPUT_UNKNOWN');
  cpu.cycles=64;cpu.r[1]=3;cpu.step();assert.equal(bus.read(0x902,66),3);
  counter.reset(70);assert.equal(bus.read(0x902,70),0);
});

test('TCD0 CTRLC detects a mapping collision before installing either waveform control register', () => {
  const {bus,control,clock,wiring}=fixture();
  bus.mmio.map(0x902,{read:()=>5});
  assert.throws(()=>control.register(bus.mmio,wiring),/free TCD0.CTRLC/);
  assert.equal(bus.mmio.handlers.has(0x901),false);assert.equal(clock.waveform,undefined);
  assert.equal(bus.read(0x902,0),5);
});
