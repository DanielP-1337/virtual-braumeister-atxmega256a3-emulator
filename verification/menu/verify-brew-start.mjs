// Execute isolated BrewControl 1.1.27 decisions using synthetic data.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {parseHex} from '../../src/hex.mjs';
import {ExecutionFault, XmegaCPU} from '../../src/xmega.mjs';
import {GPIOController} from '../../src/peripherals/gpio.mjs';
import {EEPROMPageBuffer} from '../../src/peripherals/eeprom-page-buffer.mjs';
import {NVMController} from '../../src/peripherals/nvm.mjs';
import {PMIC} from '../../src/peripherals/pmic.mjs';
import {createBrewTestEeprom} from './brew-test-eeprom.mjs';

const [file, experiment] = process.argv.slice(2);
const experiments = new Map([
  ['recipe-record', verifyRecipeRecord],
  ['recipe-migration', verifyRecipeMigration],
  ['recipe-target', verifyRecipeTarget],
  ['recipe-timing', verifyRecipeTiming],
  ['temperature-table', verifyTemperatureTable],
  ['temperature-filter', verifyTemperatureFilter],
  ['heat-request', verifyHeatRequest],
  ['temperature-text', verifyTemperatureText],
  ['pump-priming', verifyPumpPriming],
  ['pump-output', verifyPumpOutput],
  ['pump-confirm', verifyPumpConfirmation],
  ['brew-clock', verifyBrewClock],
  ['brew-selection', verifyBrewSelection],
  ['mash-threshold', verifyMashThreshold],
  ['mash-rest', verifyMashRest],
  ['mash-advance', verifyMashAdvance],
  ['boil-setup', verifyBoilSetup],
  ['boil-heating-decision', verifyBoilHeatingDecision],
]);
if (!file || !experiments.has(experiment)) throw new Error('Usage: node verify-brew-start.mjs FIRMWARE.hex ' + [...experiments.keys()].join('|'));
const bytes = readFileSync(file);
const firmwareSha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(firmwareSha256, 'c5cea66ff95f62b9e487559d9b2177b84956033854a54ea670a7927731c71847');
const image = parseHex(bytes.toString('utf8'));
const ramBase = 0x2000;

function machine(eeprom) {
  const cpu = new XmegaCPU(image, {eeprom, directLoadTiming: 'avrxm'});
  const nvm = new NVMController();
  nvm.register(cpu.bus.mmio, {clock: () => cpu.cycles, fault: (reason, data) => cpu.fault(reason, data)});
  cpu.bus.attachEEPROM(nvm);
  return cpu;
}

function putWord(cpu, address, value) {
  cpu.sram[address - ramBase] = value;
  cpu.sram[address - ramBase + 1] = value >>> 8;
}

function getWord(cpu, address) {
  return cpu.sram[address - ramBase] | cpu.sram[address - ramBase + 1] << 8;
}

function verifyRecipeRecord() {
  const length = 38, destination = 0x34bf;
  const eeprom = Uint8Array.from({length: 4096}, (_, i) => (41 * i + (i >>> 8) + 7) & 255);
  const sram = Uint8Array.from({length: 16384}, (_, i) => (17 * i + (i >>> 8) + 0x5d) & 255);
  const profiles = [];
  for (const known of [true, false]) {
    const cpu = machine(known ? eeprom : null);
    const totals = {knownEeprom: known, eepromOnly: 0, crossingIntoSram: 0, sramOnly: 0, unknownStops: 0};
    const digest = createHash('sha256');
    for (let selector = 0; selector < 256; selector++) {
      cpu.sram.set(sram);
      putWord(cpu, 0x3234, 0xa900 | selector);
      cpu.r.fill(0); cpu.pc = 0xbe40; cpu.sp = 0x5fff;
      const startSteps = cpu.steps;
      const offset = 0x200 + selector * length, source = 0x1000 + offset;
      let shadow, reads = 0, writes = 0, fault;
      try {
        while (cpu.pc !== 0xbe5c) {
          assert.ok(cpu.steps - startSteps < 300);
          if (cpu.pc === 0x14e70) {
            assert.deepEqual([cpu.pair(22), cpu.pair(24), cpu.pair(20)], [offset, destination, length]);
            assert.equal(cpu.sram[0x3216 - ramBase], selector);
            assert.equal(getWord(cpu, 0x418d), length);
            // The firmware copies forward. One diagnostic index overlaps the destination from below.
            shadow = cpu.sram.slice();
          }
          const pc = cpu.pc, trace = cpu.step();
          if (pc === 0x14d5a) {
            const a = trace.accesses.find(x => x.kind === 'read');
            const address = source + reads++;
            const space = address < ramBase ? 'eeprom' : 'sram';
            const value = space === 'eeprom' ? eeprom[address - 0x1000] : shadow[address - ramBase];
            assert.deepEqual([a.addressByte, a.space, a.value], [address, space, value]);
            shadow[destination - ramBase + reads - 1] = value;
            digest.update(Uint8Array.of(selector, reads - 1, value));
          } else if (pc === 0x14d5b) {
            const a = trace.accesses.find(x => x.kind === 'write');
            assert.deepEqual([a.addressByte, a.space, a.value], [destination + writes, 'sram', shadow[destination - ramBase + writes]]);
            writes++;
          }
        }
      } catch (error) {
        if (!(error instanceof ExecutionFault)) throw error;
        fault = error;
      }
      assert.ok(shadow);
      if (!known && source < ramBase) {
        assert.deepEqual([fault?.classification, fault?.addressByte, cpu.pc, reads, writes], ['UNKNOWN_EEPROM_DATA', source, 0x14d5a, 0, 0]);
        totals.unknownStops++;
      } else {
        assert.deepEqual([fault, reads, writes, cpu.sp], [undefined, length, length, 0x5fff]);
        assert.deepEqual(cpu.sram.slice(destination - ramBase, destination - ramBase + length), shadow.slice(destination - ramBase, destination - ramBase + length));
        if (source >= ramBase) totals.sramOnly++;
        else if (source + length > ramBase) totals.crossingIntoSram++;
        else totals.eepromOnly++;
      }
    }
    assert.deepEqual([totals.eepromOnly,totals.crossingIntoSram,totals.sramOnly,totals.unknownStops], known ? [94,1,161,0] : [0,0,161,95]);
    profiles.push({...totals, dataSha256: digest.digest('hex')});
  }
  // Independently check the full 16-bit argument at the validator. It returns 1 for an invalid index.
  const cpu = machine(eeprom), sentinel = 0x100, offsets = [];
  for (let selector = 0; selector <= 0xffff; selector++) {
    cpu.sp = 0x5fff; cpu.r.fill(0); cpu.sreg = 0;
    cpu.setPair(24, selector); cpu.pushReturn(sentinel); cpu.pc = 0x10a84;
    const start = cpu.steps;
    while (cpu.pc !== sentinel && cpu.pc !== 0x14e70) {
      assert.ok(cpu.steps - start < 35);
      cpu.step();
    }
    if (selector < 10) {
      assert.deepEqual([cpu.pc,cpu.pair(22),cpu.pair(24),cpu.pair(20)], [0x14e70,0x200 + length * selector,destination,length]);
      offsets.push(cpu.pair(22));
    } else assert.deepEqual([cpu.pc,cpu.r[24],cpu.sp], [sentinel,1,0x5fff]);
  }
  return {cases: 2 * 256 + 65536, callWordPc: 0xbe5a, returnWordPc: 0xbe5c, destination, recordBytes: length, profiles,
    validator: {entryWordPc: 0x10a84, arguments: 65536, acceptedSlots: offsets.length, acceptedEepromOffsets: offsets, rejectedBeforeCopy: 65536 - offsets.length}};
}

