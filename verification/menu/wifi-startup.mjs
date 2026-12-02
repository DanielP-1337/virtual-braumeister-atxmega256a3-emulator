// D0 frame start samples in the 4 MHz startup capture. Only the public
// boot exchange through "Loading Done" is part of this peer.
import { observeHttpParser } from './wifi-http-reply.mjs';
const blocks = [
  [25993508, 'U', [0]],
  [25997917, '\r\n WELCOME TO REDPINE SIGNALS\r\n \r\n Firmware upgrade (y/n)n\r\n Loading... \r\n',
    [0,382,764,1146,1528,1909,2291,2673,3055,3437,3819,4201,4582,4964,5346,5728,6110,6492,6873,7255,7637,8019,8401,8783,9165,9546,9928,10310,10692,11074,11456,11838,12219,12601,12983,13365,13747,14129,14511,14892,15274,15656,16038,16420,16802,17183,17565,17947,18329,18711,19093,19475,19856,20238,20620,21002,21384,22148,22564,22946,23328,23710,24092,24473,24855,25237,25619,26001,26383,26765,27146,27528,27910,28292]],
  [26206059, '\xff', [0]],
  [26315483, ' Loading Done\r\n', [0,382,765,1148,1531,1914,2297,2679,3062,3445,3828,4211,4593,4976,5359]],
];
const frames = blocks.flatMap(([start,text,offsets]) => {
  if (text.length !== offsets.length) throw new Error('Invalid startup frame offsets');
  return offsets.map((offset,i) => ({sample:start+offset, byte:text.charCodeAt(i)}));
});
const macCommand='at+rsi_mac?\r\n', versionCommand='at+rsi_fwversion?\r\n';

function capturedMacFrames({sampleRate,requestLastStart,frames:reply}){
  if(sampleRate!==4_000_000||!Number.isSafeInteger(requestLastStart)||requestLastStart<0||
     !Array.isArray(reply)||reply.length!==10)throw new Error('Expected a ten-byte MAC reply at 4 MHz');
  let previous=requestLastStart;
  for(const frame of reply){
    if(!frame||!Number.isSafeInteger(frame.sample*8)||!Number.isInteger(frame.sample)||frame.sample<=previous||
       !Number.isInteger(frame.byte)||frame.byte<0||frame.byte>255)throw new Error('Invalid MAC response frame');
    previous=frame.sample;
  }
  if(reply[0].byte!==0x4f||reply[1].byte!==0x4b||reply[8].byte!==13||reply[9].byte!==10){
    throw new Error('Expected OK, six binary address bytes, and CR LF');
  }
  return reply.map(({sample,byte})=>({delay:(sample-requestLastStart)*8,byte}));
}

// The firmware also issues a MAC query on the timeout path. Require its
// sync echo and upgrade reply before treating a measured run as successful.
export function verifiedWifiStartup({mode,probes,events,received,scheduled,macReply,session}){
  if(probes.length!==10||events.at(-1)?.name!==(macReply?'query-fwversion':'query-mac'))return false;
  const expected=frames.length+(macReply?10:0);
  if(macReply&&(!macReply.addressMatched||macReply.detected!==true||macReply.retryCount!==0||macReply.readsBeforeNextTx!==expected))return false;
  const replies=events.filter(e=>e.name==='sync'||e.name==='decline-upgrade');
  if(mode==='silent')return replies.length===0&&received===0&&scheduled===0;
  if(session && (events.at(-1).reads!==expected || session.commands[0]?.name!=='fwversion?' || !session.commands[0].requestMatched))return false;
  const total=expected+(session?.commands.reduce((count,row)=>count+(row.responseBytes??0),0)??0);
  return received===total&&scheduled===total&&
    replies.length===2&&replies[0].name==='sync'&&replies[1].name==='decline-upgrade';
}

