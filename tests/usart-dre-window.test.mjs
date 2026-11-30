import assert from 'node:assert/strict';
import test from 'node:test';
import {parseDreObservation,USARTF0Control,USARTF0_CTRLB,USARTF0_DATA} from '../src/peripherals/usart.mjs';

test('A DRE transition is bounded by two observations of the same queued write',()=>{
  const observed=parseDreObservation('496:558:busy:561:empty');
  assert.deepEqual(observed,{queuedAt:496,busyThrough:558,emptyFrom:561,state:'transition'});
  for(const invalid of ['497:496:busy:561:empty','496:558:busy:558:empty','496:561:busy:558:empty',
    '496:558:busy:9007199254740992:empty','496:558:empty:561:busy']){
    assert.throws(()=>parseDreObservation(invalid));
  }
});

test('Busy and empty bounds preserve uncertainty until the next observation and expire at the next accepted store',()=>{
  const usart=new USARTF0Control({frameFormat:()=>({mode:'asynchronous',dataBits:8}),
    dreObservation:parseDreObservation('496:558:busy:561:empty')});
  const handlers=new Map();
  usart.register({handlers,map:(address,handler)=>handlers.set(address,handler)},
    {mapTransmitData:true,mapTransmitQueue:true});
  const write=(v,t)=>handlers.get(USARTF0_DATA).write(v,t);
  handlers.get(USARTF0_CTRLB).write(0x18,20);
  write(10,100);write(0x68,496);
  assert.deepEqual([496,558,559,560,561,562].map(t=>usart.dataRegisterEmptyAt(t)),[false,false,null,null,true,true]);
  write(0x42,558);assert.equal(usart.unresolvedQueuedFrame,0x68);
  assert.throws(()=>write(0x43,559),e=>e.classification==='USART_TX_SHIFT_TIMING');
  assert.equal(usart.queuedAt,496);
  write(0x67,561);
  assert.deepEqual([usart.queuedAt,usart.unresolvedQueuedFrame,usart.dataRegisterEmptyAt(562)],[561,0x67,null]);
});
