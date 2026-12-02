// Reproduce a conditional low-input BrewControl 1.1.27 boot using just its
// Intel HEX and the owner's locally decoded MCP79412 capture.
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {gzipSync} from 'node:zlib';
import {loadEepromInput} from '../../scripts/eeprom-input.mjs';
import {parseHex} from '../../src/hex.mjs';
import {ExecutionFault} from '../../src/xmega.mjs';
import {productionSignatureInput} from '../../scripts/production-signature-input.mjs';
import {pe2HighInput} from '../../scripts/pe2-input.mjs';
import {resetProfileMachine} from '../gpio/reset-profile-machine.mjs';
import {capturedMenuPeer,deferIdentifierStop,experimentalSerial} from './cold-menu-inputs.mjs';
import {advanceQuietWait} from './quiet-menu-wait.mjs';
import {advanceCalibration} from './quiet-calibration-wait.mjs';
import {menuKeys,MenuKeySequence} from './menu-key-sequence.mjs';

import {verifiedWifiStartup,wifiStartup} from './wifi-startup.mjs';
import {MeasuredWifiSession} from './wifi-session.mjs';
import {receiveLoopbackPost} from './wifi-loopback.mjs';
import {verifiedHttpReaction} from './wifi-http-reply.mjs';

const {positionals,values}=parseArgs({allowPositionals:true,options:{'wifi-startup':{type:'string'},'wifi-mac-response':{type:'string'},'wifi-session':{type:'string'},'wifi-loopback':{type:'boolean'},'wifi-cloud-enabled':{type:'boolean'},'wifi-http-response':{type:'boolean'},eeprom:{type:'string'},'eeprom-ihex':{type:'string'},'rtc-sram':{type:'string'},'adc-code':{type:'string'},'until-heat-request':{type:'boolean'},literal:{type:'boolean'},'legacy-lds':{type:'boolean'}}});
const [firmwarePath,profilePath,outputPath,key,...extra]=positionals;
if(!outputPath||extra.length)throw new Error('Usage: node capture-cold-menu.mjs FIRMWARE.hex PROFILE.json NEW_OUTPUT_DIRECTORY [PF6,PF7,...] [--eeprom INTERNAL_4096_BYTE_IMAGE | --eeprom-ihex SPARSE_INTERNAL_IMAGE] [--rtc-sram 64_BYTE_IMAGE] [--adc-code 0..4095] [--until-heat-request] [--wifi-startup measured|handshake|silent] [--wifi-mac-response LOCAL_PROFILE.json | --wifi-session LOCAL_SESSION.json [--wifi-loopback [--wifi-cloud-enabled] [--wifi-http-response]]] [--literal] [--legacy-lds]');
const wifiMode=values['wifi-startup'];
if(wifiMode!==undefined&&!['measured','handshake','silent'].includes(wifiMode))throw new Error('Expected --wifi-startup measured, handshake, or silent');
if(values['wifi-mac-response']!==undefined&&values['wifi-session']!==undefined)throw new Error('Choose a single Wi-Fi input profile');
const macPath=values['wifi-mac-response']??values['wifi-session'];
if(macPath!==undefined&&!['measured','handshake'].includes(wifiMode))throw new Error('MAC replay requires --wifi-startup measured or handshake');
const macProfile=macPath===undefined?undefined:JSON.parse(readFileSync(macPath,'utf8').replace(/^\uFEFF/,''));
if(values['wifi-loopback']&&!values['wifi-session'])throw new Error('Loopback requires a local Wi-Fi session profile');
if(values['wifi-http-response']&&!values['wifi-loopback'])throw new Error('Returning an HTTP response requires --wifi-loopback');
if(values['wifi-cloud-enabled']&&(!values['wifi-loopback']||!values.eeprom))throw new Error('The saved cloud option requires a virtual WLAN and a raw EEPROM input');
const virtualMac=values['wifi-loopback']?Buffer.from(macProfile.frames.slice(2,8).map(frame=>frame.byte)):undefined;
const session=values['wifi-session']===undefined?null:new MeasuredWifiSession(macProfile.exchanges,{
  virtualMac,onRequest:(name,end)=>console.log('USARTF0',name,'at wire clock',end),
});
const keys=menuKeys(key), sequence=new MenuKeySequence(keys);
const untilHeat=values['until-heat-request']??false;
if(untilHeat&&!keys.length)throw new Error('Supply brew-start keys when waiting for a heat request');
const adcText=values['adc-code']??'0', adcCode=Number(adcText);
if(!/^\d+$/.test(adcText)||!Number.isInteger(adcCode)||adcCode>4095)throw new Error('Expected a 12-bit decimal ADC result code (0..4095)');
const legacyLds=values['legacy-lds']??false;
const fw=readFileSync(firmwarePath);
const digest=data=>createHash('sha256').update(data).digest('hex');
if(digest(fw)!=='c5cea66ff95f62b9e487559d9b2177b84956033854a54ea670a7927731c71847')throw new Error('Expected the verified BrewControl 1.1.27 firmware');
const profile=JSON.parse(readFileSync(profilePath,'utf8').replace(/^\uFEFF/,''));
const batterySram=values['rtc-sram']?readFileSync(values['rtc-sram']):undefined;
const eepromInput = values.eeprom === undefined && values['eeprom-ihex'] === undefined ? undefined
  : loadEepromInput(values.eeprom,values['eeprom-ihex']);
