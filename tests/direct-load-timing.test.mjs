import test from 'node:test';
import assert from 'node:assert/strict';
import { XmegaCPU } from '../src/xmega.mjs';
import { EEPROMStorage } from '../src/eeprom-storage.mjs';
import { NVMController } from '../src/peripherals/nvm.mjs';

function fixture(directLoadTiming) {
  const flash = new Uint8Array(0x42000), present = new Uint8Array(0x42000);
  present.fill(1, 0, 8);
  const eeprom = new EEPROMStorage({bytes: new Uint8Array(4096).fill(0x71), provenance: {kind: 'synthetic', label: 'timing probe'}});
  const cpu = new XmegaCPU({flash, present}, {directLoadTiming, eeprom});
  const nvm = new NVMController();
  nvm.register(cpu.bus.mmio, {fault: (message, details) => cpu.fault(message, details)});
  cpu.bus.attachEEPROM(nvm);
  // EEMAPEN, XMEGA A 7.13.4. The additional read wait belongs to the memory bus.
  nvm.registers[12] = 8;
  return cpu;
}

test('documented AVRxm LDS timing adds one clock across I/O and SRAM and preserves the mapped EEPROM wait', () => {
  for (const profile of [undefined, 'legacy', 'avrxm']) {
    const cpu = fixture(profile), extra = Number(profile === 'avrxm');
    let accessClock;
    for (const address of [0, 0x806, 0xfff]) cpu.mapMMIO(address, {read: c => {accessClock = c; return 0x71;}});
    for (const address of [0, 0x806, 0xfff, 0x1000, 0x1fff, 0x2000, 0x4754, 0x5fff]) {
      if (address >= 0x2000) cpu.sram[address - 0x2000] = 0x71;
      for (let register = 0; register < 32; register++) {
        const start = cpu.cycles;
        const op = 0x9000 | (register << 4);
        cpu.flash.set([op & 255, op >>> 8, address & 255, address >>> 8]);
        cpu.r[register] = 0;
        cpu.pc = 0;
        const event = cpu.step();
        const expected = (address < 0x1000 ? 1 : address < 0x2000 ? 3 : 2) + extra;
        assert.deepEqual([event.mnemonic, cpu.pc, cpu.r[register], cpu.cycles - start], ['LDS', 2, 0x71, expected]);
        if (address < 0x1000) assert.equal(accessClock, start + expected);
      }
    }
  }
});

test('both direct-load profiles preserve STS timing and invalid timing names fail on construction', () => {
  assert.throws(() => fixture('guess'), /direct LDS timing/);
  for (const profile of ['legacy', 'avrxm']) {
    const cpu = fixture(profile);
    let io;
    cpu.mapMMIO(0x806, {write: (byte, cycle) => {io = {byte, cycle};}});
    for (const address of [0x806, 0x2000, 0x5fff]) {
      cpu.flash.set([0x50, 0x93, address & 255, address >>> 8]); // STS address,R21.
      cpu.pc = 0; cpu.r[21] = 0x63;
      const start = cpu.cycles;
      assert.equal(cpu.step().mnemonic, 'STS');
      assert.equal(cpu.cycles - start, 2);
      if (address === 0x806) assert.deepEqual(io, {byte: 0x63, cycle: cpu.cycles});
      else assert.equal(cpu.sram[address - 0x2000], 0x63);
    }
  }
});
