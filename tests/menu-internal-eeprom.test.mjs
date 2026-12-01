import assert from 'node:assert/strict';
import test from 'node:test';
import {resetProfileMachine} from '../verification/gpio/reset-profile-machine.mjs';

function machine(options={}) {
  const image={flash:new Uint8Array(0x42000),present:new Uint8Array(0x42000)};
  return resetProfileMachine(image,{signature:{bytes:new Map()},...options});
}

test('menu startup uses a copy of the supplied EEPROM bytes and validity for both mapping and programming',()=>{
  const bytes=new Uint8Array(4096).fill(0x54),valid=new Uint8Array(4096);
  valid[0x405]=1;
  const m=machine({eepromInput:{bytes,valid,provenance:{kind:'local-dump',label:'test fixture'}}});
  assert.equal(m.storage,m.cpu.bus.eepromStorage);
  assert.equal(m.storage,m.nvm.activity.pageBuffer.storage);
  assert.equal(m.storage.read(0x405),0x54);
  assert.throws(()=>m.storage.read(0x406),{classification:'UNKNOWN_EEPROM_DATA'});
  m.storage.programByte(0x406,0xab);
  assert.equal(m.storage.read(0x406),0xab);
  assert.equal(bytes[0x406],0x54);
  assert.equal(valid[0x406],0);
});

test('menu startup retains the erased and unknown profiles and rejects conflicting internal EEPROM inputs',()=>{
  assert.equal(machine().storage.describe().knownBytes,4096);
  assert.equal(machine().storage.read(0x405),0xff);
  assert.equal(machine({unknownEeprom:true}).storage.describe().knownBytes,0);
  assert.throws(()=>machine({unknownEeprom:true,eepromInput:{}}),/single internal EEPROM input/);
});
