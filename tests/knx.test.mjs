import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseHex } from '../src/hex.mjs';
import { Lab } from '../boards/knx/lab.mjs';
import { VirtualBus, TpUart, decode } from '../boards/knx/bus.mjs';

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