function verifyRecipeMigration() {
  const guard = machine(null);
  for (let marker=0; marker<=255; marker++) {
    guard.sram[0x2575]=marker;
    guard.r.fill(0); guard.sreg=0; guard.pc=0x7cea;
    while (guard.pc!==0x7cff && guard.pc!==0x7cf2) guard.step();
    assert.equal(guard.pc,marker===0xaa || marker===0xff ? 0x7cff : 0x7cf2);
    guard.pc=0x7d07;
    while (guard.pc!==0x7d5e && guard.pc!==0x7d0c) guard.step();
    assert.equal(guard.pc,marker===0xaa ? 0x7d5e : 0x7d0c);
  }
  const profiles=[];
  function run(initial,layout,count,latency) {
    const cpu = new XmegaCPU(image,{eeprom:initial,directLoadTiming:'avrxm'});
    const nvm = new NVMController({pageBuffer:new EEPROMPageBuffer(cpu.bus.eepromStorage)});
    nvm.register(cpu.bus.mmio,{clock:()=>cpu.cycles,fault:(reason,details)=>cpu.fault(reason,details)});
    cpu.bus.attachEEPROM(nvm,{programming:{eraseWriteCycles:latency}});
    const expected=Buffer.from(initial),copies=[];
    if (initial[12]!==0xaa) {
      const slots=count===0 ? [0] : Array.from({length:count},(_,i)=>count-i);
      for (const i of slots) {
        const from=0x200+32*i, to=0x200+38*i;
        initial.copy(expected,to,from,from+32);
        expected.fill(0,to+32,to+38);
        copies.push(i);
      }
      expected[12]=0xaa;
    }
    cpu.pc=0x7ce4;
    const observed=[];
    while(cpu.pc!==0x7d5e){
      assert.ok(cpu.steps<10_000_000);
      if(cpu.pc===0x7d1e)observed.push(getWord(cpu,0x418d));
      cpu.step(); nvm.advanceTo(cpu.cycles);
    }
    assert.deepEqual(observed,copies);
    assert.deepEqual(Buffer.from(cpu.eeprom),expected);
    assert.equal(cpu.sp,0x5fff);
    assert.equal(nvm.activity.pending,null);
    profiles.push({layout,count,latency,order:observed,firstTarget:expected.readUInt16LE(0x200),secondTarget:expected.readUInt16LE(0x226),clocks:cpu.cycles});
  }
  for (const layout of ['legacy32','unmarked38','current38']) {
    for (const count of [0,1,2,9,10]) {
      const initial=createBrewTestEeprom(95,layout);
      initial.writeUInt16LE(count,2);
      // Fill unused slots so a mistaken copy order cannot pass on erased bytes.
      for(let pos=0x260;pos<0x400;pos++) initial[pos]=(pos*17+11)&255;
      run(initial,layout,count,count===2 ? 24000 : 16);
    }
  }
  const changed=createBrewTestEeprom(95,'legacy32'); changed[12]=0x5a;
  run(changed,'invalid-marker',2,16);
  return {cases:2*256+profiles.length,markerOffset:12,markerValue:0xaa,readWordPc:0x7ce6,copyWordPc:0x7d1e,writeWordPc:0x7d3a,profiles};
}

function verifyRecipeTarget() {
  const cpu = machine(null);
  const examples = [];
  for (let raw = 0; raw <= 0xffff; raw++) {
    putWord(cpu, 0x34bf, raw);
    cpu.pc = 0xbeff;
    const writes = [];
    while (cpu.pc !== 0xbf12) {
      const event = cpu.step();
      for (const a of event.accesses) if (a.kind === 'write') writes.push(a.addressByte);
    }
    const target = getWord(cpu, 0x321b);
    assert.deepEqual(writes, [0x321b,0x321c]);
    assert.equal(target, (raw * 10) & 0xffff);
    if ([0,38,63,100,6553,6554,65535].includes(raw)) examples.push({recordWord: raw, targetWord: target});
  }
  return {cases:65536, entryWordPc:0xbeff, afterStoreWordPc:0xbf12, source:0x34bf, destination:0x321b, examples};
}

function verifyRecipeTiming() {
  const cpu = machine(null);
  cpu.r.fill(0);
  const offsets = [2,6,10,14,18,22,24];
  const examples = [];
  const defaultFields = [5,15,0,45,0,60,67];
  function run(temperature, fields, example = false) {
    const start = cpu.steps;
    cpu.pc = 0xbe5c; cpu.sp = 0x5fff;
    putWord(cpu, 0x321f, temperature);
    putWord(cpu, 0x3240, 0xaceb);
    fields.forEach((value,i) => putWord(cpu, 0x34bf + offsets[i], value));
    const signed = temperature << 16 >> 16;
    const whole = Math.trunc(signed / 10);
    const baseTime = fields[6] + 10 - whole;
    const duration = fields.slice(0,6).reduce((a,b) => a+b, baseTime) & 0xffff;
    let firstStore, visited = 0;
    while (cpu.pc !== 0xbebd) {
      assert.ok(cpu.steps - start < 750);
      if (cpu.pc === 0xbe75) firstStore = getWord(cpu, 0x323e);
      if (cpu.pc === 0xbe92) visited++;
      cpu.step();
    }
    assert.deepEqual([cpu.sp,cpu.r[1],visited,firstStore,getWord(cpu,0x3242),getWord(cpu,0x323e),getWord(cpu,0x3240)],
      [0x5fff,0,5,baseTime & 0xffff,whole & 0xffff,duration,0]);
    if (example) examples.push({signedTemperatureWord:signed,fields,whole,accumulator:duration});
  }
  for (let raw = 0; raw <= 0xffff; raw++) run(raw, defaultFields, [0,207,9995,0x8000,0xff85,0xffff].includes(raw));
  // Verify all presence patterns of the five conditional duration fields, plus the unconditional final field.
  for (let mask = 0; mask < 64; mask++) {
    const fields = [1,17,255,0x1234,0x8000,0xffff].map((v,i) => mask & (1 << i) ? v : 0);
    run(0xff9c,[...fields,0xfffa],mask === 63);
  }
  return {cases:65536+64, entryWordPc:0xbe5c, afterStoreWordPc:0xbebd, recordWordOffsets:offsets,
    measuredInputSram:0x321f, wholeReadingSram:0x3242, accumulatorSram:0x323e, examples};
}

