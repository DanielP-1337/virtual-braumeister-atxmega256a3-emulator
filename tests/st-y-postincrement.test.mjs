import assert from 'node:assert/strict';
import test from 'node:test';
import {decodeAt} from '../src/discovery.mjs';
import {XmegaCPU} from '../src/xmega.mjs';

function machine() {
  const flash = new Uint8Array(0x42000);
  const present = new Uint8Array(flash.length);
  present.fill(1,0,2);
  return new XmegaCPU({flash,present});
}

function select(cpu, register) {
  const opcode = Number.parseInt('1001001' + register.toString(2).padStart(5,'0') + '1001',2);
  cpu.flash[0] = opcode & 255;
  cpu.flash[1] = opcode >>> 8;
  cpu.pc = 0;
  return opcode;
}

test('ST Y+ stores all bytes from every defined source and increments Y after the bus write', () => {
  const cpu = machine();
  for (let register = 0; register < 32; register++) {
    if (register === 28 || register === 29) continue;
    const opcode = select(cpu,register);
    for (let value = 0; value < 256; value++) {
      cpu.pc = 0; cpu.sreg = value ^ 0x56; cpu.rampz = 3;
      cpu.setPair(28,0x21ff); cpu.r[register] = value;
      cpu.sram[0x200] = value ^ 255;
      const before = cpu.state(), decoded = decodeAt(cpu), step = cpu.step();
      assert.deepEqual(decoded.operands,{register,pointer:'Y',postIncrement:true,addressByte:0x21ff,value});
      assert.deepEqual([step.mnemonic,decoded.mnemonic,step.opcode],['ST Y+','ST Y+',opcode]);
      const registers = before.registers.slice();
      registers[28] = 0; registers[29] = 0x22;
      assert.deepEqual(step.after,{...before,pcWord:1,cycles:before.cycles+1,registers});
      assert.deepEqual(step.accesses.at(-1),{kind:'write',space:'sram',addressByte:0x21ff,value});
      assert.deepEqual([cpu.sram[0x1ff],cpu.sram[0x200]],[value,value ^ 255]);
    }
  }
  assert.equal(select(cpu,24),0x9389);
});

test('ST Y+ handles overlapping sources, rejected targets, retry, and the SREG wait', () => {
  const cpu = machine();
  cpu.setPair(28,0x660);
  for (const register of [28,29]) {
    select(cpu,register);
    const before = cpu.state();
    assert.throws(() => cpu.step(),{classification:'UNDEFINED_OPERANDS'});
    assert.deepEqual(cpu.state(),before);
  }
  select(cpu,24); cpu.r[24] = 0x20;
  const before = cpu.state();
  assert.throws(() => cpu.step(),/Unsupported data write/);
  assert.deepEqual(cpu.state(),before);
  const writes = [];
  cpu.mapMMIO(0x660,{write:(value,cycle) => writes.push([value,cycle,cpu.pair(28)])});
  cpu.step();
  assert.deepEqual(writes,[[0x20,1,0x660]]);
  assert.equal(cpu.pair(28),0x661);
  cpu.pc = 0; cpu.setPair(28,0x3f); cpu.sreg = 0x80;
  const step = cpu.step();
  assert.equal(step.accesses.at(-1).waitCycles,1);
  assert.deepEqual([cpu.sreg,cpu.pair(28),step.after.cycles-step.before.cycles],[0x20,0x40,2]);
});
