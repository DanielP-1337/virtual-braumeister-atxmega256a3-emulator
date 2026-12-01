import assert from 'node:assert/strict';
import test from 'node:test';
import { TWIMaster, TWIE_BASE } from '../src/peripherals/twie.mjs';
import { MMIORegistry } from '../src/peripherals/mmio-registry.mjs';
import { capturedMenuPeer, deferIdentifierStop } from '../verification/menu/cold-menu-inputs.mjs';

function fixture() {
  const addresses = [0x6f, 0x57, 0x6f, 0x6f];
  return {
    captureSha256: '0'.repeat(64),
    sampleRate: 4_000_000,
    transactions: addresses.map((address, part) => ({
      address, register: part === 1 ? 0xf0 : 0,
      start: part * 100, stop: part * 100 + 50,
      data: Array.from({length: 8}, (_, i) => part * 16 + i)
    }))
  };
}

function makeBus(profile, ram) {
  const peer = capturedMenuPeer(profile, ram);
  const history = [];
  const twi = new TWIMaster({
    respond: request => peer.respond(request, history),
    onTransfer: event => history.push(event)
  });
  const mmio = new MMIORegistry();
  twi.register(mmio);
  let time = 0;
  const write = (offset, value) => mmio.handlers.get(TWIE_BASE + offset).write(value, time);
  const next = () => {
    time = twi.timeline.at(-1)?.cycle ?? time;
    twi.advanceTo(time);
  };
  write(1, 0x78);
  write(4, 1);
  function pointer(address, offset) {
    write(6, address << 1); next();
    write(7, offset); next();
  }
  function read(address, register, count, pendingStop = false) {
    pointer(address, register);
    write(6, (address << 1) | 1);
    const data = [];
    for (let i = 0; i < count; i++) {
      next();
      data.push(mmio.handlers.get(TWIE_BASE+7).read(time));
      write(3, i + 1 === count ? 7 : 2);
    }
    if (!pendingStop) next();
    return data;
  }
  return { peer, history, twi, write, next, read, pointer, at: cycle => { time = cycle; twi.advanceTo(time); } };
}

test('menu peer follows the measured prefix and applies only committed battery SRAM writes', () => {
  const profile = fixture();
  const ram = Uint8Array.from({ length: 64 }, (_, i) => 80 + i);
  const bus = makeBus(profile, ram);
  ram.fill(0);
  for (const t of profile.transactions) assert.deepEqual(bus.read(t.address,t.register,8),t.data);
  assert.deepEqual(bus.read(0x6f,0x24,2),[84,85]);
  bus.pointer(0x6f,0x25);
  const q = {action:'write',address:0x6f,index:1,value:0xde};
  assert.equal(bus.peer.respond(q,bus.history),true);
  assert.equal(bus.peer.respond(q,bus.history),true);
  bus.write(3,3); bus.next();
  assert.deepEqual(bus.read(0x6f,0x25,1),[85]);
  bus.pointer(0x6f,0x25);
  bus.write(7,0xde); bus.next();
  bus.write(3,3); bus.next();
  assert.deepEqual(bus.read(0x6f,0x24,2),[84,0xde]);
  assert.deepEqual(bus.read(0x6f,0,8),profile.transactions[3].data);
  const sram = new Uint8Array(0x4000);
  sram.set(profile.transactions[1].data,0x2754);
  assert.equal(bus.peer.verify(sram).matchedBusEvents,88);
  assert.equal(bus.peer.respond({action:'address',address:0x50,read:false,repeated:false},bus.history),undefined);
  assert.throws(() => capturedMenuPeer(profile,new Uint8Array(63)),/64-byte/);
});

test('menu address hypothesis commits the old STOP before the next peer lookup', () => {
  const profile = fixture();
  for (const fine of [false,true]) {
    const bus = makeBus(profile);
    const overlaps = deferIdentifierStop({twi:bus.twi},profile);
    bus.read(0x6f,0,8);
    bus.read(0x57,0xf0,8,true);
    const oldStop = bus.twi.timeline.at(-1).cycle;
    bus.at(oldStop-1); bus.write(6,0xde);
    const start = oldStop + 400;
    assert.deepEqual(overlaps,[{store:oldStop-1,oldStop,start,gap:400}]);
    if (fine) {
      bus.at(oldStop); assert.equal(bus.history.at(-1).action,'stop');
      bus.at(start-1); assert.equal(bus.history.at(-1).action,'stop');
    }
    bus.at(start + 9*bus.twi.clockPeriod);
    assert.deepEqual(bus.history.slice(-4).map(e => e.action),['master-ack','stop','start','address']);
    assert.equal(bus.history.at(-1).ack,true);
  }
});