function verifyTemperatureTable() {
  const samples = [0,127,128,728,1128,1988,3328,3329,4095];
  const profiles = [];
  for (const erased of [false,true]) {
    const data = erased ? Buffer.alloc(4096,255) : createBrewTestEeprom();
    const cpu = machine(data);
    cpu.pc = 0x7c5e;
    const loaded = [];
    while (cpu.pc !== 0x7c68) {
      assert.ok(cpu.steps < 16000);
      for (const a of cpu.step().accesses) if (a.kind === 'read' && a.space === 'eeprom') loaded.push(a.addressByte);
    }
    assert.deepEqual(loaded,Array.from({length:136},(_,i) => 0x1100+i));
    assert.deepEqual(Buffer.from(cpu.sram.subarray(0x1288,0x1310)),data.subarray(0x100,0x188));
    assert.equal(cpu.r[24],erased ? 0 : 1);
    const valid = cpu.r[24], examples = [], counts = {below:0, above:0, interpolated:0};
    for (let raw = 0; raw < 4096; raw++) {
      cpu.r.fill(0); cpu.setPair(24,raw);
      cpu.pc = 0xff0c; cpu.pushReturn(0x100);
      const start = cpu.steps;
      while (cpu.pc !== 0x100) { assert.ok(cpu.steps-start < 1800); cpu.step(); }
      const deciDegrees = cpu.pair(24) << 16 >> 16;
      let expected;
      if (erased || raw > 3328) { expected = 9995; counts.above++; }
      else if (raw < 128) { expected = -9995; counts.below++; }
      else {
        const row = Math.min(16,Math.floor((raw-128)/200));
        const absolute = Math.fround((-30+row*10) + Math.fround((raw-128-row*200)/20));
        const tenths = Math.fround(10 * absolute);
        expected = Math.sign(tenths) * Math.floor(Math.abs(tenths) + 0.5) || 0;
        counts.interpolated++;
      }
      assert.equal(deciDegrees,expected,'ADC code '+raw);
      assert.equal(cpu.sp,0x5fff);
      if (samples.includes(raw)) examples.push({raw,deciDegrees});
    }
    profiles.push({table:erased?'erased':'synthetic linear',valid,counts,examples});
  }
  return {cases:8192,eepromOffset:0x100,bytes:136,rows:17,rowBytes:8,sramDestination:0x3288,
    loadCallWordPc:0x7c64,validationWordPc:0x10e04,conversionWordPc:0xff0c,profiles};
}

function verifyTemperatureFilter() {
  const cpu = machine(null);
  cpu.sram.fill(0);
  const ringAddress = 0x30aa, meanAddress = 0x4680, indexAddress = 0x475d;
  const previousMeans = [0,49,50,51,1000,2528,4095,4096,4097,65535];
  let cases = 0;
  function runTo(entry, ends, maxSteps) {
    cpu.pc = entry;
    cpu.sreg = 0;
    const start = cpu.steps;
    while (!ends.includes(cpu.pc)) {
      assert.ok(cpu.steps - start < maxSteps);
      cpu.step();
    }
  }
  function filter(raw, previous) {
    if (previous < 50 || previous > 4096) previous = raw;
    return Math.abs(raw - previous) > 25 ? (raw + previous) >>> 1 : raw;
  }
  for (const previous of previousMeans) for (let raw = 0; raw < 4096; raw++) {
    putWord(cpu,meanAddress,previous);
    cpu.setPair(24,raw);
    runTo(0x108ca,[0x108fc],45);
    assert.equal(cpu.pair(24),filter(raw,previous));
    assert.equal(getWord(cpu,meanAddress),previous < 50 || previous > 4096 ? raw : previous);
    cases++;
  }
  const series = [];
  for (const [initial,raw] of [[2528,2628],[2528,3128],[2628,1128],[1128,1128]]) {
    const ring = Array(32).fill(initial);
    for (let i=0; i<32; i++) putWord(cpu,ringAddress + 2*i,initial);
    const before = cpu.sram[ringAddress - ramBase - 1] = 0xa5;
    const after = cpu.sram[ringAddress - ramBase + 64] = 0x5a;
    putWord(cpu,indexAddress,17);
    putWord(cpu,meanAddress,initial);
    let index = 17, mean = initial;
    const samples = [];
    for (let i=1; i<=96; i++) {
      const next = filter(raw,mean);
      ring[index] = next;
      const written = index;
      index = (index+1)%32;
      mean = Math.floor(ring.reduce((a,b)=>a+b,0)/32);
      cpu.setPair(24,raw);
      runTo(0x108ca,[0x10939],1000);
      assert.deepEqual([getWord(cpu,indexAddress),getWord(cpu,meanAddress),getWord(cpu,ringAddress + 2*written)],[index,mean,next]);
      assert.deepEqual(Array.from({length:32},(_,n)=>getWord(cpu,ringAddress + 2*n)),ring);
      assert.deepEqual([cpu.sram[ringAddress - ramBase - 1],cpu.sram[ringAddress - ramBase + 64]],[before,after]);
      if ([1,2,4,8,16,32,64,96].includes(i)) samples.push([i,mean]);
      cases++;
    }
    series.push({initial,raw,samples});
  }
  // Test the Celsius display deadband after sensor-limit and unit handling.
  for (const cached of [-1000,-5,0,200,900,950,1300]) for (let converted = -1000; converted <= 1300; converted++) {
    putWord(cpu,0x2bd4,cached);
    cpu.setPair(30,converted & 0xffff);
    runTo(0x1096f,[0x10980,0x109a5],450);
    const expected = Math.abs(converted - cached) <= 3 ? cached : Math.trunc(converted/5)*5;
    assert.equal(cpu.pair(30),expected & 0xffff);
    assert.equal(getWord(cpu,0x2bd4),expected & 0xffff);
    cases++;
  }
  return {cases,filterWordPc:0x108ca,ringAddress,meanAddress,indexAddress,ringLength:32,deadbandWordPc:0x1096f,previousMeans,series};
}

