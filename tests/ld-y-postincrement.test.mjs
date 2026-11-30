import test from 'node:test';
import assert from 'node:assert/strict';
import { XmegaCPU } from '../src/xmega.mjs';
import { decodeAt } from '../src/discovery.mjs';
import { NVMController } from '../src/peripherals/nvm.mjs';
import { spicRegisterDataflow } from '../verification/gpio/spic-register-dataflow.mjs';

function machine(words, pc = 0, eeprom = null) {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
  for (const [offset, word] of words.entries()) {
    flash.set([word & 255, word >>> 8], 2 * (pc + offset));
    present.fill(1, 2 * (pc + offset), 2 * (pc + offset + 1));
  }
  const cpu = new XmegaCPU({ flash, present }, { eeprom });
  cpu.pc = pc;
  return cpu;
}

test('LD Rd,Y+ decodes all 32 encodings and loads every byte into every defined destination', () => {
  for (let rd = 0; rd < 32; rd++) {
    const opcode = 0x9009 | (rd << 4), cpu = machine([opcode]);
    assert.deepEqual(decodeAt(cpu).operands, { register: rd, pointer: 'Y', postIncrement: true });
    if (rd === 28 || rd === 29) continue;
    for (let byte = 0; byte < 256; byte++) {
      cpu.pc = 0;
      cpu.r.fill(byte ^ 255);
      cpu.setPair(28, 0x21ff);
      cpu.sram[0x1ff] = byte;
      cpu.sreg = 255 - byte;
      const before = cpu.state(), registers = [...before.registers];
      registers[rd] = byte;
      registers[28] = 0;
      registers[29] = 0x22;
      const event = cpu.step();
      assert.deepEqual(event.after, { ...before, pcWord: 1, cycles: before.cycles + 2, registers });
      assert.deepEqual(event.accesses.at(-1), { kind: 'read', space: 'sram', addressByte: 0x21ff, value: byte });
    }
  }
});

test('LD Rd,Y+ samples mapped IO once and accounts for the mapped EEPROM wait state', () => {
  const bytes = new Uint8Array(4096); bytes[0x13] = 0x78;
  const cpu = machine([0x9129,0x9129], 0, bytes);
  let ioReads = 0;
  cpu.mapMMIO(0x604, { read: cycle => { ioReads++; assert.deepEqual([cycle,cpu.pair(28)],[1,0x604]); return 0xdd; } });
  cpu.setPair(28, 0x604);
  cpu.step();
  assert.deepEqual([ioReads, cpu.cycles, cpu.r[18], cpu.pair(28)], [1,1,0xdd,0x605]);
  const nvm = new NVMController();
  nvm.register(cpu.bus.mmio, {clock:()=>cpu.cycles,fault:(text,details)=>cpu.fault(text,details)});
  cpu.bus.attachEEPROM(nvm);
  cpu.write(0x1cc, 8);
  cpu.setPair(28, 0x1013);
  const event = cpu.step();
  assert.deepEqual([cpu.cycles, cpu.r[18], cpu.pair(28), event.accesses.at(-1).waitCycles], [4,0x78,0x1014,1]);
});

test('LD Rd,Y+ preserves state when Y overlaps Rd, the read faults, or the next PC is invalid', () => {
  for (const [rd,address,pc,classification] of [
    [28,0x21ff,0,'UNDEFINED_OPERANDS'], [29,0x21ff,0,'UNDEFINED_OPERANDS'],
    [18,0x612,0,'UNHANDLED_MMIO'], [18,0x1000,0,'UNMAPPED_EEPROM'], [18,0xffff,0,'INVALID_DATA_ADDRESS'],
    [18,0x21ff,0x20fff,null],
  ]) {
    const cpu = machine([0x9009 | (rd << 4)],pc);
    cpu.setPair(28,address);
    const before = cpu.state();
    assert.throws(()=>cpu.step(), e=>e.name==='ExecutionFault' && (!classification || e.classification===classification));
    assert.deepEqual(cpu.state(),before);
    assert.equal(cpu.steps,0);
  }
});

test('SPI dataflow checks Y as the address for LD Rd,Y+ and permits an unrelated live X value', () => {
  for (const pointerLow of [26,28]) {
    const movFromR24 = 0x2c00 | (pointerLow << 4) | 0x208;
    const cpu = machine([0x9180, 0x08c3, movFromR24, 0x9129], 0xfd24);
    cpu.mapMMIO(0x8c3, { read: () => 0x17 });
    cpu.setPair(28,0x2110);
    const flow = spicRegisterDataflow(1);
    for (let i=0; i<3; i++) flow.observe(cpu.step(),1);
    const result = flow.result();
    if (pointerLow===28) {
      assert.deepEqual([result.status,result.failure.category,result.failure.pc], ['BOUNDARY','variable operand',0xfd27]);
      assert.match(result.failure.detail,/R28/);
    } else assert.equal(result.status,'PASS');
  }
});
