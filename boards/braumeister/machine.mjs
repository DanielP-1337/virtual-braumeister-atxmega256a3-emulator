import { EEPROM_SIZE, EEPROMStorage } from '../../src/eeprom-storage.mjs';
import { XmegaCPU } from '../../src/xmega.mjs';
import { ADCA } from '../../src/peripherals/adca.mjs';
import { ADCASingleConversion } from '../../src/peripherals/adca-conversion.mjs';
import { DACBControl } from '../../src/peripherals/dacb.mjs';
import { EEPROMPageBuffer } from '../../src/peripherals/eeprom-page-buffer.mjs';
import { registerGeneralPurposeIO } from '../../src/peripherals/general-purpose-io.mjs';
import { GPIOController } from '../../src/peripherals/gpio.mjs';
import { NVMController } from '../../src/peripherals/nvm.mjs';
import { OscillatorController } from '../../src/peripherals/oscillator.mjs';
import { PMIC } from '../../src/peripherals/pmic.mjs';
import { PortEInterrupts } from '../../src/peripherals/porte-interrupts.mjs';
import { SPIController } from '../../src/peripherals/spic.mjs';
import { SystemClock } from '../../src/peripherals/system-clock.mjs';
import { TC0Clock } from '../../src/peripherals/tc0-clock.mjs';
import { TC0Counter } from '../../src/peripherals/tc0-counter.mjs';
import { TC0WaveformControl } from '../../src/peripherals/tc0-ctrlb.mjs';
import { TCC0Clock } from '../../src/peripherals/tcc0-clock.mjs';
import { TCC0Counter } from '../../src/peripherals/tcc0-counter.mjs';
import { TCC0InterruptControl } from '../../src/peripherals/tcc0-intctrla.mjs';
import { TCC0WaveformControl } from '../../src/peripherals/tcc0-ctrlb.mjs';
import { TCD1Period } from '../../src/peripherals/tcd1-period.mjs';
import { TWIMaster } from '../../src/peripherals/twie.mjs';
import { UsartD0 } from '../../src/peripherals/usartd0.mjs';
import { USARTF0Control } from '../../src/peripherals/usart.mjs';
import { USARTF0BaudControl } from '../../src/peripherals/usart-baud.mjs';
import { USARTF0BaudHighControl } from '../../src/peripherals/usart-baud-high.mjs';
import { USARTF0FrameControl } from '../../src/peripherals/usart-frame.mjs';
import { USARTF0InterruptControl } from '../../src/peripherals/usart-interrupts.mjs';

