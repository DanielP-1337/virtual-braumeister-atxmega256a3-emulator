import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { parseHex } from '../../src/hex.mjs';
import { ExecutionFault, XmegaCPU } from '../../src/xmega.mjs';
import { GPIOController } from '../../src/peripherals/gpio.mjs';
import { SPIController } from '../../src/peripherals/spic.mjs';
import { USARTF0InterruptControl } from '../../src/peripherals/usart-interrupts.mjs';
import { spicRegisterDataflow } from '../gpio/spic-register-dataflow.mjs';

const [firmwareFile, stagePrefix, level, reply, outputPrefix, experiment = 'menu'] = process.argv.slice(2);
assert.ok(outputPrefix && ['low', 'high'].includes(level) && ['unknown', 'zero', 'ff'].includes(reply) &&
  ['menu', 'startup-request'].includes(experiment),
  'Usage: node verification/menu/capture-display.mjs FIRMWARE.hex STAGE_PREFIX low|high unknown|zero|ff OUTPUT_PREFIX [menu|startup-request]');
const read = file => JSON.parse(readFileSync(file));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const fw = readFileSync(firmwareFile);
assert.equal(sha256(fw), 'c5cea66ff95f62b9e487559d9b2177b84956033854a54ea670a7927731c71847');
const coldBytes = readFileSync(stagePrefix + '-cold-' + level + '.json');
const cold = JSON.parse(coldBytes);
const state = read(stagePrefix + '-menu-state-' + level + '.json');
const hardware = read(stagePrefix + '-peripherals-' + level + '.json');
const nativeBytes = readFileSync(stagePrefix + '-evidence.json');
assert.equal(sha256(nativeBytes), cold.matrixSha256);
const reference = JSON.parse(nativeBytes).coldPaths[level === 'low' ? 0 : 1].end;
for (const record of [state, hardware]) {
  assert.equal(record.stage, cold.stage);
  assert.equal(record.level, level);
  assert.equal(record.resetReceiptSha256, sha256(coldBytes));
  assert.equal(record.firmwareSha256, sha256(fw));
}
assert.deepEqual([state.pc, state.cycles, state.sramSha256], [reference.pc, reference.cycles, reference.sramSha256]);
assert.deepEqual(state.registers, cold.actual.registers.registers);
assert.deepEqual([state.sp, state.sreg], [cold.actual.registers.sp, cold.actual.registers.sreg]);
assert.deepEqual(hardware.spic, cold.actual.spic);
assert.equal(sha256(JSON.stringify(Object.values(hardware.gpio))), reference.gpioSha256);
assert.equal(hardware.spic.busy, false);

const cpu = new XmegaCPU(parseHex(fw.toString('utf8')));
const memory = Buffer.from(state.sramBase64, 'base64');
assert.equal(sha256(memory), cold.actual.sramSha256);
assert.equal(memory.length, cpu.sram.length);
cpu.sram.set(memory);
assert.equal(cpu.sram[0xe7] | (cpu.sram[0xe8] << 8), 0, 'Expected a German-language snapshot');
cpu.r.set(state.registers);
cpu.r[1] = 0;
cpu.sp = state.sp;
cpu.rampz = cold.actual.registers.rampz;
cpu.eind = cold.actual.registers.eind;
const startup = experiment === 'startup-request';
cpu.pc = startup ? 0x7e9b : 0xd87c;
const returnPc = startup ? 0x7ea9 : 0xd882;
const wiring = {fault: (message, context) => cpu.fault(message, context), context: () => ({pcWord: cpu.pc})};
const gpio = new GPIOController();
for (const [name, saved] of Object.entries(hardware.gpio)) {
  const port = gpio.port(name);
  for (const field of ['dir', 'out', 'inputSample', 'inputKnownMask']) port[field] = saved[field];
  port.pinctrl.set(saved.pinctrl);
}
gpio.register(cpu.bus.mmio, wiring);
if (startup) {
  // Only the software transmit queue is observed. No interrupt consumes its contents in this experiment.
  const interrupts = new USARTF0InterruptControl();
  interrupts.register(cpu.bus.mmio, wiring);
}