function verifyHeatRequest() {
  const cpu = new XmegaCPU(image,{directLoadTiming:'avrxm'});
  const gpio = new GPIOController();
  gpio.register(cpu.bus.mmio,{fault:(message,details) => cpu.fault(message,details)});
  const port = gpio.port('D'), returnPc = 0x100, alarmPc = 0x110fc;
  const counts = {}, boundaries = [];
  let cases = 0;
  function run(measured,target,enabled,initial,interlock = 0,previousChange = 0,elapsed = 100) {
    cpu.r.fill(0); cpu.pc = 0x11169; cpu.sreg = 0; cpu.sp = 0x5fff; cpu.pushReturn(returnPc);
    putWord(cpu,0x321f,measured); putWord(cpu,0x321b,target);
    putWord(cpu,0x321d,elapsed); putWord(cpu,0x2d03,previousChange);
    cpu.sram[0x1232] = enabled; cpu.sram[0xbd7] = interlock; cpu.sram[0x2751] = 0xff;
    port.dir = 0xff; port.out = 0xa4 | initial;
    const writes = [], start = cpu.steps;
    while (cpu.pc !== returnPc && cpu.pc !== alarmPc) {
      assert.ok(cpu.steps-start < 150);
      const pc = cpu.pc;
      for (const a of cpu.step().accesses) {
        if (a.kind === 'write' && a.addressByte >= 0x660 && a.addressByte < 0x680) {
          assert.ok(a.addressByte === 0x665 || a.addressByte === 0x666);
          assert.equal(a.value,1);
          writes.push({pc,register:a.addressByte});
        }
      }
    }
    const outcome = cpu.pc === alarmPc ? 'alarm-entry' : writes.length ? (writes.at(-1).register === 0x665 ? 'set' : 'clear') : 'hold';
    const expectedBit = outcome === 'set' ? 1 : outcome === 'clear' ? 0 : initial;
    assert.equal(port.out,0xa4 | expectedBit);
    if (outcome !== 'alarm-entry') assert.equal(cpu.sp,0x5fff);
    counts[outcome] = (counts[outcome]??0)+1; cases++;
    return {outcome,writes};
  }
  const target = 630;
  for (const initial of [0,1]) {
    for (let word = 0; word <= 0xffff; word++) {
      const measured = word << 16 >> 16;
      const row = run(measured,target,1,initial);
      const expected = measured < -300 ? 'alarm-entry' : measured < target-4 ? 'set' : measured < target ? 'hold' : 'clear';
      assert.equal(row.outcome,expected,'measured '+measured);
      if (initial === 0 && [-301,-300,200,625,626,629,630,631,9995].includes(measured)) boundaries.push({measured,...row});
    }
  }
  const guards = [];
  for (const initial of [0,1]) {
    for (const [label,inputs,expected] of [
      ['disabled',[200,630,0,initial],'clear'],
      ['zero target',[200,0,1,initial],'clear'],
      ['negative target',[200,-10,1,initial],'clear'],
      ['interlock bit 1',[200,630,1,initial,2],'clear'],
      ['stored change plus ten ticks',[200,630,1,initial,0,90,100],'hold'],
      ['one tick later',[200,630,1,initial,0,89,100],'set'],
    ]) {
      const value = run(...inputs);
      assert.equal(value.outcome,expected,label);
      guards.push({label,initial,...value});
    }
  }
  return {cases,entryWordPc:0x11169,alarmEntryWordPc:alarmPc,targetSram:0x321b,measuredSram:0x321f,
    modeSram:0x3232,interlockSram:0x2bd7,targetTenths:target,counts,boundaries,guards};
}

function verifyTemperatureText() {
  const cpu = machine(null), destination = 0x3100, examples = [], prefixStores = {};
  const cases = 65536;
  for (let word = 0; word < cases; word++) {
    const signed = word << 16 >> 16;
    cpu.sram.fill(0xd3,destination-ramBase-1,destination-ramBase+16);
    cpu.r.fill(0); cpu.setPair(24,destination); cpu.setPair(22,word);
    cpu.pc = 0xfd6b; cpu.sp = 0x5fff; cpu.pushReturn(0x100);
    const start = cpu.steps;
    while (cpu.pc !== 0x100) {
      assert.ok(cpu.steps-start < 1500);
      const pc = cpu.pc, trace = cpu.step();
      if (trace.mnemonic === 'ST Y+') {
        assert.ok([0xfd7d,0xfd82,0xfdab].includes(pc));
        assert.equal(trace.accesses.at(-1).value,pc === 0xfdab ? 45 : 32);
        prefixStores[pc] = (prefixStores[pc] ?? 0) + 1;
      }
    }
    const absolute = Math.abs(signed);
    let expected = signed < 0 ? '-' : '';
    if (signed > 0 && absolute < 1000) expected += ' ';
    if (absolute < 100) expected += ' ';
    expected += Math.trunc(absolute / 10) + '.' + absolute % 10;
    // Negating -32768 in a signed word overflows. Preserve the observed result.
    if (signed === -32768) expected = '- -3276.(';
    const at = destination - ramBase;
    assert.deepEqual(Buffer.from(cpu.sram.subarray(at-1,at+expected.length+2)),
      Buffer.concat([Buffer.of(0xd3),Buffer.from(expected,'latin1'),Buffer.of(0,0xd3)]));
    assert.deepEqual([cpu.sp,cpu.r[1]],[0x5fff,0]);
    if ([-32768,-9995,-99,-1,0,1,200,630,900,9995,32767].includes(signed)) examples.push({signed,text:expected});
  }
  return {cases,entryWordPc:0xfd6b,prefixStores,examples};
}

