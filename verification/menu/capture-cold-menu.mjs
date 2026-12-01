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

const {positionals,values}=parseArgs({allowPositionals:true,options:{eeprom:{type:'string'},'eeprom-ihex':{type:'string'},'rtc-sram':{type:'string'},literal:{type:'boolean'},'legacy-lds':{type:'boolean'}}});
const [firmwarePath,profilePath,outputPath,key,...extra]=positionals;
if(!outputPath||extra.length||(key&&!/^PF[4-7]$/.test(key)))throw new Error('Usage: node capture-cold-menu.mjs FIRMWARE.hex PROFILE.json NEW_OUTPUT_DIRECTORY [PF4|PF5|PF6|PF7] [--eeprom INTERNAL_4096_BYTE_IMAGE | --eeprom-ihex SPARSE_INTERNAL_IMAGE] [--rtc-sram 64_BYTE_IMAGE] [--literal] [--legacy-lds]');
const legacyLds=values['legacy-lds']??false;
const fw=readFileSync(firmwarePath);
const digest=data=>createHash('sha256').update(data).digest('hex');
if(digest(fw)!=='c5cea66ff95f62b9e487559d9b2177b84956033854a54ea670a7927731c71847')throw new Error('Expected the verified BrewControl 1.1.27 firmware');
const profile=JSON.parse(readFileSync(profilePath,'utf8').replace(/^\uFEFF/,''));
const batterySram=values['rtc-sram']?readFileSync(values['rtc-sram']):undefined;
const eepromInput = values.eeprom === undefined && values['eeprom-ihex'] === undefined ? undefined
  : loadEepromInput(values.eeprom,values['eeprom-ihex']);
const peer=capturedMenuPeer(profile,batterySram),out=resolve(outputPath);
if(existsSync(out))throw new Error('Choose a new output directory to preserve previous runs');
mkdirSync(out,{recursive:true});
const wire=Buffer.alloc(6*1024*1024),limit=2_500_000_000;
let m,wireSize=0,displayFrom=null,menuEnd=null,title=null,priorRet=null,keyStart=null,keySamples=0,keyReads=0,keyDispatch=null;
const returns=[],irqs={},events=[],seen=new Set(),keyId=key?Number(key.slice(2))-3:null;
const inputSampleAt=(port)=>{
  if(port!=='F')return;
  const high=keyStart!==null&&keySamples>=8&&keySamples<52;
  let value=0;
  for(let i=0;i<8;i++){
    const drive=m.gpio.drive(port,i).drive;
    if(drive==='unresolved')return;
    value|=(drive??+(high&&i===keyId+3))<<i;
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
  spie:{createExchange:()=>()=>0},spieRegisters:{mapData:true,mapStatus:true},adca:{clockPhase:0,results:Array(4096).fill(0)},
  twi:peer,usartd0:{},
});
const {cpu}=m,serial=experimentalSerial(m),overlap=legacyLds?deferIdentifierStop(m,profile):[];
const idle={strict:false,d0Level:()=>m.usartd0.interrupts.ctrla,f0ReadyAt:serial.f0ReadyAt};
let stop=null,observations=0,progress=Date.now(),waitingPairs=0,calibrationOrbits=0;
const literal=values.literal??false;
while(!stop&&cpu.cycles<limit){
  if(!(observations++&0xffff)&&Date.now()-progress>120000){
    console.log(Math.floor(cpu.cycles/1e6)+' million emulator clocks');progress=Date.now();
  }
  const pc=cpu.pc;
  if(!literal&&(pc===0x13570||pc===0x1358a)){
    const skipped=advanceCalibration(m,serial,limit);
    if(skipped){calibrationOrbits+=skipped.rounds;continue;}
  }
  if(!literal&&(pc===0x13499||pc===0x134b3)){
    const n=advanceQuietWait(m,idle,limit);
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
    if(keyDispatch){keyDispatch.return=ret;stop={kind:'key-dispatch-return'};break;}
    if(returns.length===5&&keyStart===null){
      menuEnd=wireSize;
      if(!key){stop={kind:'menu-dispatch-return'};break;}
      keyStart=cpu.cycles;
    }
  }
  if(keyStart!==null&&pc===0x7fb2&&events.some(e=>e.kind==='consume')&&!keyDispatch){
    keyDispatch={state:cpu.sram[0x1221]|cpu.sram[0x1222]<<8,mode:cpu.sram[0x2577],clock:cpu.cycles};
  }
  try{
    const e=cpu.step();m.advance(cpu.cycles);
    priorRet=e.mnemonic==='RET'?pc:null;
    if(e.eventType==='interrupt-entry')irqs[e.vectorPcWord]=(irqs[e.vectorPcWord]??0)+1;
    if(keyStart!==null&&(pc===0x7a45||pc===0x10a61)&&e.eventType==='instruction'){
      const a=e.accesses.find(x=>x.kind==='write'&&(x.addressByte===0x4634||x.addressByte===0x4577)&&x.value===keyId);
      if(a){const kind=a.addressByte===0x4634?'debounce':'consume';if(!seen.has(kind)){events.push({kind,clock:cpu.cycles,samples:keySamples});seen.add(kind);}}
    }
  }catch(error){
    if(!(error instanceof ExecutionFault))throw error;
    stop={kind:error.classification??'UNSUPPORTED_INSTRUCTION',address:error.addressByte??null};
  }
}
stop??={kind:'clock-limit'};
const success=['menu-dispatch-return','key-dispatch-return'].includes(stop.kind);
const bus=returns.length===5?peer.verify(cpu.sram):null;
const raw=wire.subarray(0,wireSize);
writeFileSync(join(out,'power-on-spic.gz'),gzipSync(raw));
const menuWire=displayFrom===null?null:raw.subarray(displayFrom,menuEnd??wireSize);
if(menuWire)writeFileSync(join(out,'menu-spic.gz'),gzipSync(menuWire));
const report={firmwareSha256:digest(fw),scope:'Continuous reset with a measured MCP79412 profile and a conditional low-input board profile.',
  internalEeprom:m.storage.describe(),
  synthetic:{internalEeprom:eepromInput?'local input':'erased',oscillator:'A3 wake proxy',adcCalibration:'0x035A',adcSample:0,adcPhase:0,pe2:'stable high',
    portF:'low on undriven pins, optional single high pulse after five dispatcher returns',spicRx:0,spieRx:0,usartF0:'empty receive queue, 3061-clock transmit interval',
    usartD0:'early ready at TXEN, conditional 160-clock initial frame and 3060.75-clock established 8N2 frame',
    directLoadTiming:cpu.directLoadTiming,pendingStop:legacyLds?'latched address with captured inter-transaction idle gap':'strict TWIE arbitration',rtcAfterCapture:'repeat final calendar',
    initialBatterySram:batterySram?'local 64-byte input image':'all zero'},
  outcome:stop.kind,pc:cpu.pc,cycles:cpu.cycles,steps:cpu.steps,title,bus,overlap,irqs,returns,key,keyStart,keySamples,keyReads,events,keyDispatch,
  d0:serial.stats,waitingPairs,calibrationOrbits,spiFrames:wireSize/2,firstMenuFrame:displayFrom===null?null:displayFrom/2,
  powerOnWireSha256:digest(raw),menuWireSha256:menuWire?digest(menuWire):null};
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');
console.log(report.outcome,'at word PC 0x'+report.pc.toString(16).toUpperCase()+', '+report.cycles+' clocks, '+returns.length+' menu returns');
if(!success)process.exitCode=2;
