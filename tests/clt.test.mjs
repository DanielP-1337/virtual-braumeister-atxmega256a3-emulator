import assert from 'node:assert/strict';
import test from 'node:test';
import {decodeAt} from '../src/discovery.mjs';
import {ExecutionFault,XmegaCPU} from '../src/xmega.mjs';

test('CLT clears only the transfer bit and the next BLD consumes zero for every incoming SREG', () => {
  const flash=new Uint8Array(0x42000),present=new Uint8Array(flash.length);
  flash.set([0xe8,0x94,0x97,0xf9]);present.fill(1,0,4);
  const cpu=new XmegaCPU({flash,present});
  assert.equal(decodeAt(cpu).mnemonic,'CLT');
  for(let sreg=0;sreg<256;sreg++){
    cpu.pc=0;cpu.sreg=sreg;cpu.r[25]=0xff;
    const before=cpu.state(),eligible=cpu.interruptEnableStep,event=cpu.step();
    assert.equal(event.mnemonic,'CLT');
    assert.deepEqual(event.after,{...before,pcWord:1,cycles:before.cycles+1,sreg:sreg&0xbf});
    assert.deepEqual(event.accesses.map(a=>[a.kind,a.addressByte]),[['fetch',0],['fetch',1]]);
    assert.equal(cpu.interruptEnableStep,eligible);
    cpu.step();assert.equal(cpu.r[25],0x7f);
  }
  cpu.pc=flash.length/2-1;cpu.sreg=0x40;
  flash.set([0xe8,0x94],flash.length-2);present.fill(1,flash.length-2);
  const before=cpu.state(),steps=cpu.steps;
  assert.throws(()=>cpu.step(),ExecutionFault);assert.deepEqual(cpu.state(),before);assert.equal(cpu.steps,steps);
});
