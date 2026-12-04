// Explicit test inputs for the BrewControl power-on and foreground experiment.
// The USB recording contains SDA and SCL. Each additional signal is synthetic.
import {mcp79412ReadProfile} from '../../scripts/mcp79412-read-profile.mjs';

const registers=[0x6f,0x57,0x6f,0x6f], offsets=[0,0xf0,0,0];
export function capturedMenuPeer(profile,initialSram=new Uint8Array(64)) {
  const measured=mcp79412ReadProfile(profile), tx=profile.transactions;
  if(tx.length!==4 || !tx.every((t,i)=>t.address===registers[i]&&t.register===offsets[i]&&t.data.length===8)){
    throw new Error('Expected the four eight-byte MCP79412 startup reads in calendar, identifier, calendar, calendar order');
  }
  if(!(initialSram instanceof Uint8Array)||initialSram.length!==64)throw new Error('Expected a 64-byte battery-backed SRAM image');
  const initial=Uint8Array.from(initialSram);
  const count=tx.reduce((n,t)=>n+6+2*t.data.length,0);
  let lastHistory=[],lastStop=null;
  function respond(request,history){
    lastHistory=history;
    if(history.length<count)return measured.respond(request,history);
    if(history[count-1].action!=='stop')return;
    if(lastStop!==history[count-1]){
      checkCapture(history);
      lastStop=history[count-1];
    }
    // Reconstruct only committed writes. Look-ahead queries may repeat.
    let active=null,offset=null;
    const ram=initial.slice();
    for(let i=count;i<history.length;i++){
      const e=history[i];
      if(e.action==='start'||e.action==='stop'){active=null;offset=null;}
      if(e.action==='address'&&e.ack)active=e.address;
      if(e.action!=='write'||!e.ack)continue;
      if(e.index===0){offset=e.value;continue;}
      const index=offset+e.index-1-0x20;
      if(active===0x6f&&offset!==null&&index>=0&&index<ram.length)ram[index]=e.value;
    }
    const {action,address,index}=request;
    if(![0x57,0x6f].includes(address))return;
    if(action==='address')return request.read ? (request.repeated&&active===address&&offset!==null?true:undefined) : (!request.repeated?true:undefined);
    if(active!==address)return;
    if(action==='write'){
      if(index===0)return true;
      const byte=offset+index-1;
      return address===0x6f&&offset!==null&&byte>=0x20&&byte<=0x5f?true:undefined;
    }
    if(action!=='read'||offset===null)return;
    const byte=offset+index;
    if(address===0x6f&&byte<8)return tx[3].data[byte];
    if(address===0x6f&&byte>=0x20&&byte<=0x5f)return ram[byte-0x20];
    if(address===0x57&&byte>=0xf0&&byte<=0xf7)return tx[1].data[byte-0xf0];
  }
  function checkCapture(history){
    let at=0;
    function expect(record){
      const actual=history[at++];
      if(!actual||!Object.entries(record).every(([k,v])=>actual[k]===v))throw new Error('Captured bus sequence diverged at event '+at);
    }
    for(const t of tx){
      expect({action:'start'});expect({action:'address',address:t.address,read:false,ack:true});
      expect({action:'write',value:t.register,index:0,ack:true});
      expect({action:'repeated-start'});expect({action:'address',address:t.address,read:true,ack:true});
      for(const [index,value] of t.data.entries()){
        expect({action:'read',address:t.address,index,value});
        expect({action:'master-ack',address:t.address,ack:index+1<t.data.length});
      }
      expect({action:'stop'});
    }
    return at;
  }
  function verify(sram){
    const at=checkCapture(lastHistory);
    if(!tx[1].data.every((v,i)=>sram[0x4754-0x2000+i]===v))throw new Error('Eight bytes in firmware SRAM did not match the capture');
    let offset=null;
    const later=[];
    for(const e of lastHistory.slice(at)){
      if(e.action==='start')offset=null;
      if(e.action==='write'&&e.index===0){offset=e.value;later.push({address:e.address,offset,readBytes:0,writtenBytes:0});}
      if(offset!==null&&e.action==='read')later.at(-1).readBytes++;
      if(offset!==null&&e.action==='write'&&e.index>0)later.at(-1).writtenBytes++;
    }
    return {matchedTransactions:4,matchedBusEvents:at,identifierBytesInRam:8,later};
  }
  return {respond,verify};
}

export { experimentalSerial } from '../../boards/braumeister/serial.mjs';

export function deferIdentifierStop(machine,profile) {
  const twi=machine.twi, original=twi.beginAddress.bind(twi),advance=twi.advanceTo.bind(twi);
  const gap=(profile.transactions[2].start-profile.transactions[1].stop)*32_000_000/profile.sampleRate;
  if(!Number.isSafeInteger(gap)||gap<=0)throw new Error('Captured idle gap has no positive whole-clock value at 32 MHz');
  const events=[];
  let deferred=null,advancing=false;
  Object.defineProperty(twi,'needsClock',{get(){return this.timeline.length!==0||(!advancing&&deferred!==null);}});
  function advanceEvents(c){
    const previous=advancing;advancing=true;
    try {return advance(c);} finally {advancing=previous;}
  }
  twi.advanceTo=function(c){
    if(deferred&&c>=deferred.start){
      const op=deferred;deferred=null;
      advanceEvents(op.start);
      if(this.phase!=='idle'||this.busState!==1)throw new Error('Bus was occupied at deferred START');
      original(op.value,op.start,op.fail);
    }
    return advanceEvents(c);
  };
  twi.beginAddress=function(value,cycle,fail){
    const [ack,stop]=this.timeline;
    if(value!==0xde||this.addr!==0xaf||this.timeline.length!==2||ack.action!=='master-ack'||ack.ack||
       stop.action!=='stop'||ack.cycle!==stop.cycle||stop.cycle<=cycle)return original(value,cycle,fail);
    if(deferred)throw new Error('Unexpected second deferred address');
    const start=stop.cycle+gap;
    events.push({store:cycle,oldStop:stop.cycle,start,gap});
    deferred={value,start,fail};
    this.addr=value;this.byteIndex=0;this.flags&=0x10;this.phase='active';
  };
  return events;
}