function verifyPumpPriming() {
  const cpu = machine(null);
  cpu.sram.fill(0);
  const elapsedAt = 0x321d, remainingAt = 0x322b, stateAt = 0x3221;
  const progressAt = 0x3240, pumpAt = 0x3231 - ramBase;
  let cases = 0;
  function run(pc,until) {
    cpu.pc = pc; cpu.r.fill(0); cpu.sp = 0x5fff; cpu.sreg = 0;
    const start = cpu.steps;
    while (cpu.pc !== until) { assert.ok(cpu.steps-start < 180); cpu.step(); }
    cases++;
  }
  function phase(state, marker, reading, elapsed, remaining, pump) {
    putWord(cpu,stateAt,state); putWord(cpu,0x321f,reading); putWord(cpu,elapsedAt,elapsed);
    putWord(cpu,remainingAt,remaining); putWord(cpu,progressAt,9); cpu.sram[pumpAt] = pump;
    cpu.sram[0x4751-ramBase] = marker;
    run(0xbc88,0xbce5);
    return [getWord(cpu,stateAt),getWord(cpu,elapsedAt),getWord(cpu,remainingAt),cpu.sram[pumpAt],getWord(cpu,progressAt)];
  }
  for (let elapsed = 0; elapsed <= 0xffff; elapsed++) {
    assert.deepEqual(phase(2300,0xff,200,elapsed,5,2),elapsed < 5 ? [2300,elapsed,5,2,9] : [2310,0,5,0,9]);
    assert.deepEqual(phase(2310,0xff,200,elapsed,5,0),elapsed < 5 ? [2310,elapsed,5,0,9] : [2300,0,4,2,9]);
  }
  for (const [marker,threshold] of [[0xff,880],[0xaa,1900]]) {
    for (let word = 0; word <= 0xffff; word++) {
      const reading = word << 16 >> 16;
      assert.deepEqual(phase(2300,marker,reading,0,5,2),reading < threshold ? [2300,0,5,2,9] : [2400,0,5,1,12]);
    }
  }
  const path = [];
  run(0xc638,0xbce5);
  assert.deepEqual([getWord(cpu,stateAt),getWord(cpu,remainingAt),getWord(cpu,elapsedAt),cpu.sram[pumpAt]],[2300,5,0,2]);
  putWord(cpu,0x321f,200); putWord(cpu,progressAt,9); cpu.sram[0x4751-ramBase] = 0xff;
  for (let counter = 5; counter > 0; counter--) {
    for (const before of [2300,2310]) {
      assert.equal(getWord(cpu,stateAt),before);
      putWord(cpu,elapsedAt,4); run(0xbc88,0xbce5); assert.equal(getWord(cpu,stateAt),before);
      putWord(cpu,elapsedAt,5); run(0xbc88,0xbce5);
      const next = before === 2300 ? 2310 : counter === 1 ? 2400 : 2300;
      assert.deepEqual([getWord(cpu,stateAt),getWord(cpu,remainingAt)],[next,counter-(before===2310)]);
      path.push({state:next,remaining:getWord(cpu,remainingAt),pumpMode:cpu.sram[pumpAt]});
    }
  }
  assert.deepEqual([getWord(cpu,progressAt),cpu.sram[pumpAt]],[12,1]);
  return {cases,entryWordPc:0xbc88,elapsedSram:elapsedAt,remainingSram:remainingAt,
    elapsedWordsPerPhase:65536,temperatureWordsPerMarker:65536,thresholds:[{marker:255,minimum:880},{marker:170,minimum:1900}],path};
}

function verifyBrewClock() {
  const cpu = machine(null), gpio = new GPIOController();
  gpio.register(cpu.bus.mmio,{fault:(reason,details) => cpu.fault(reason,details)});
  let pending = false, delivered = 0, cases = 0;
  const irq = {peripheral:'PORTE',source:'INT0',level:1,vectorWord:0x56};
  const pmic = new PMIC({sources:[() => pending ? irq : null],onAcknowledge:() => {pending = false; delivered++;}});
  cpu.bus.attachPMIC(pmic);
  pmic.ctrl = 1;
  function runTo(end, max) {
    const start = cpu.steps;
    while (cpu.pc !== end) { assert.ok(cpu.steps-start < max); cpu.step(); }
  }
  function tick() {
    cpu.pc = 0xbc88; cpu.sp = 0x5fff; cpu.sreg = 0xe7; cpu.interruptEnableStep = cpu.steps;
    const registers = Buffer.from(cpu.r), before = cpu.sreg;
    pending = true;
    const e = cpu.step();
    assert.deepEqual([e.eventType,e.vectorPcWord,e.returnPcWord,cpu.sp],['interrupt-entry',0x56,0xbc88,0x5ffc]);
    runTo(0xbc88,100);
    assert.deepEqual([cpu.sreg,cpu.sp,pmic.status,pending],[before,0x5fff,0,false]);
    assert.deepEqual(Buffer.from(cpu.r),registers);
    cases++;
  }
  function phase(entry = 0xbc88, end = 0xbce5) {
    cpu.pc = entry; cpu.r.fill(0); cpu.sp = 0x5fff; cpu.sreg = 0; runTo(end,180);
  }
  function heat() {
    cpu.pc = 0x11169; cpu.r.fill(0); cpu.sp = 0x5fff; cpu.sreg = 0; cpu.pushReturn(0x100);
    const start = cpu.steps;
    let request = false;
    while (cpu.pc !== 0x100) {
      assert.ok(cpu.steps-start < 180);
      const pc = cpu.pc, trace = cpu.step();
      if (pc === 0x111c6) {
        assert.ok(trace.accesses.some(a=>a.kind==='write' && a.addressByte===0x665 && a.value===1));
        request = true;
      }
    }
    return request;
  }
  cpu.sram.fill(0);
  cpu.r.set(Array.from({length:32},(_,i) => 7*i));
  for (let elapsed = 0; elapsed <= 0xffff; elapsed++) {
    putWord(cpu,0x321d,elapsed); putWord(cpu,0x34e6,2); putWord(cpu,0x3244,5);
    cpu.sram[0x1246] = 1; cpu.sram[0xbd6] = 0; cpu.sram[0x25f4] = elapsed;
    tick();
    const expected = elapsed < 0x7fff ? elapsed+1 : elapsed === 0x7fff ? 0 : elapsed;
    assert.deepEqual([getWord(cpu,0x321d),getWord(cpu,0x34e6),getWord(cpu,0x3244),cpu.sram[0x25f4]],[expected,1,4,(elapsed+1)&255]);
  }
  for (const hold of [0,1,255]) for (const delayFlag of [0,1]) for (const counter of [0,1,0x7fff,0x8000,0xffff]) {
    cpu.sram[0xbd6] = hold; cpu.sram[0x1246] = delayFlag;
    putWord(cpu,0x321d,3); putWord(cpu,0x34e6,counter); putWord(cpu,0x3244,counter);
    tick();
    assert.deepEqual([getWord(cpu,0x321d),getWord(cpu,0x34e6),getWord(cpu,0x3244)],
      [hold ? 3 : 4,!hold && counter && counter < 0x8000 ? counter-1 : counter,delayFlag && counter ? counter-1 : counter]);
  }
  const profiles = [];
  for (const [reading,target,primingTicks] of [[200,63,50],[900,95,0]]) {
    cpu.sram.fill(0); gpio.port('D').dir = 1; gpio.port('D').out = 0;
    cpu.sram[0x2751] = 0xff; putWord(cpu,0x321f,reading); putWord(cpu,0x34bf,target);
    phase(0xc638);
    const states = [], iterations = 256;
    // Foreground polling does not supply an elapsed tick.
    for (let i=0; i<iterations && getWord(cpu,0x3221)!==2400; i++) phase();
    assert.deepEqual([getWord(cpu,0x321d),getWord(cpu,0x3221)],[0,primingTicks ? 2300 : 2400]);
    for (let i=1; i<=primingTicks; i++) {
      tick(); phase();
      if (i%5===0) states.push({tick:i,state:getWord(cpu,0x3221),pumpMode:cpu.sram[0x1231],remaining:getWord(cpu,0x322b)});
    }
    assert.equal(getWord(cpu,0x3221),2400);
    phase(0xbc88,0xc33f);
    assert.deepEqual([getWord(cpu,0x321d),getWord(cpu,0x321b),cpu.sram[0x1232]],[0,target*10,1]);
    // A zero last-off timestamp permits the first start even when the process clock is zero.
    assert.equal(heat(),true);
    assert.equal(gpio.port('D').out,1);
    tick();
    putWord(cpu,0x321f,target*10);
    assert.equal(heat(),false);
    assert.deepEqual([gpio.port('D').out,getWord(cpu,0x2d03)],[0,1]);
    putWord(cpu,0x321f,reading);
    for (let i=1;i<=11;i++) {
      tick();
      assert.equal(heat(),i===11);
      assert.equal(gpio.port('D').out,i===11 ? 1 : 0);
    }
    profiles.push({reading,target,primingTicks,states,firstSetAfter:primingTicks,offAtRegulatorTick:1,restartAfterOffTicks:11});
  }
  return {cases,vectorWord:0x56,handlerWord:0x78f2,elapsedSram:0x321d,fullRegisterRestorations:delivered,
    scopeDetail:'Interrupt, dispatcher, and regulator entry points. The harness selects the call boundaries. The native interrupt alone advances the elapsed count.',profiles};
}

