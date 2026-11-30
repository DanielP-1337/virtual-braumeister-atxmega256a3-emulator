import assert from 'node:assert/strict';
import test from 'node:test';
import {XmegaCPU} from '../src/xmega.mjs';
import {parseDreObservation,USARTF0_DATA,USARTF0Control} from '../src/peripherals/usart.mjs';
import {USARTF0InterruptControl} from '../src/peripherals/usart-interrupts.mjs';

function setup(observation) {
  const flash = new Uint8Array(0x42000);
  const cpu = new XmegaCPU({flash,present:new Uint8Array(flash.length)});
  const events = [], control = new USARTF0Control({frameFormat:()=>({mode:'asynchronous',dataBits:8}),
    onAccess:e=>events.push(e),dreObservation:observation && parseDreObservation(observation)});
  const interrupts = new USARTF0InterruptControl({dataRegisterEmpty:cycle=>control.dataRegisterEmptyAt(cycle)});
  const registry = cpu.bus.mmio;
  control.register(registry,{mapTransmitData:true,mapTransmitQueue:true});
  interrupts.register(registry);
  const write = (word,cycle) => registry.handlers.get(USARTF0_DATA).write(word,cycle);
  registry.handlers.get(0xba3).write(0x21,2);
  registry.handlers.get(0xba4).write(0x18,3);
  write(0x0a,100); write(0x68,496);
  return {control,interrupts,events,write};
}

test('A synthetic DRE observation identifies one queued write and one ordered observation clock', () => {
  assert.deepEqual(parseDreObservation('496:557:busy'),{queuedAt:496,observedAt:557,state:'busy'});
  for (const invalid of [null,'','496:557','496:557:1','496:495:busy','-1:5:empty','0:9007199254740992:empty','garbage']) {
    assert.throws(()=>parseDreObservation(invalid));
  }
  const {control} = setup('495:557:empty');
  assert.equal(control.dataRegisterEmptyAt(558),null);
});

test('A full holding register remains full up to the observed clock and ignores intervening writes', () => {
  const {control,interrupts,write,events} = setup('496:557:busy');
  assert.equal(control.dataRegisterEmptyAt(495),null);
  for (const cycle of [496,510,557]) {
    assert.equal(control.dataRegisterEmptyAt(cycle),false);
    assert.equal(interrupts.dataRegisterEmptyRequest(cycle),null);
  }
  write(0x73,550);
  assert.equal(events.at(-1).accepted,false);
  assert.equal(events.at(-1).acceptedFrame,undefined);
  assert.equal(control.unresolvedQueuedFrame,0x68);
  assert.equal(control.queuedAt,496);
  assert.equal(interrupts.dataRegisterEmptyRequest(558).uncertainty.classification,'USART_DRE_SHIFT_TIMING');
});

test('An empty observation persists until another accepted write and leaves the previous shift edge unassigned', () => {
  const {control,interrupts,write,events} = setup('496:557:empty');
  assert.equal(control.dataRegisterEmptyAt(556),null);
  assert.equal(interrupts.dataRegisterEmptyRequest(557).level,1);
  assert.equal(interrupts.dataRegisterEmptyRequest(558).uncertainty,undefined);
  write(0x73,600);
  assert.equal(events.at(-1).accepted,true);
  assert.equal(control.unclockedFrame,0x68);
  assert.equal(control.frameLoadedAt,null);
  assert.equal(control.unresolvedQueuedFrame,0x73);
  assert.equal(control.queuedAt,600);
  assert.equal(control.dataRegisterEmptyAt(601),null);
});
