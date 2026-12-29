import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseHex } from '../src/hex.mjs';
import { Lab } from '../boards/knx/lab.mjs';
import { VirtualBus, TpUart, decode } from '../boards/knx/bus.mjs';
import { csv, filterFrames, importProject, exportProject, validate } from '../boards/knx/project.mjs';
import { encodeTemperature } from '../boards/knx/bus.mjs';

const [button, actuator] = ['button','actuator'].map(name =>
  parseHex(readFileSync(new URL('../examples/knx/'+name+'.hex', import.meta.url), 'utf8')));
const on = [0xbc,0x11,1,8,1,0xe1,0,0x81,0x3a];

test('two AVR programs exchange DPT 1.001 over clocked USARTD0', () => {
  const lab = new Lab(button, actuator);
  assert.notEqual(lab.button.cpu, lab.actuator.cpu);
  assert.equal(lab.actuator.pin, 0);
  lab.press();
  assert.deepEqual(lab.bus.log[0].bytes, on);
  assert.equal(lab.actuator.pin, 1);
  lab.press();
  assert.equal(lab.actuator.pin, 0);
  assert.deepEqual(lab.bus.log.map(f => f.value), [1,0]);
});

test('late join, group filtering and held key', () => {
  const lab = new Lab(button, actuator);
  lab.advance(500);
  const extra = lab.attach(actuator, '1/0/1');
  const other = lab.attach(actuator, '1/0/2');
  lab.button.gpio.setInputSample('C', 1);
  lab.advance(45000);
  assert.equal(lab.bus.log[0].recipients, 2);
  assert.equal(extra.pin, 0);
  lab.advance(90000);
  assert.equal(lab.bus.log.length, 1);
  assert.deepEqual([lab.actuator.pin, extra.pin, other.pin], [1,1,0]);
});

test('bad checksum, unsupported APCI and malformed TP-UART sequences are rejected', () => {
  assert.equal(decode(on.slice(1)), null);
  assert.equal(decode([...on.slice(0,8),0]), null);
  assert.equal(decode([...on.slice(0,7),1,0xba]), null);
  const bus = new VirtualBus();
  const port = new TpUart(bus, null);
  port.write(0, 0x82);
  assert.equal(port.ready(2287), false);
  assert.equal(port.ready(2288), true);
  assert.equal(port.read(), 0x0b);
  port.write(3000, 1);
  assert.equal(port.read(6000), 3);
  assert.equal(bus.log.length, 0);
});

test('negative confirmation rolls back the button toggle', () => {
  const lab = new Lab(button, actuator);
  const [,peer] = lab.bus.ports;
  peer.group = '1/0/2';
  lab.press();
  assert.equal(lab.actuator.pin, 0);
  peer.group = '1/0/1';
  lab.press();
  assert.equal(lab.actuator.pin, 1);
  assert.deepEqual(lab.bus.log.map(f => f.recipients), [0,1]);
});

const sensor = parseHex(readFileSync(new URL('../examples/knx/sensor.hex', import.meta.url), 'utf8'));

test('independent groups, alternate senders, live readdressing and detach', () => {
  const lab = new Lab(button, actuator, sensor);
  const key = lab.add({type:'button',address:'15.15.255',group:'31/7/255'});
  const light = lab.attach(actuator, '31/7/255');
  lab.press(key);
  assert.deepEqual([lab.actuator.pin,light.pin], [0,1]);
  assert.equal(lab.bus.log.at(-1).source,'15.15.255');
  lab.edit(0,{type:'button',address:'0.0.1',group:'31/7/255'});
  lab.press();
  assert.equal(light.pin,0);
  assert.equal(lab.bus.log.at(-1).source,'0.0.1');
  lab.edit(1,{...lab.devices[1],group:'31/7/255'});
  lab.press(key);
  assert.deepEqual([lab.actuator.pin,light.pin], [1,1]);
  lab.remove(4);
  lab.press();
  assert.equal(lab.bus.log.at(-1).recipients,1);
  assert.equal(light.pin,1);
  assert.equal(lab.actuator.pin,0);
  assert.equal(lab.bus.ports.size,4);
});