function verifyBrewSelection() {
  const cpu = machine(createBrewTestEeprom());
  cpu.sram.fill(0);
  let cases = 0;
  function run(entry, end) {
    cpu.sp = 0x5fff; cpu.r.fill(0); cpu.pc = entry; cpu.sreg = 0;
    const start = cpu.steps;
    while (cpu.pc !== end) { assert.ok(cpu.steps-start < 200); cpu.step(); }
    cases++;
  }
  // The slot count is a little-endian word at internal EEPROM offset two.
  for (const n of [0,1,2,9,10,11,255,65535]) {
    cpu.eeprom[2] = n & 255; cpu.eeprom[3] = n >>> 8;
    putWord(cpu,0x3234,7);
    run(0xc19a,0xc1ba);
    assert.deepEqual([getWord(cpu,0x3234),getWord(cpu,0x3238)],[0,n]);
  }
  for (let n=1; n<=10; n++) for (let cursor=0; cursor<n; cursor++) {
    for (const [direction,expected] of [[2011,(cursor+1)%n],[2012,(cursor+n-1)%n]]) {
      putWord(cpu,0x3221,direction); putWord(cpu,0x3238,n); putWord(cpu,0x3234,cursor);
      run(0xbc88,0xbce5);
      assert.deepEqual([getWord(cpu,0x3221),getWord(cpu,0x3234),getWord(cpu,0x3238)],[2005,expected,n]);
    }
  }
  const examples = [];
  for (let delay=0; delay<=0xffff; delay++) {
    for (const [state,expected] of [[2100,delay<57600?delay+1800:delay],[2101,delay>=1800?delay-1800:delay]]) {
      putWord(cpu,0x3244,delay); putWord(cpu,0x3221,state);
      run(0xbc88,0xbce5);
      assert.deepEqual([getWord(cpu,0x3244),getWord(cpu,0x3221)],[expected,2110]);
      if ([0,1799,1800,55800,57599,57600,65535].includes(delay)) examples.push({state,delay,after:expected});
    }
  }
  putWord(cpu,0x3221,2111); run(0xbc88,0xbce5);
  assert.deepEqual([0,2,4,6].map(i=>getWord(cpu,0x3223+i)),[3999,2100,2101,2120]);
  return {cases,slotCountEeprom:2,cursorSram:0x3234,delaySram:0x3244,increment:1800,maximumOnHalfHourGrid:57600,examples};
}

function verifyPumpOutput() {
  const cpu = machine(null), gpio = new GPIOController();
  gpio.register(cpu.bus.mmio,{fault:(reason,details) => cpu.fault(reason,details)});
  const port = gpio.port('D'), examples = [];
  let cases = 0;
  function run(marker, temperature, mode, initialFlags, initialTimer, sample = false) {
    cpu.sp = 0x5fff; cpu.r.fill(0); cpu.sreg = 0; cpu.pc = 0x10827; cpu.pushReturn(0x100);
    cpu.sram[0x2751] = marker; cpu.sram[0x1231] = mode; cpu.sram[0xbd7] = initialFlags;
    putWord(cpu,0x321f,temperature); putWord(cpu,0x34e6,initialTimer);
    port.dir = 255; port.out = cases & 1 ? 0xe5 : 0xa5;
    let flags = initialFlags, timer = initialTimer << 16 >> 16;
    if (timer<=0 && (flags&3)) { flags &= 0x44; timer = 600; }
    if (mode===0) { flags &= 0x40; timer = 600; }
    else {
      const high = (marker===255 && temperature>=880) || (marker===170 && temperature>=1900);
      if (high && !(flags&5)) { flags |= 1; timer = 60; }
      if (timer<61) flags |= 2;
    }
    const pump = mode!==0 && (flags&7)===0;
    const start=cpu.steps, writes = [];
    while (cpu.pc!==0x100) {
      assert.ok(cpu.steps-start<100);
      const pc=cpu.pc, e=cpu.step();
      for (const a of e.accesses) if (a.kind==='write' && a.addressByte>=0x660 && a.addressByte<0x680) writes.push([pc,a.addressByte,a.value]);
    }
    const pc=mode===0 ? 0x1084f : pump ? 0x1084b : 0x1086e;
    assert.deepEqual(writes,[[pc,pump?0x665:0x666,0x40]]);
    assert.deepEqual([port.out,cpu.sram[0xbd7],getWord(cpu,0x34e6),cpu.sp],[0xa5|(pump?0x40:0),flags,timer&0xffff,0x5fff]);
    if (sample) examples.push({marker,temperature,mode,initialFlags,initialTimer,flags,timer,pump,wordPc:pc});
    cases++;
  }
  for (const marker of [255,170]) for (let word=0; word<=0xffff; word++) {
    const temperature=word<<16>>16;
    run(marker,temperature,2,0,30000,[200,879,880,900,1899,1900].includes(temperature));
  }
  for (const mode of [0,1,2]) for (const initialTimer of [-1,0,1,60,61,600]) {
    for (let flags=0; flags<256; flags++) run(255,200,mode,flags,initialTimer);
  }
  return {cases,entryWordPc:0x10827,foregroundCallWordPc:0x7f61,pumpModeSram:0x3231,statusSram:0x2bd7,output:'PORTD bit 6',examples};
}