// Board wiring shared by the headless discovery runner and the browser.
export function resetProfileMachine(image, inputs) {
  if (inputs.unknownEeprom && inputs.eepromInput) throw new Error('Choose a single internal EEPROM input');
  const initialEeprom = inputs.eepromInput ?? (inputs.unknownEeprom ? {} : {
    bytes: new Uint8Array(EEPROM_SIZE).fill(0xff),
    provenance: {kind: 'synthetic', label: 'Simulated erased EEPROM (all bytes 0xFF)'},
  });
  const storage = new EEPROMStorage(initialEeprom);
  const cpu=new XmegaCPU(image,{eeprom:storage,directLoadTiming:inputs.directLoadTiming}),bus=cpu.bus,mmio=bus.mmio;
  registerGeneralPurposeIO(mmio);
  const fault=(message,details)=>cpu.fault(message,details);
  const context=()=>({pcWord:cpu.pc,instructionAttempt:cpu.steps+1});
  const timedContext=()=>({...context(),cyclesBefore:cpu.cycles});
  const d0=new TC0Counter('TCD0'),d1=new TCD1Period(),d0Clock=new TC0Clock('TCD0',{counter:d0});
  const d0Waveform=new TC0WaveformControl('TCD0',{clock:d0Clock});
  const gpio=new GPIOController({stableHighMask:inputs.pe2?.stableHighMask,inputSampleAt:inputs.portf?.inputSampleAt,
    unresolvedOutputSource:(port,pin)=>d0Waveform.outputSource(port,pin)??d1.waveform?.outputSource(port,pin)});
  gpio.register(mmio,{fault,context:timedContext});
  const adca=new ADCA({conversion:inputs.adca ? new ADCASingleConversion(inputs.adca) : null}),dacb=new DACBControl();
  adca.register(mmio,{mapCalibration:true,mapCtrla:true,mapCtrlb:true,mapRefctrl:true,mapEvctrl:true,mapPrescaler:true,
    mapCh0Ctrl:true,mapCh0Muxctrl:true,mapCh0Intctrl:true,mapCh0Intflags:true,mapInterruptFlags:Boolean(inputs.adca),mapChannel0Result:Boolean(inputs.adca),...inputs.adcaRegisters,context,fault});
  dacb.register(mmio,{mapCtrlb:true,mapCtrlc:true,mapCtrla:true,context,fault});
  const usartd0=inputs.usartd0===false?null:new UsartD0(inputs.usartd0);
  usartd0?.register(mmio,{context,fault});
  const frame=new USARTF0FrameControl(),usart=new USARTF0Control({frameFormat:()=>frame.snapshot(),dreObservation:inputs.usartDreObservation}),baud=new USARTF0BaudControl();
  usart.register(mmio,{context,fault,mapTransmitData:true,mapTransmitQueue:true});baud.register(mmio,{context});
  new USARTF0BaudHighControl({low:baud}).register(mmio,{context,fault});
  const usartInterrupts=new USARTF0InterruptControl({dataRegisterEmpty:cycle=>usart.dataRegisterEmptyAt(cycle)});
  usartInterrupts.register(mmio,{context});
  frame.register(mmio,{context,fault});
  const counter=new TCC0Counter(),timer=new TCC0Clock({counter}),tcc0=new TCC0InterruptControl({clock:timer});
  counter.register(mmio,{mapPeriod:true,context});
  d0.register(mmio,{mapPeriod:true,mapCounter:false,mapCompareC:true,mapCompareD:true,context,fault});
  d0Clock.register(mmio,{context,fault});
  d1.register(mmio,{mapCompareA:true,mapCompareB:true,mapCtrla:true,mapCtrlb:true,context,fault});
  d0Waveform.register(mmio,{context,fault,mapCompareOutput:true});
  timer.register(mmio,{context,fault});tcc0.register(mmio,{context});
  new TCC0WaveformControl({clock:timer}).register(mmio,{context,fault});
  const clock=new SystemClock(),osc=new OscillatorController({systemClock:clock,startupCycles:inputs.uncharacterizedOscillator?{}:{rc32m:12,rc32k:640}});
  osc.register(mmio,{dfllReference:true,dfll32m:true,context,fault});osc.releaseReset();clock.register(bus,osc);
  const port=new PortEInterrupts({gpio});
  port.register(mmio,{mapInt0Mask:true,mapIntctrl:true,context});
  const spic=new SPIController({gpio,exchange:inputs.spic?.createExchange()});
  spic.register(mmio,{context,fault});
  const eAccesses=[],eTransfers=[];
  const spie=new SPIController({instance:'SPIE',gpio,exchange:inputs.spie?.createExchange(),
    onAccess:inputs.traceSpie === false ? null : e=>eAccesses.push(e),
    onTransfer:inputs.traceSpie === false ? null : e=>eTransfers.push(e)});
  spie.register(mmio,{mapIntctrl:true,...inputs.spieRegisters,context,fault});
  inputs.mapSpie?.(mmio,spie);
  const twiHistory=[],twi=new TWIMaster({respond:inputs.twi?r=>inputs.twi.respond(r,twiHistory):null,
    onTransfer:inputs.twi?.onTransfer ?? (e=>twiHistory.push(e))});
  twi.register(mmio,{fault,context});
  // With known external levels, skip polls only when no source can assert at
  // this CPU boundary. MMIO mutations and pending transfers are checked live.
  function sourcesIdle(cycle) {
    // The F0 source below is DRE. Its optional RX FIFO supplies its own
    // idle predicate, including the arrival cycle of the next radio byte.
    if (twi.needsClock || twi.lastRequest || spie.intctrl || (usartInterrupts.ctrla & 3) || usartd0?.interrupts.ctrla ||
        (port.int0Mask & ~port.drivenMask) || port.unobservedPins || port.edgeFlag || port.levelActive) return false;
    if (!(tcc0.intctrla & 3)) return true;
    if (tcc0.overflowFlag || (timer.waveform.ctrlb & 7) || timer.ctrla !== 6) return false;
    const remaining = counter.cnt < counter.per ? counter.per - counter.cnt : 65536 - counter.cnt + counter.per;
    // At TOP in normal mode the next TOP follows one entire period.
    const edges = counter.cnt === counter.per ? counter.per + 1 : remaining;
    return cycle < (Math.floor(timer.lastCycle / 256) + edges) * 256;
  }
  const pmic=new PMIC({sourcesIdle:inputs.eventDriven ? sourcesIdle : null,sources:[cycle=>{if(twi.needsClock)twi.advanceTo(cycle);return twi.interruptRequest;},
    cycle=>tcc0.request(cycle),cycle=>spie.interruptRequest(cycle),cycle=>port.request(cycle),cycle=>usartInterrupts.dataRegisterEmptyRequest(cycle),...(usartd0?.interruptSources()??[])],
    onAcknowledge:(request,cycle)=>{
      if(request.peripheral==='PORTE')port.edgeFlag=false;
      tcc0.acknowledge(request,cycle);spie.acknowledgeInterrupt(request);
    }});
  bus.attachPMIC(pmic);
  const nvm=new NVMController({productionSignature:inputs.signature.bytes,timeBase:clock,pageBuffer:new EEPROMPageBuffer(storage)});
  nvm.register(mmio,{fault,clock:()=>cpu.cycles,context:timedContext});
  const eeprom=bus.attachEEPROM(nvm,{mappedWrites:true,programming:{eraseWriteCycles:24000}});
  function advanceEvents(cycle) {
    if(nvm.activity.pending)nvm.advanceTo(cycle);
    if(spic.needsClock && (!(gpio.ports.C.dir & 16) || (spic.busy && spic.pending.frame.completeCycle <= cycle)))spic.advanceTo(cycle);
    if(port.int0Mask & ~port.drivenMask)port.observe(cycle);
    if(adca.needsClock)adca.advanceTo(cycle);
    if(spie.needsClock && (!(gpio.ports.E.dir & 16) || (spie.busy && spie.pending.frame.completeCycle <= cycle)))spie.advanceTo(cycle);
    if(twi.needsClock && twi.timeline[0].cycle <= cycle)twi.advanceTo(cycle);
  }
  function advance(cycle){
    nvm.advanceTo(cycle);
    if(spic.needsClock)spic.advanceTo(cycle);
    if(port.int0Mask)port.observe(cycle);
    if(adca.needsClock)adca.advanceTo(cycle);
    if(spie.needsClock)spie.advanceTo(cycle);
    if(twi.needsClock)twi.advanceTo(cycle);
  }
  return {cpu,advance:inputs.eventDriven ? advanceEvents : advance,systemClock:clock,usart,usartd0,adca,spic,spie,eAccesses,eTransfers,gpio,port,pmic,twi,tcc0,timer,counter,nvm,eeprom,storage,
    spicCompleted:()=>spic.completedTransfers};
}
