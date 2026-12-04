import { TIME_TICKS_PER_SECOND } from '../../src/peripherals/system-clock.mjs';
import { BrewDisplay } from './display.mjs';
import { PanelKeys } from './keys.mjs';
import { MenuRtc } from './rtc.mjs';
import { resetProfileMachine } from './machine.mjs';
import { experimentalSerial } from './serial.mjs';
import { advanceCalibration } from './calibration-wait.mjs';
import { advanceQuietWait } from './quiet-wait.mjs';
import { advanceCountedWait } from './counted-wait.mjs';

const compact = { trace: false, recordFetch: false };
const release127 = '4173b7227396c0ead7439a0ab3d4d40d1ac37e9bd879afd3d3f4fd4cb3a34f06';

export async function hasVerifiedWaitLoops(image) {
  if (image.count !== 173410) return false;
  const bytes = new Uint8Array(image.flash.length + image.present.length);
  bytes.set(image.flash);
  bytes.set(image.present, image.flash.length);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') === release127;
}

export class BraumeisterBoard {
  constructor(image, { verifiedWaitLoops = false } = {}) {
    this.display = new BrewDisplay();
    this.keys = new PanelKeys();
    this.verifiedWaitLoops = verifiedWaitLoops;
    this.machine = resetProfileMachine(image, {
      directLoadTiming: 'avrxm',
      signature: { bytes: new Map([[0x20, 0x5a], [0x21, 0x03]]) },
      pe2: { stableHighMask: port => port === 'E' ? 4 : 0 },
      portf: { inputSampleAt: port => this.portInput(port) },
      spic: { createExchange: () => frame => {
        this.display.transfer(this.machine.gpio.port('C').out, frame.wireTx);
        return 0;
      } },
      spie: { createExchange: () => () => 0 },
      spieRegisters: { mapData: true, mapStatus: true },
      traceSpie: false,
      adca: { clockPhase: 0, defaultResult: 0 },
      twi: new MenuRtc(),
      usartd0: {},
    });
    this.cpu = this.machine.cpu;
    this.serial = experimentalSerial(this.machine);
    this.idle = { strict: false, d0Level: () => this.machine.usartd0.interrupts.ctrla, f0ReadyAt: this.serial.f0ReadyAt };
  }

  portInput(port) {
    if (port !== 'F') return;
    const pressed = this.keys.sample();
    let value = 0;
    for (let pin = 0; pin < 8; pin++) {
      const { drive } = this.machine.gpio.drive(port, pin);
      if (drive === 'unresolved') return;
      value |= (drive === null ? (pressed >>> pin) & 1 : drive) << pin;
    }
    return value;
  }

  step() {
    this.cpu.step(compact);
    this.machine.advance(this.cpu.cycles);
  }

  runBatch(limit, iterations = 256) {
    for (let i = 0; i < iterations && this.cpu.cycles < limit; i++) {
      if (this.verifiedWaitLoops) {
        const pc = this.cpu.pc;
        if ((pc === 0x13570 || pc === 0x1358a) && advanceCalibration(this.machine, this.serial, limit)) continue;
        if ((pc === 0x13499 || pc === 0x134b3) && advanceQuietWait(this.machine, this.idle, limit)) continue;
        if (advanceCountedWait(this, limit)) continue;
      }
      this.step();
    }
  }

  snapshot() {
    const { cycles, steps, pc } = this.cpu;
    const { elapsedTicks, cpuClockHz } = this.machine.systemClock.snapshot(cycles);
    return { cycles, steps, pcWord: pc, clockHz: cpuClockHz, elapsedSeconds: elapsedTicks / TIME_TICKS_PER_SECOND,
      frames: this.machine.spicCompleted(), pixelWrites: this.display.writes };
  }
}
