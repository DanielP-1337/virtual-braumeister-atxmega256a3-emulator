import assert from 'node:assert/strict';
import test from 'node:test';
import {MenuKeySequence,menuKeys} from '../verification/menu/menu-key-sequence.mjs';

test('menu key input accepts single and repeated PF keys in order',()=>{
  assert.deepEqual(menuKeys(),[]);
  assert.deepEqual(menuKeys('PF6'),['PF6']);
  assert.deepEqual(menuKeys('PF6,PF7,PF7'),['PF6','PF7','PF7']);
  for(const invalid of ['', 'PF3', 'PF6,', 'PF6,PF8'])assert.throws(()=>menuKeys(invalid));
});

test('a fast dispatch preserves the rest of the physical pulse and the low interval before a repeated key',()=>{
  const sequence=new MenuKeySequence(['PF7','PF7']);
  sequence.arm(120,0);
  assert.equal(sequence.highPin(7),null);
  assert.equal(sequence.highPin(8),7);
  sequence.observe('debounce',4,1010,44);
  sequence.beginDispatch(2015,0,1011);
  assert.equal(sequence.finish({state:2015},44),false);
  sequence.observe('consume',3,1012,45);
  sequence.beginDispatch(2015,3,1013);
  assert.equal(sequence.current.dispatch,null);
  sequence.observe('consume',4,1040,46);
  sequence.observe('consume',4,1041,46);
  sequence.beginDispatch(2015,4,1050);
  assert.equal(sequence.finish({state:2030},47),false);
  assert.equal(sequence.actions[0].events.length,2);
  assert.equal(sequence.highPin(51),7);
  assert.equal(sequence.highPin(52),null);
  sequence.arm(1900,143);
  assert.equal(sequence.current,null);
  sequence.arm(1901,144);
  assert.equal(sequence.highPin(151),null);
  assert.equal(sequence.highPin(152),7);
  sequence.observe('consume',4,2100,190);
  sequence.beginDispatch(2030,4,2200);
  assert.equal(sequence.finish({state:2300},250),true);
  assert.equal(sequence.actions[1].events[0].samples,46);
});

test('a long foreground draw also leaves time after its return before the next key',()=>{
  const sequence=new MenuKeySequence(['PF6','PF4']);
  sequence.arm(20,0);
  sequence.observe('consume',3,50,46);
  sequence.beginDispatch(101,3,60);
  sequence.finish({state:2015},476);
  sequence.arm(80,491);
  assert.equal(sequence.current,null);
  sequence.arm(90,492);
  assert.equal(sequence.highPin(500),4);
});