if(values.eeprom && macProfile?.settingsEepromSha256===eepromInput.provenance.sha256){
  eepromInput.provenance={kind:'synthetic',label:'Reconstructed private Wi-Fi settings in the legacy EEPROM layout'};
}
if(values['wifi-cloud-enabled']){
  // The settings menu persists 0xAA at EEPROM offset 0x11 to select mode 8.
  eepromInput.bytes=Buffer.from(eepromInput.bytes);
  eepromInput.bytes[0x11]=0xaa;
  eepromInput.provenance={kind:'synthetic',label:'Local Wi-Fi EEPROM with the firmware cloud setting enabled'};
  session.report.cloudSetting={source:'virtual-wlan',eepromOffset:0x11,value:0xaa};
}
const peer=capturedMenuPeer(profile,batterySram),out=resolve(outputPath);
if(existsSync(out))throw new Error('Choose a new output directory to preserve previous runs');
mkdirSync(out,{recursive:true});
const wire=Buffer.alloc((keys.length>1||untilHeat?24:6)*1024*1024),limit=2_500_000_000;
let m,wireSize=0,displayFrom=null,menuEnd=null,title=null,priorRet=null,keyStart=null,keySamples=0,keyReads=0;
const returns=[],irqs={};
const brewReturns=[];
let heatRequest=null;
const inputSampleAt=(port)=>{
  if(port!=='F')return;
  const highPin=sequence.highPin(keySamples);
  let value=0;
  for(let i=0;i<8;i++){
    const drive=m.gpio.drive(port,i).drive;
    if(drive==='unresolved')return;
    value|=(drive??+(i===highPin))<<i;
  }
  if(keyStart!==null)keySamples++;
  keyReads++;
  return value;
};
m=resetProfileMachine(parseHex(fw.toString('utf8')),{
  eepromInput,
  directLoadTiming:legacyLds?'legacy':'avrxm',
  signature:productionSignatureInput(true,'0x5A','0x03'),pe2:pe2HighInput('4707005:8000000000'),portf:{inputSampleAt},
  spic:{createExchange:()=>frame=>{
    if(wireSize+2>wire.length)throw new Error('BrewControl SPI capture exceeded its bounded buffer');
    wire[wireSize++]=m.gpio.port('C').out&0x18;wire[wireSize++]=frame.wireTx;return 0;
  }},
  spie:{createExchange:()=>()=>0},spieRegisters:{mapData:true,mapStatus:true},adca:{clockPhase:0,results:Array(4096).fill(adcCode)},
  twi:peer,usartd0:{},
});
// This runner saves the SPIC display stream and never consumes SPIE diagnostic objects.
m.spie.onAccess=null;m.spie.onTransfer=null;
const wifi=wifiMode?wifiStartup(m,wifiMode,macProfile,session):null;
const {cpu}=m,serial=experimentalSerial(m,3061,wifi?.transmit),overlap=legacyLds?deferIdentifierStop(m,profile):[];
const idle={strict:false,d0Level:()=>m.usartd0.interrupts.ctrla,f0ReadyAt:serial.f0ReadyAt};
let stop=null,observations=0,progress=Date.now(),waitingPairs=0,calibrationOrbits=0;
const literal=values.literal??false;
while(!stop&&cpu.cycles<limit){
  if(!(observations++&0xffff)&&Date.now()-progress>120000){
    console.log(Math.floor(cpu.cycles/1e6)+' million emulator clocks');progress=Date.now();
  }
  if(wifi?.complete){
    if(wifi.stopReason==='wifi-connect-post'&&values['wifi-http-response']){
      const http=await receiveLoopbackPost(session.post,{includeResponse:true});
      session.deliverHttpResponse(http);
    }else{stop={kind:wifi.stopReason};break;}
  }
  const pc=cpu.pc;
  wifi?.observe(pc);
  if(!literal&&(pc===0x13570||pc===0x1358a)){
    const skipped=advanceCalibration(m,serial,Math.min(limit,wifi?.next()??Infinity));
    if(skipped){calibrationOrbits+=skipped.rounds;continue;}
  }
  if(!literal&&(pc===0x13499||pc===0x134b3)){
    const n=advanceQuietWait(m,idle,Math.min(limit,wifi?.next()??Infinity));
    if(n){waitingPairs+=n;continue;}
  }
  if(pc===0xd87c&&displayFrom===null)displayFrom=wireSize;
  if(pc===0x10eb4&&displayFrom!==null&&title===null){
    const bytes=cpu.sram.subarray(0x460f-0x2000,0x460f-0x2000+10);
    if(!Buffer.from(bytes).equals(Buffer.from('Hauptmenü\0','latin1')))throw new Error('Unexpected title in the German menu profile');
    title='Hauptmenü';
  }
  if(pc===0x7fb4&&title&&priorRet!==null){
    const state=cpu.sram[0x1221]|cpu.sram[0x1222]<<8;
    const mode=cpu.sram[0x2577]|cpu.sram[0x2578]<<8;
    const ret={from:priorRet,state,mode,clock:cpu.cycles,steps:cpu.steps,sp:cpu.sp,frame:wireSize/2};
    if(returns.length<5)returns.push(ret);
    if(untilHeat&&returns.length===5&&brewReturns.at(-1)?.state!==state)brewReturns.push(ret);
    if(sequence.finish(ret,keySamples)&&!untilHeat){stop={kind:'key-dispatch-return'};break;}
    if(returns.length===5&&keyStart===null){
      menuEnd=wireSize;
      if(!key&&!session){stop={kind:'menu-dispatch-return'};break;}
      keyStart=cpu.cycles;
    }
    if(keyStart!==null)sequence.arm(cpu.cycles,keySamples);
  }
  if(keyStart!==null&&pc===0x7fb2)sequence.beginDispatch(cpu.sram[0x1221]|cpu.sram[0x1222]<<8,cpu.sram[0x2577],cpu.cycles);
  try{
    const portBefore=untilHeat&&pc===0x111c6?m.gpio.port('D').out:null;
    const e=cpu.step();m.advance(cpu.cycles);
    priorRet=e.mnemonic==='RET'?pc:null;
    if(e.eventType==='interrupt-entry')irqs[e.vectorPcWord]=(irqs[e.vectorPcWord]??0)+1;
    if(keyStart!==null&&(pc===0x7a45||pc===0x10a61)&&e.eventType==='instruction'){
      const a=e.accesses.find(x=>x.kind==='write'&&(x.addressByte===0x4634||x.addressByte===0x4577));
      if(a)sequence.observe(a.addressByte===0x4634?'debounce':'consume',a.value,cpu.cycles,keySamples);
    }
    if(portBefore!==null&&!(portBefore&1)&&sequence.actions.length===keys.length&&e.eventType==='instruction'&&
       e.accesses.some(a=>a.kind==='write'&&a.addressByte===0x665&&a.value===1)){
      const readWord=address=>cpu.sram[address-0x2000]|cpu.sram[address+1-0x2000]<<8;
      heatRequest={wordPc:pc,clock:cpu.cycles,state:readWord(0x3221),targetTenths:readWord(0x321b),measuredTenths:readWord(0x321f),
        portBefore,portAfter:m.gpio.port('D').out,outputDirection:m.gpio.port('D').dir};
      stop={kind:'heat-request'};
    }
  }catch(error){
    if(!(error instanceof ExecutionFault))throw error;
    stop={kind:error.classification??'UNSUPPORTED_INSTRUCTION',address:error.addressByte??null};
  }
}
stop??={kind:'clock-limit'};
if(stop.kind==='wifi-connect-post'&&session?.post){
  session.report.http=await receiveLoopbackPost(session.post);
  session.report.bridgePosts=session.report.http.received;
}
let sessionReached=true;
if(values['wifi-http-response'])sessionReached=stop.kind==='wifi-post-after-http'&&session.report.bridgePosts===1&&verifiedHttpReaction(session.report.httpReply);
else if(virtualMac)sessionReached=stop.kind==='wifi-connect-post'&&session.report.bridgePosts===1;
else if(session)sessionReached=stop.kind==='wifi-reply-outside-capture'&&session.report.commands.at(-1)?.name==='join';
const success=wifi?wifi.complete&&sessionReached&&verifiedWifiStartup(wifi.report):
  ['menu-dispatch-return','key-dispatch-return','heat-request'].includes(stop.kind);
