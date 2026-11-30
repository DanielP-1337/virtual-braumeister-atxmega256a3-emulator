import assert from 'node:assert/strict';
import test from 'node:test';
import {twieAddressAck} from '../scripts/twie-input.mjs';
import {TWIMaster} from '../src/peripherals/twie.mjs';
import {runCombined} from '../verification/twie/master-read.mjs';

const opening=[1,2,3,4,5,6,7,8],identifier=[0xa5,0x5a,0xc3,0x3c,0x96,0x69,0x87,0x78];
const previous=[0,0x11,0x22,0x08,0x09,0x10,0x26,0],calendar=[0x80,0x12,0x08,0x09,0x13,0x04,0x24,0];
const hex=v=>'0x'+v.toString(16).padStart(2,'0');
const list=bytes=>bytes.map(hex).join(',');
const history=(address,offset,bytes)=>runCombined({address,offset,bytes}).transfers;
const firstTwo=[...history(0x6f,0,opening),...history(0x57,0xf0,identifier)];
const previousWire=history(0x6f,0,previous),prefix=[...firstTwo,...previousWire],nextWire=history(0x6f,0,calendar);
const peer=(nextRtc,changes={})=>twieAddressAck('0xde','0x00',{
  repeatedReadAck:'0xdf',firstReadByte:hex(opening[0]),secondReadByte:hex(opening[1]),thirdReadByte:hex(opening[2]),
  additionalReadBytes:list(opening.slice(3)),euiRead:'ack,ack,ack,'+hex(identifier[0]),euiNextBytes:list(identifier.slice(1)),
  afterEuiRtcAddress:'ack',afterEuiRtcOffset:'ack',afterEuiRtcReadAddress:'ack',afterEuiRtcReadBytes:list(previous),nextRtc,...changes
});
const writeAddress={action:'address',address:0x6f,read:false,repeated:false};
const offset={action:'write',address:0x6f,index:0,value:0};
const readAddress={action:'address',address:0x6f,read:true,repeated:true};
const read=index=>({action:'read',address:0x6f,index});

test('the third RTC profile requires a completed eight-byte predecessor and stops at each omitted or rejected phase',()=>{
  for(const bad of ['',true,'ok','ack,yes','nack,ack','ack,nack,ack','ack,ack,nack,0x01',
    'ack,ack,ack,00','ack,ack,ack,0x01,','ack,ack,ack,'+list([...calendar,1])]){
    assert.throws(()=>peer(bad));
  }
  for(const before of [undefined,list(previous.slice(1))])assert.throws(()=>peer('ack',{afterEuiRtcReadBytes:before}));
  assert.equal(Object.hasOwn(peer(undefined).report,'nextRtc'),false);
  for(const [query,events,begin] of [[writeAddress,prefix,[]],[offset,[...prefix,...nextWire.slice(0,2)],['ack']],
    [readAddress,[...prefix,...nextWire.slice(0,3)],['ack','ack']]]){
    assert.equal(peer(begin.length?begin.join(','):undefined).respond(query,events),undefined);
    for(const value of ['AcK','NaCk'])assert.equal(peer([...begin,value].join(',')).respond(query,events),value==='AcK');
  }
  const full=peer('ack,ack,ack,'+list(calendar));
  assert.deepEqual(full.report.nextRtc.readBytes,calendar);
  const prefixWrong=[...prefix];prefixWrong[firstTwo.length+5]={...previousWire[5],value:previous[0]^255};
  for(const wrong of [prefixWrong,prefix.slice(0,-1),[...prefix,...nextWire],[...firstTwo,...previousWire.slice(0,-2),previousWire.at(-1)]]){
    assert.equal(full.respond(writeAddress,wrong),undefined);
  }
  assert.equal(full.respond({...writeAddress,address:0x56},prefix),undefined);
  assert.equal(full.respond({...offset,value:1},[...prefix,...nextWire.slice(0,2)]),undefined);
});

test('the third RTC read supplies all 256 values at each exact index and keeps previous transactions independent',()=>{
  for(let i=0;i<calendar.length;i++){
    const before=[...prefix,...nextWire.slice(0,i===0?3:4+2*i)];
    for(let value=0;value<256;value++){
      const p=peer('ack,ack,ack,'+list([...calendar.slice(0,i),value]));
      assert.equal(p.respond(read(i),before),value);
      assert.equal(p.respond(read(i+1),before),undefined);
    }
  }
  const p=peer('ack,ack,ack,'+list(calendar));
  assert.equal(p.respond(read(0),history(0x6f,0,opening).slice(0,3)),opening[0]);
  assert.equal(p.respond(read(0),[...firstTwo,...previousWire.slice(0,3)]),previous[0]);
  assert.equal(p.respond(read(1),[...prefix,...nextWire.slice(0,5),{...nextWire[5],value:0}]),undefined);
  assert.equal(p.respond(read(8),[...prefix,...nextWire]),undefined);
});

test('TWIE receives the third RTC plan through the normal master and leaves the next transaction open',()=>{
  const p=peer('ack,ack,ack,'+list(calendar)),events=[...prefix];
  const master=new TWIMaster({respond:q=>p.respond(q,events),onTransfer:e=>events.push(e)});
  const write=(reg,value,cycle)=>master.access(reg,'','write',value,cycle);
  write(1,0x78,0);write(4,1,1);
  let cycle=prefix.at(-1).cycle+1;
  write(6,0xde,cycle);cycle+=9*master.clockPeriod+1;
  write(7,0,cycle);cycle+=9*master.clockPeriod+1;
  write(6,0xdf,cycle);cycle+=17*master.clockPeriod;
  for(let i=0;i<calendar.length;i++){
    assert.equal(master.access(7,'','read',null,cycle),calendar[i]);
    if(i+1<calendar.length){write(3,2,++cycle);cycle+=9*master.clockPeriod;}
  }
  write(3,7,++cycle);cycle+=2*master.clockPeriod+1;master.advanceTo(cycle);
  assert.deepEqual(events.slice(prefix.length).map(e=>e.action),nextWire.map(e=>e.action));
  const before=master.snapshot(),count=events.length;
  assert.throws(()=>write(6,0xde,cycle+1),{classification:'TWI_UNKNOWN_ACK'});
  assert.deepEqual(master.snapshot(),before);assert.equal(events.length,count);
});