function verifyMashThreshold() {
  const cpu = machine(null);
  cpu.sram.fill(0);
  const thresholds = [];
  for (const target of [-32768,-1,0,630,720,950,32767]) {
    let below = 0, reached = 0;
    for (let word=0; word<=0xffff; word++) {
      cpu.sreg = 0; cpu.r.fill(0); cpu.pc = 0xbd90;
      putWord(cpu,0x3221,2410); putWord(cpu,0x321f,word); putWord(cpu,0x321b,target);
      const start = cpu.steps;
      while (cpu.pc!==0xd137 && cpu.pc!==0xbce5) { assert.ok(cpu.steps-start < 20); cpu.step(); }
      const signed = word<<16>>16;
      if (signed<target) { assert.deepEqual([cpu.pc,getWord(cpu,0x3221)],[0xd137,2410]); below++; }
      else { assert.deepEqual([cpu.pc,getWord(cpu,0x3221)],[0xbce5,2500]); reached++; }
    }
    thresholds.push({target,below,reached});
  }
  return {cases:thresholds.length*65536,entryWordPc:0xbd90,belowWordPc:0xd137,reachedState:2500,thresholds};
}

function verifyPumpConfirmation() {
  const cpu = machine(null);
  cpu.sram.fill(0);
  let cases = 0;
  function run(entry, endpoints) {
    cpu.pc = entry;
    cpu.r.fill(0);
    cpu.sreg = 0;
    cpu.sp = 0x5fff;
    const start = cpu.steps;
    while (!endpoints.includes(cpu.pc)) {
      assert.ok(cpu.steps - start < 400);
      cpu.step();
    }
    return cpu.pc;
  }
  for (const [state,target] of [[2510,2600],[2610,2700],[2705,2710],[2910,2920],[2930,2950]]) {
    for (let flags = 0; flags <= 255; flags++) for (const paused of [0,1]) {
      putWord(cpu,0x4577,4);
      putWord(cpu,0x3221,state);
      putWord(cpu,0x3229,target);
      cpu.sram[0xbd7] = flags;
      cpu.sram[0xbd6] = paused;
      cpu.sram[0x1285] = 9;
      const end = run(0xd5b3,[0xd691,0xd950]);
      if (flags & 1) {
        assert.deepEqual([end,getWord(cpu,0x3221),getWord(cpu,0x3229),getWord(cpu,0x4577),cpu.sram[0xbd7],cpu.sram[0xbd6],cpu.sram[0x1285]],
          [0xd950,state,target,0,4,paused,9]);
      } else {
        assert.deepEqual([end,getWord(cpu,0x3221),getWord(cpu,0x3229),getWord(cpu,0x4577),cpu.sram[0xbd7],cpu.sram[0xbd6],cpu.sram[0x1285]],
          [0xd691,target,0,0,flags,0,paused ? 0 : 9]);
      }
      cases++;
    }
  }
  // After drawing the acknowledgment the handler requests the group's redraw.
  for (let state=0; state<0x8000; state++) {
    putWord(cpu,0x3221,state);
    run(0xd964,[0xd977]);
    assert.equal(getWord(cpu,0x3221),100*Math.floor(state/100)+1);
    cases++;
  }
  return {cases,dispatcherWordPc:0xd5b3,statusWordPc:0xd660,acknowledgmentWordPc:0xd948,redrawWordPc:0xd964,
    statusSram:0x2bd7,confirmTargetSram:0x3229,example:{state:2510,target:2600,redraw:2501}};
}

function verifyMashRest() {
  const cpu = machine(null);
  cpu.sram.fill(0);
  let cases = 0;
  function run(entry, endpoints) {
    cpu.pc = entry;
    cpu.r.fill(0);
    cpu.sreg = 0;
    const start = cpu.steps;
    while (!endpoints.includes(cpu.pc)) {
      assert.ok(cpu.steps - start < 100);
      cpu.step();
    }
    return cpu.pc;
  }
  // Start just after the graphics call in state 2710. Each input word visits
  // every possible value once. This loop does not form their Cartesian product.
  for (let minutes = 0; minutes <= 0xffff; minutes++) {
    const degrees = 0xffff - minutes;
    putWord(cpu,0x34c1,minutes);
    putWord(cpu,0x34c3,degrees);
    putWord(cpu,0x3217,0x1234);
    putWord(cpu,0x3221,2710);
    run(0xcdc3,[0xbce5]);
    assert.deepEqual([getWord(cpu,0x3217),getWord(cpu,0x3219),getWord(cpu,0x321b),getWord(cpu,0x3221),getWord(cpu,0x34e6)],
      [0,minutes * 60 & 0xffff,degrees * 10 & 0xffff,2800,600]);
    assert.deepEqual([cpu.sram[0x1231],cpu.sram[0x1232]],[1,1]);
    cases++;
  }
  // The next dispatcher reads the duration for the selected rest. A zero
  // setpoint or scaled duration skips it before the screen is drawn.
  for (let phase = 0; phase < 5; phase++) {
    for (const degrees of [0,650]) for (const minutes of [0,1,5,0x4000,0xffff]) {
      for (let other = 0; other < 5; other++) putWord(cpu,0x34c1 + 4*other,0x3333);
      putWord(cpu,0x34c1 + 4*phase,minutes);
      putWord(cpu,0x3217,phase);
      putWord(cpu,0x321b,degrees);
      putWord(cpu,0x3221,2800);
      putWord(cpu,0x321d,123);
      const duration = minutes * 60 & 0xffff;
      const skip = degrees === 0 || duration === 0;
      const stop = run(0xbf6d,[0xbfac,0xbce5]);
      assert.deepEqual([stop,getWord(cpu,0x3219),getWord(cpu,0x321d),getWord(cpu,0x3221)],
        [skip ? 0xbce5 : 0xbfac,duration,0,skip ? 2850 : 2800]);
      cases++;
    }
  }
  // Reaching the temperature starts the rest timer. Check signed comparisons
  // and both timer resets using the instructions before the display call.
  const targets = [-32768,0,650,32767];
  for (const target of targets) for (let word = 0; word <= 0xffff; word++) {
    putWord(cpu,0x321f,word);
    putWord(cpu,0x321b,target);
    putWord(cpu,0x321d,29);
    putWord(cpu,0x3249,37);
    putWord(cpu,0x3221,2810);
    const reached = (word << 16 >> 16) >= target;
    const stop = run(0xca3b,[0xbce5,0xca64]);
    assert.deepEqual([stop,getWord(cpu,0x3221),getWord(cpu,0x321d),getWord(cpu,0x3249)],
      reached ? [0xca64,2820,0,0] : [0xbce5,2810,29,37]);
    cases++;
  }
  // The duration comparison in state 2820 is unsigned, including rollover.
  const durations = [0,1,60,300,0x8000,0xffff];
  for (const duration of durations) for (let elapsed = 0; elapsed <= 0xffff; elapsed++) {
    putWord(cpu,0x3219,duration);
    putWord(cpu,0x321d,elapsed);
    putWord(cpu,0x3221,2820);
    cpu.sram[0x1233] = 0xa5;
    run(0xc49f,[0xbce5]);
    assert.deepEqual([getWord(cpu,0x3221),getWord(cpu,0x321d),getWord(cpu,0x323a),cpu.sram[0x1233]],
      [elapsed >= duration ? 2850 : 2820,elapsed,1,0x25]);
    cases++;
  }
  return {cases,setupWordPc:0xcdc3,phaseDurationWordPc:0xbf6d,temperatureWordPc:0xca3b,elapsedWordPc:0xc49f,
    elapsedThresholds:durations,temperatureThresholds:targets,nextState:2850};
}

