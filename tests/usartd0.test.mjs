import assert from 'node:assert/strict';
import test from 'node:test';
import { XmegaCPU } from '../src/xmega.mjs';
import { UsartD0 } from '../src/peripherals/usartd0.mjs';
import { USARTF0Control } from '../src/peripherals/usart.mjs';
import { PMIC } from '../src/peripherals/pmic.mjs';

function fixture(options = {}) {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  present.fill(1);
  const cpu = new XmegaCPU({flash,present}), bus = cpu.bus, events = [];
  const serial = new UsartD0({onAccess:e => events.push(e), ...options});
  serial.register(bus.mmio,{context:()=>({pcWord:cpu.pc}),fault:(m,d)=>cpu.fault(m,d)});
  const pmic = new PMIC({sources:serial.interruptSources()});bus.attachPMIC(pmic);
  bus.write(0xa2,7,0);cpu.sreg=0x80;
  return {cpu,bus,serial,events,pmic};
}

test('USARTD0 selects the ATxmega256A3 DRE vector and accepts the initial 0x55 with TXEN clear', () => {
  const {cpu,bus,serial,events,pmic}=fixture();
  assert.equal(bus.read(0x9a3,0),0);assert.equal(pmic.pending(0),null);
  bus.write(0x9a3,1,1);
  const irq=cpu.step();
  assert.deepEqual([irq.eventType,irq.vectorPcWord,irq.interruptRequest.peripheral],['interrupt-entry',0xb2,'USARTD0']);
  bus.write(0x9a0,0x55,cpu.cycles);
  assert.equal(serial.control.transmitBuffer,0x55);assert.equal(serial.control.dataRegisterEmptyAt(cpu.cycles),false);
  assert.equal(serial.interrupts.dataRegisterEmptyRequest(cpu.cycles),null);
  bus.write(0x9a0,0xff,cpu.cycles);assert.equal(events.at(-1).accepted,false);assert.equal(serial.control.transmitBuffer,0x55);
  assert.equal(bus.read(0x9a4,cpu.cycles),0);
  assert.throws(()=>bus.write(0x9a4,8,cpu.cycles),e=>e.classification==='USART_TX_SHIFT_TIMING'&&e.addressByte===0x9a4);
  assert.deepEqual(events.filter(e=>e.register==='DATA').map(e=>[e.addressByte,e.peripheral]),[[0x9a0,'USARTD0'],[0x9a0,'USARTD0']]);
});

test('USARTD0 frame and baud settings are independent of USARTF0 and report their own addresses', () => {
  const {bus,serial,events}=fixture();
  const f=new USARTF0Control();f.register(bus.mmio);
  bus.write(0x9a5,0x0b,0);bus.write(0x9a6,0x19,1);bus.write(0x9a7,0xa4,2);
  bus.write(0x9a4,8,3);bus.write(0x9a0,0xaa,4);
  assert.equal(serial.control.unclockedFrame,0xaa);
  assert.deepEqual([serial.frame.snapshot().dataBits,serial.frame.snapshot().stopBits,serial.baudHigh.snapshot().bsel,serial.baudHigh.snapshot().bscale],[8,2,1049,-6]);
  assert.equal(bus.read(0xba4,5),0);
  assert.deepEqual(events.map(e=>e.addressByte),[0x9a5,0x9a6,0x9a7,0x9a4,0x9a0]);
  assert.ok(events.every(e=>e.peripheral==='USARTD0'));
  assert.throws(()=>bus.write(0x9a5,0x40,5),e=>e.classification==='USART_MODE_UNMODELED'&&e.addressByte===0x9a5);
  assert.throws(()=>bus.write(0x9a7,0x80,5),e=>e.classification==='USART_RESERVED_BSCALE'&&e.addressByte===0x9a7);
});