const bus=returns.length===5?peer.verify(cpu.sram):null;
const raw=wire.subarray(0,wireSize);
writeFileSync(join(out,'power-on-spic.gz'),gzipSync(raw));
const menuWire=displayFrom===null?null:raw.subarray(displayFrom,menuEnd??wireSize);
if(menuWire)writeFileSync(join(out,'menu-spic.gz'),gzipSync(menuWire));
const report={firmwareSha256:digest(fw),scope:'Continuous reset with a measured MCP79412 profile and a conditional low-input board profile.',
  internalEeprom:m.storage.describe(),
  synthetic:{internalEeprom:eepromInput?'local input':'erased',oscillator:'A3 wake proxy',adcCalibration:'0x035A',adcSample:adcCode,adcPhase:0,pe2:'stable high',
    portF:keys.length>1?'low on undriven pins, explicit key sequence after five dispatcher returns':'low on undriven pins, optional single high pulse after five dispatcher returns',spicRx:0,spieRx:0,usartF0:wifiMode??'empty receive queue, 3061-clock transmit interval',
    usartD0:'early ready at TXEN, conditional 160-clock initial frame and 3060.75-clock established 8N2 frame',
    directLoadTiming:cpu.directLoadTiming,pendingStop:legacyLds?'latched address with captured inter-transaction idle gap':'strict TWIE arbitration',rtcAfterCapture:'repeat final calendar',
    initialBatterySram:batterySram?'local 64-byte input image':'all zero'},
  ...(wifi?{wifi:wifi.report,stop}:{}),outcome:stop.kind,pc:cpu.pc,cycles:cpu.cycles,steps:cpu.steps,title,bus,overlap,irqs,returns,key,keyStart,keySamples,keyReads,
  events:(sequence.current??sequence.actions.at(-1))?.events??[],keyDispatch:(sequence.current??sequence.actions.at(-1))?.dispatch??null,
  ...(keys.length>1?{actions:sequence.actions,pendingKey:sequence.current}:{}),
  ...(untilHeat?{brewReturns,heatRequest}:{}),
  d0:serial.stats,waitingPairs,calibrationOrbits,spiFrames:wireSize/2,firstMenuFrame:displayFrom===null?null:displayFrom/2,
  powerOnWireSha256:digest(raw),menuWireSha256:menuWire?digest(menuWire):null};
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');
console.log(report.outcome,'at word PC 0x'+report.pc.toString(16).toUpperCase()+', '+report.cycles+' clocks, '+returns.length+' menu returns');
if(!success)process.exitCode=2;