function verifyMashAdvance() {
  const cpu = machine(null);
  cpu.sram.fill(0);
  let cases = 0;
  function advance(phase) {
    cpu.r.fill(0);
    cpu.sreg = 0;
    cpu.pc = 0xc426;
    putWord(cpu,0x3217,phase);
    putWord(cpu,0x3221,2850);
    putWord(cpu,0x321d,41);
    putWord(cpu,0x323a,1);
    const start = cpu.steps;
    while (cpu.pc !== 0xbce5) {
      assert.ok(cpu.steps - start < 80);
      cpu.step();
    }
    cases++;
  }
  for (let phase = 0; phase < 4; phase++) {
    const next = phase + 1;
    for (let word = 0; word <= 0xffff; word++) {
      const degrees = 0xffff - word;
      putWord(cpu,0x34c1 + 4*next,word);
      putWord(cpu,0x34c3 + 4*next,degrees);
      advance(phase);
      assert.deepEqual([getWord(cpu,0x3217),getWord(cpu,0x3219),getWord(cpu,0x321b),getWord(cpu,0x321d),getWord(cpu,0x323a),getWord(cpu,0x3221)],
        [next,word * 60 & 0xffff,degrees * 10 & 0xffff,0,0,2800]);
    }
  }
  putWord(cpu,0x3219,60);
  putWord(cpu,0x321b,670);
  putWord(cpu,0x3223,0);
  advance(4);
  assert.deepEqual([getWord(cpu,0x3217),getWord(cpu,0x3219),getWord(cpu,0x321b),getWord(cpu,0x321d),getWord(cpu,0x323a),getWord(cpu,0x3221),getWord(cpu,0x3223)],
    [5,60,670,41,1,2900,3999]);
  return {cases,entryWordPc:0xc426,phaseSram:0x3217,nextRestState:2800,lastRestState:2900,
    durationOffsets:[2,6,10,14,18],targetOffsets:[4,8,12,16,20]};
}

function verifyBoilSetup() {
  const cpu = machine(null);
  cpu.sram.fill(0);
  let cases=0;
  function run(entry, endpoints, max) {
    cpu.pc=entry; cpu.r.fill(0); cpu.sreg=0;
    const start=cpu.steps;
    while(!endpoints.includes(cpu.pc)){assert.ok(cpu.steps-start<max);cpu.step();}
  }
  for(let word=0; word<=0xffff; word++){
    const degrees=word,minutes=0xffff-word;
    putWord(cpu,0x34d7,degrees);putWord(cpu,0x34d5,minutes);
    putWord(cpu,0x3240,word);putWord(cpu,0x321d,38);putWord(cpu,0x3249,57);
    run(0xcfe2,[0xd033],80);
    assert.deepEqual([getWord(cpu,0x321b),getWord(cpu,0x3219),getWord(cpu,0x3240),getWord(cpu,0x321d),getWord(cpu,0x3249),getWord(cpu,0x3229)],
      [10*degrees&0xffff,60*minutes&0xffff,(word+3)&0xffff,0,0,3040]);
    cases++;
  }
  // The early temperature decision and the following phase marker are separate
  // from subsequent elapsed-time and controller decisions in this state.
  const targets=[670,1000,-32768,32767];
  for(const target of targets)for(let word=0;word<=0xffff;word++)for(const marker of [0,1]){
    putWord(cpu,0x321b,target);putWord(cpu,0x321f,word);putWord(cpu,0x3249,marker);
    run(0xd0e3,[0xd10e,0xd4e5,0xd0f9],25);
    const adjusted=(word+40)<<16>>16;
    assert.equal(cpu.pc,adjusted<target?0xd10e:marker===0?0xd4e5:0xd0f9);
    cases++;
  }
  return {cases,entryWordPc:0xcfe2,temperatureOffset:24,durationOffset:22,temperatureWordPc:0xd0e3,
    minimumAdjustmentTenths:40,comparedTargets:targets,confirmTarget:3040};
}

function verifyBoilHeatingDecision() {
  const cpu = machine(null);
  let cases = 0;
  for (const target of [670, 1000]) {
    for (let raw = 0; raw <= 0xffff; raw++) {
      cpu.sreg = 0;
      cpu.setPair(24, raw);
      cpu.setPair(18, target);
      putWord(cpu, 0x456c, 48);
      putWord(cpu, 0x323c, 72);
      putWord(cpu, 0x321d, 0x1234);
      cpu.sram[0x3233-ramBase] = 9;
      cpu.pc = 0xd10e;
      for (let steps = 0; cpu.pc !== 0xc52d && cpu.pc !== 0xc4df; steps++) {
        assert.ok(steps < 24);
        cpu.step();
      }
      const signedReading = raw < 0x8000 ? raw : raw - 0x10000;
      const observation = [cpu.pc, getWord(cpu,0x456c), getWord(cpu,0x323c), getWord(cpu,0x321d), cpu.sram[0x3233-ramBase]];
      assert.deepEqual(observation, signedReading < target ? [0xc52d,48,72,0x1234,9] : [0xc4df,1000,1,0,1]);
      cases++;
    }
  }
  // The earlier state-3011 warning uses a separate unsigned elapsed comparison.
  for (const marker of [1,17,0xffc4,0xffff]) {
    const limit = (marker + 60) & 0xffff;
    for (const elapsed of new Set([0, (limit-1)&0xffff, limit, (limit+1)&0xffff, 0xffff])) {
      for (const flag of [0,1]) {
        cpu.sreg = 0;
        cpu.r[1] = 0;
        cpu.setPair(20, marker);
        putWord(cpu, 0x321d, elapsed);
        putWord(cpu, 0x3221, 3010);
        cpu.sram[0x4764-ramBase] = flag;
        cpu.sram[0x3285-ramBase] = 0xff;
        cpu.pc = 0xd0f9;
        for (let steps = 0; cpu.pc !== 0xd10e; steps++) {
          assert.ok(steps < 20);
          cpu.step();
        }
        const warning = elapsed > limit && flag === 0;
        assert.deepEqual([getWord(cpu,0x3221),cpu.sram[0x3285-ramBase]], warning ? [3011,0] : [3010,0xff]);
        cases++;
      }
    }
  }
  return {cases, temperatureDecisionWordPc:0xd10e, targetsInTenths:[670,1000], warningState:3011};
}

console.log(JSON.stringify({status:'PASS', firmwareSha256, experiment, scope:'Isolated original firmware with synthetic inputs', ...experiments.get(experiment)()}, null, 2));
