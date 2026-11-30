import assert from 'node:assert/strict';
import { decodeAt } from '../../src/discovery.mjs';
import { XmegaCPU } from '../../src/xmega.mjs';
import { runAvrProbe } from '../gnu-avr-probe.mjs';

const bin = process.argv[2];
assert.ok(bin, 'Expected the AVR GNU bin directory');
const cases = [[0, 0], [1, 0], [2, 0xff], [3, 0xc0], [0x7f, 0x80], [0x80, 0x3f], [0x81, 0xe6], [0xff, 0x55]];
const assembly = ['.text', '.global _start', '_start:'];
const steps = [];
for (const [index, [value, flags]] of cases.entries()) {
  assembly.push('ldi r18,' + value, 'mov r8,r18', 'ldi r20,' + flags, 'out 0x3f,r20',
    'lsr r8', 'in r21,0x3f', 'nop');
  steps.push('stepi 6', 'printf "LSR ' + index + ' %u %u\\n", $r8, $r21', 'stepi');
}
assembly.push('break');
for (let register = 0; register < 32; register++) assembly.push('lsr r' + register);
const { bytes, output, assembler, simulator } = runAvrProbe(bin, 'lsr', assembly, steps);
const observations = Array.from(output.matchAll(/^LSR (\d+) (\d+) (\d+)\r?$/gm),
  match => match.slice(1).map(Number));
assert.equal(observations.length, cases.length);
const flash = new Uint8Array(0x42000), present = new Uint8Array(flash.length);
flash.set(bytes);
present.fill(1, 0, bytes.length);
const cpu = new XmegaCPU({ flash, present });
for (const [index] of cases.entries()) {
  for (let instruction = 0; instruction < 6; instruction++) cpu.step();
  assert.deepEqual([index, cpu.r[8], cpu.r[21]], observations[index]);
  cpu.step();
}
for (let register = 0; register < 32; register++) {
  const pc = cpu.pc + 1 + register;
  const decoded = decodeAt(cpu, pc);
  assert.deepEqual([decoded.mnemonic, decoded.operands], ['LSR', { register }]);
  assert.equal(bytes.readUInt16LE(2 * pc), 0x9406 | (register << 4));
}
console.log(JSON.stringify({ status: 'PASS', assembler, simulator, encodings: 32, cases, observations }, null, 2));