test('USARTD0 arbitrates uncertain receive and transmit-complete sources at their configured levels', () => {
  const {bus,pmic}=fixture();bus.write(0x9a3,0x21,0);
  assert.equal(pmic.pending(0).vectorWord,0xb2);
  bus.write(0x9a4,0x18,1);
  assert.deepEqual([pmic.pending(1).vectorWord,pmic.pending(1).uncertainty.classification],[0xb0,'USART_RX_HISTORY_UNKNOWN']);
  bus.write(0x9a3,0x0c,2);assert.equal(pmic.pending(2),null);
  bus.write(0x9a5,0x0b,3);bus.write(0x9a0,0x55,4);
  assert.deepEqual([pmic.pending(4).vectorWord,pmic.pending(4).uncertainty.classification],[0xb4,'USART_TX_COMPLETE_TIMING']);
});

test('USARTD0 registration detects occupied registers before installing any handlers', () => {
  const mapped=[];
  assert.throws(()=>new UsartD0().register({handlers:new Map([[0x9a7,{}]]),map:a=>mapped.push(a)}),/collision/);
  assert.deepEqual(mapped,[]);
});

test('clocked USARTD0 frees DATA at shift-register load and reports each completed stop bit', () => {
  const sent = [];
  const { bus, pmic, serial } = fixture({ clockedTx: true, onTransmit: (cycle, byte) => sent.push([cycle, byte]) });
  const status = cycle => bus.read(0x9a1, cycle);
  bus.write(0x9a5, 3, 0);   // 8N1
  bus.write(0x9a6, 12, 0);  // 208 clocks/bit
  bus.write(0x9a4, 8, 0);   // TXEN
  bus.write(0x9a3, 4, 0);   // low-level TXC
  assert.equal(status(0), 0x20);

  bus.write(0x9a0, 0x41, 10);
  assert.equal(status(10), 0x20);
  bus.write(0x9a0, 0x42, 11);
  bus.write(0x9a0, 0xff, 12);  // Full holding register ignores the write.
  assert.equal(status(2089), 0);
  assert.deepEqual(sent, []);
  assert.equal(status(2090), 0x20);
  assert.deepEqual(sent, [[2090, 0x41]]);
  assert.equal(pmic.pending(4169), null);
  assert.equal(pmic.pending(4170).vectorWord, 0xb4);
  assert.equal(status(4170), 0x60);
  assert.deepEqual(sent, [[2090, 0x41], [4170, 0x42]]);
  bus.write(0x9a1, 0x40, 4171);  // TXCIF is write-one-to-clear.
  assert.equal(status(4171), 0x20);
  assert.equal(pmic.pending(4171), null);

  bus.write(0x9a0, 0x43, 5000);
  serial.reset();
  assert.equal(status(7080), 0x20);
  assert.equal(sent.length, 2);
});

test('USARTD0 times buffered frames from CLK2X, the latched baud divisor and the frame format', () => {
  const sent = [];
  const { bus } = fixture({ clockedTx: true, onTransmit: (cycle, word) => sent.push([cycle, word]) });
  bus.write(0x9a5, 0x2a, 0);  // 7E2 = 11 bits
  bus.write(0x9a7, 0xa1, 0);  // BSCALE = -6, BSEL = 0x101 on the low-byte write
  bus.write(0x9a6, 1, 0);
  bus.write(0x9a7, 0x10, 0);  // Stage BSCALE = +1 for the next baud update.
  bus.write(0x9a0, 0xff, 0);  // Preload DATA before enabling TX.
  assert.equal(bus.read(0x9a1, 5), 0);
  bus.write(0x9a4, 0x0c, 10); // TXEN | CLK2X
  bus.write(0x9a0, 0x80, 11);

  // 11 * 8 * (1 + 257/64) = 441.375 clocks. A late read drains both frames.
  assert.equal(bus.read(0x9a1, 900), 0x60);
  assert.deepEqual(sent, [[452, 0x7f], [893, 0]]);
  bus.write(0x9a6, 2, 901);
  bus.write(0x9a0, 1, 902);   // 11 * 8 * (2+1) * 2 = 528 clocks
  bus.read(0x9a1, 1430);
  assert.deepEqual(sent.at(-1), [1430, 1]);
});
