import assert from 'node:assert/strict';
import test from 'node:test';
import {verifiedWifiStartup,wifiStartup} from '../verification/menu/wifi-startup.mjs';

const replyBytes=[0x4f,0x4b,0x02,0,13,10,0x80,0xff,13,10];
function profile(){
  return {sampleRate:4_000_000, requestLastStart:1000,
    frames:replyBytes.map((byte,i)=>({sample:2900+i*382,byte}))};
}

function fixture(){
  const handlers=new Map([[0xba0,{}],[0xba3,{read:()=>0x10}]]);
  const cpu={bus:{mmio:{handlers}},sram:new Uint8Array(0x4000),cycles:0};
  const machine={cpu,usart:{ctrlb:0x10},pmic:{sources:[]}};
  const peer=wifiStartup(machine,'measured',profile());
  function send(text){
    for(const byte of Buffer.from(text)){
      cpu.cycles+=3061;
      peer.transmit(byte,cpu.cycles);
    }
  }
  function read(){
    const time=peer.next();
    assert.ok(Number.isFinite(time));
    assert.equal(machine.pmic.sources[0](time-1),null);
    assert.equal(machine.pmic.sources[0](time).vectorWord,0xee);
    cpu.cycles=time;
    return handlers.get(0xba0).read(time);
  }
  send('hg?\r\n'.repeat(10));
  while(Number.isFinite(peer.next()))read();
  send('U'+'n\r\n'+'at+rsi_mac?\r');
  assert.equal(peer.next(),Infinity);
  send('\n');
  assert.equal(peer.complete,false);
  return {peer,cpu,send,read};
}

test('MAC reply starts from the actual query LF and delivers binary bytes at measured intervals',()=>{
  const {peer,cpu,send,read}=fixture();
  const end=cpu.cycles;
  for(const [i,byte] of replyBytes.entries()){
    assert.equal(peer.next(),end+(1900+i*382)*8);
    assert.equal(read(),byte);
  }
  assert.equal(peer.next(),Infinity);
  cpu.sram.set(replyBytes.slice(2,8),0x4332-0x2000);
  peer.observe(0x13670);
  cpu.sram[0x2bc1-0x2000]=1;
  peer.observe(0x7eb5);
  send('at+rsi_fwversion?\r');
  assert.equal(peer.complete,false);
  send('\n');
  assert.equal(peer.stopReason,'wifi-fwversion-query');
  assert.equal(verifiedWifiStartup(peer.report),true);
});

test('a repeated MAC query and an early version query cannot verify MAC handling',()=>{
  const retry=fixture();
  retry.send('at+rsi_mac?\r\n');
  assert.equal(retry.peer.stopReason,'unexpected-command-after-mac');
  assert.equal(verifiedWifiStartup(retry.peer.report),false);
  const early=fixture();
  early.send('at+rsi_fwversion?\r\n');
  assert.equal(verifiedWifiStartup(early.peer.report),false);
});