const wire = [], operations = [], transmitted = createHash('sha256'), route = createHash('sha256');
const position = Buffer.alloc(3), flow = spicRegisterDataflow(1);
const spi = new SPIController({gpio, exchange(frame) {
  wire.push(gpio.port('C').out & 0x18, frame.wireTx);
  transmitted.update(Buffer.from([frame.wireTx]));
  return ({unknown: null, zero: 0, ff: 255})[reply];
}});
const saved = hardware.spic;
Object.assign(spi, {ctrl: saved.ctrl, intctrl: saved.intctrl, flags: saved.status, observedFlags: saved.observedFlags,
  rx: saved.rx, selectUnresolved: saved.selectUnresolved});
spi.register(cpu.bus.mmio, {...wiring, mapCtrl: true, mapIntctrl: true, mapStatus: true, mapData: true});
let reads = 0, title = null, stop = null;
function point() {
  return {pc: cpu.pc, steps: cpu.steps, clocks: cpu.cycles, frames: wire.length / 2, reads};
}
const drawEntries = new Set([0x8160, 0x8088, 0x8063]);
const serialQueue = [];
while (cpu.pc !== returnPc) {
  assert.ok(cpu.steps < 24000000, 'Menu branch exceeded the diagnostic instruction limit');
  if (drawEntries.has(cpu.pc)) {
    operations.push({pc: cpu.pc, frame: wire.length / 2, r18: cpu.pair(18), r20: cpu.pair(20),
      r22: cpu.pair(22), r24: cpu.pair(24)});
  }
  if (cpu.pc === 0x10eb4) {
    const bytes = cpu.sram.slice(0x260f, 0x2619);
    assert.equal(Buffer.from(bytes).toString('latin1'), 'Hauptmenü\0');
    title = point();
  }
  let event;
  try {
    event = cpu.step();
  } catch (error) {
    if (!(error instanceof ExecutionFault)) throw error;
    assert.equal(error.trace.instructionCompleted, false);
    stop = {reason: error.classification, address: error.addressByte, ...point()};
    break;
  }
  position.writeUIntLE(event.before.pcWord, 0, 3);
  route.update(position);
  if (startup && event.before.pcWord === 0x133ad) {
    const writes = event.accesses.filter(a => a.kind === 'write' && a.space === 'sram');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].addressByte, 0x3d81 + serialQueue.length);
    serialQueue.push(writes[0].value);
  }
  if (event.accesses.some(a => a.space === 'mmio' && a.kind === 'read' && a.addressByte === 0x8c3)) reads++;
  flow.observe(event, reads);
}
const dataflow = flow.result();
assert.equal(dataflow.status, 'PASS');
if (reply === 'unknown') {
  assert.deepEqual([stop?.reason, stop?.pc, stop?.address, reads], ['SPI_UNKNOWN_RX', 0xfd24, 0x8c3, 0]);
} else {
  assert.ifError(stop && new Error(JSON.stringify(stop)));
  if (startup) {
    assert.ok(serialQueue.length > 2);
    assert.deepEqual(serialQueue.slice(-2), [13, 10]);
    assert.deepEqual([...cpu.sram.slice(0x1d81, 0x1d81 + serialQueue.length)], serialQueue);
  } else assert.ok(title);
  assert.deepEqual([cpu.pc, reads, dataflow.reads], [returnPc, wire.length / 2, reads]);
}
const bytes = Buffer.from(wire);
const capture = {scope: startup ? 'Isolated startup request with unscheduled interrupts and reset USARTF0.CTRLA' :
  'Isolated menu branch with unscheduled interrupts', level, reply, firmwareSha256: sha256(fw),
  resetReceiptSha256: sha256(coldBytes), frames: wire.length / 2, wireSha256: sha256(bytes),
  mosiSha256: transmitted.digest('hex'), controlFlowSha256: route.digest('hex'), title, end: point(), stop, dataflow, operations};
if (startup) capture.serialQueue = serialQueue;
writeFileSync(outputPrefix + '-wire.bin.gz', gzipSync(bytes));
writeFileSync(outputPrefix + '-operations.json', JSON.stringify(capture) + '\n');
console.log(JSON.stringify({title, end: capture.end, stop, mosiSha256: capture.mosiSha256}));