test('sensor firmware emits a signed KNX float and CSV follows monitor filters', () => {
  const lab = new Lab(button, actuator, sensor);
  assert.deepEqual(encodeTemperature(21.5), [0x0c,0x33]);
  assert.deepEqual(encodeTemperature(-10), [0x84,0x18]);
  lab.press();
  lab.press(lab.boards[2].board);
  assert.equal(lab.bus.log.at(-1).value,21.5);
  lab.edit(2,{...lab.devices[2],address:'2.3.4',temperature:-10});
  lab.press(lab.boards[2].board);
  const frame = lab.bus.log.at(-1);
  assert.deepEqual(frame.bytes.slice(0,10),[0xbc,0x23,4,16,1,0xe3,0,0x80,0x84,0x18]);
  assert.equal(frame.value,-10);
  assert.equal(lab.actuator.pin,1);
  const rows = filterFrames(lab.bus.log,'2.3.4','9.001');
  assert.deepEqual(rows,[frame]);
  assert.equal(filterFrames(lab.bus.log,'2/0/1','1.001').length,0);
  assert.match(csv(rows),/2\.3\.4.*-10 °C/);
  assert.equal(csv(rows).trim().split('\r\n').length,2);
});

test('project roundtrip, duplicate and reserved addresses, malformed data and group conflicts', () => {
  const lab = new Lab(button, actuator, sensor);
  const saved = exportProject(lab.devices);
  const copy = new Lab(button,actuator,sensor,importProject(saved));
  assert.deepEqual(copy.devices,lab.devices);
  const [key,,temp] = lab.devices;
  for (const change of [{address:'01.1.1'},{address:'1.1.0'},{address:'16.0.1'},
    {group:'32/0/1'},{group:'1/8/1'},{group:'0/0/0'},{group:'1/0/256'},{type:'__proto__'}]) {
    assert.throws(() => lab.edit(0,{...key,...change}));
  }
  assert.throws(() => lab.add(key));
  assert.throws(() => lab.edit(2,{...temp,group:key.group}));
  assert.throws(() => validate([{...temp,temperature:null}]));
  assert.throws(() => importProject('{'));
  assert.throws(() => importProject('{"version":"0.1"}'));
  assert.equal(exportProject(lab.devices),saved);
});

test('32 nodes share the bus and an oversized project cannot mutate it', () => {
  const lab = new Lab(button, actuator, sensor);
  while (lab.boards.length < 32) lab.attach(actuator, '1/0/1');
  assert.throws(() => lab.attach(actuator, '1/0/1'));
  lab.press();
  assert.equal(lab.bus.ports.size,32);
  assert.equal(lab.bus.log.at(-1).recipients,30);
  assert.equal(lab.boards.filter(n => n.board.pin === 1).length,30);
});

test('removing all devices releases ports and permits a fresh topology', () => {
  const lab = new Lab(button, actuator, sensor);
  while (lab.boards.length) lab.remove(0);
  assert.equal(lab.bus.ports.size,0);
  const key = lab.add({type:'button',address:'3.2.1',group:'0/0/1'});
  const light = lab.attach(actuator,'0/0/1');
  lab.press(key);
  assert.equal(light.pin,1);
});

test('monitor evicts oldest entries and retains most recent first in CSV', () => {
  const bus = new VirtualBus();
  for (let i=0; i<102; i++) bus.transmit(null,i*2000,on);
  assert.equal(bus.log.length,100);
  const records = csv(filterFrames(bus.log,'','')).trim().split('\r\n');
  assert.equal(records.length,101);
  assert.match(records[1],/^"101.000"/);
  assert.match(records.at(-1),/^"2.000"/);
});