export function wifiStartup(machine, mode, macProfile, session = null) {
  const {cpu,usart,pmic}=machine, io=cpu.bus.mmio.handlers;
  const queue=[], probes=[],events=[];
  const macFrames=macProfile===undefined?[]:capturedMacFrames(macProfile);
  if(macFrames.length&&mode==='silent')throw new Error('A MAC reply requires a responding startup profile');
  const macReply=macFrames.length?{}:null;
  let tail='', cursor=0, reads=0, macEnd=null, followingBytes=0, stopReason=null;
  const anchors=new Map();
  const checks=[];
  let sessionStarted=false;
  const report={mode,probes,events,checks,...(macReply?{macReply}:{}),...(session?{session:session.report}:{}),
    get received(){return reads;},get scheduled(){return cursor;}};
  // Align the end of the last probe's LF on the simulated wire to the
  // measured LF (sample 25421602). Equal 8N2 frame lengths cancel.
  function next(){
    if(mode==='silent')return Infinity;
    if(cursor>=frames.length){
      const frame=macFrames[cursor-frames.length];
      return macEnd!==null&&frame?macEnd+frame.delay:session?.next()??Infinity;
    }
    const sample=frames[cursor].sample;
    let reference=25421602; // trailing LF of probe ten
    if(mode==='handshake'){
      // Preserve the measured turnaround for each controller action, even
      // when the emulated board takes longer to initialize internal EEPROM.
      if(sample<25997917)reference=25888180; // controller 0x1C
      else if(sample<26020065)reference=25997559; // controller 0x55
      else reference=26019705; // first byte of controller n CR LF
    }
    const end=anchors.get(reference);
    return end===undefined?Infinity:end+(sample-reference)*8;
  }
  function advance(cycle){
    while(next()<=cycle){
      const frame=cursor<frames.length?frames[cursor]:macFrames[cursor-frames.length];
      const byte=frame?frame.byte:session.take();
      cursor++;
      if(usart.ctrlb&0x10){
        if(queue.length===2)throw new Error('WLAN startup receive overrun');
        queue.push(byte);
      }
    }
  }
  pmic.sources.push(cycle=>{
    advance(cycle);
    if(!queue.length)return null;
    const level=(io.get(0xba3).read(cycle)>>4)&3;
    return level?{peripheral:'USARTF0',source:'rxc',vectorWord:0xee,level}:null;
  });
  io.get(0xba0).read=cycle=>{
    advance(cycle);
    if(!queue.length)throw new Error('Unexpected read from empty WLAN receiver');
    reads++;
    const byte=queue.shift();
    if(session?.report.httpReply)session.observeResponseRead(reads,cycle);
    if(sessionStarted&&!queue.length&&session.next()===Infinity&&session.report.commands.at(-1)?.name==='rssi?'){
      session.observeIdleMode(cpu);
    }
    return byte;
  };
  function transmit(byte,end){
    if(sessionStarted){
      session.transmit(byte,end,reads);
      return;
    }
    tail=(tail+String.fromCharCode(byte)).slice(-32);
    if(macEnd!==null){
      if(followingBytes===0)macReply.readsBeforeNextTx=reads;
      followingBytes++;
      if(tail.endsWith('\r\n')||followingBytes===64){
        const version=followingBytes===versionCommand.length&&tail.endsWith(versionCommand);
        events.push({name:version?'query-fwversion':'other-command',end,reads});
        if(version&&session){
          sessionStarted=true;
          session.accept(Buffer.from(versionCommand),end,reads);
        }else stopReason=version?'wifi-fwversion-query':'unexpected-command-after-mac';
      }
      return;
    }
    if(tail.endsWith('hg?\r\n')){
      probes.push(end);
      if(probes.length===10)anchors.set(25421602,end);
    }
    if(probes.length<10)return;
    if(byte===0x1c&&!anchors.has(25888180))anchors.set(25888180,end);
    if(byte===0x55&&reads>=1&&!anchors.has(25997559))anchors.set(25997559,end);
    if(byte===0x6e&&reads>=58&&!anchors.has(26019705))anchors.set(26019705,end);
    for(const [name,match] of [['handshake', '\x1c'],['sync', '\x55'],['decline-upgrade','n\r\n'],['query-mac',macCommand]]){
      if(!tail.endsWith(match))continue;
      events.push({name,end,reads});
      if(name==='query-mac'){
        if(macReply)macEnd=end;
        else stopReason='wifi-mac-query';
      }
    }
  }
  function observe(pc){
    if(session?.report.httpReply)observeHttpParser(cpu,session.report.httpReply,reads);
    if(sessionStarted&&pc===0x13c9d)session.observeSettingsReturn(cpu);
    if(macEnd!==null&&!sessionStarted&&pc===0x13670){
      // The response parser has just returned. Compare its destination in
      // application SRAM; the public evidence carries only the comparison.
      macReply.addressMatched=macFrames.slice(2,8).every(({byte},i)=>cpu.sram[0x4332-0x2000+i]===byte);
    }
    if(macEnd!==null&&!sessionStarted&&pc===0x7eb5){
      // The foreground reads this flag after parsing the reply, before it decides to retry.
      macReply.detected=cpu.sram[0x2bc1-0x2000]!==0;
      macReply.retryCount=cpu.sram[0x418d-0x2000]|cpu.sram[0x418e-0x2000]<<8;
      macReply.checkedAt=cpu.cycles;
    }
    if(pc===0xe1e3||pc===0xe22a||pc===0x7e92||pc===0xe26c){
      checks.push({pc,cycle:cpu.cycles,reads,result:cpu.pair(24)});
    }
  }
  return {next,transmit,observe,report,get complete(){return !!(stopReason||session?.stopReason);},get stopReason(){return stopReason??session?.stopReason;}};
}
