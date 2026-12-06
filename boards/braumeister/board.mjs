import { TIME_TICKS_PER_SECOND } from '../../src/peripherals/system-clock.mjs';
import { BrewDisplay } from './display.mjs';
import { PanelKeys } from './keys.mjs';
import { MenuRtc } from './rtc.mjs';
import { resetProfileMachine } from './machine.mjs';
import { experimentalSerial } from './serial.mjs';
import { advanceCalibration } from './calibration-wait.mjs';
import { advanceQuietWait } from './quiet-wait.mjs';
import { advanceAdcPoll, advanceByteWait, advanceCountedWait, advanceNvmPoll, quietHorizon } from './counted-wait.mjs';
import { advanceLcdTransfer } from './lcd-transfer.mjs';
import { PanelIdle } from './idle-panel.mjs';
import { Kettle } from './kettle.mjs';
import { createBrewEeprom, sensorCode } from './brew-profile.mjs';
import { RedpineModule, configureWifiEeprom } from './redpine.mjs';
import { attachWifiReceiver } from './wifi-uart.mjs';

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
  constructor(image, { verifiedWaitLoops = false, litres = 20, operatorPlayback = false, wifi = null } = {}) {
    this.display = new BrewDisplay();
    this.keys = new PanelKeys();
    this.kettle = new Kettle(litres);
    this.rtc = new MenuRtc(() => this.secondsAt(this.cpu.cycles), wifi?.eui);
    this.wifi = wifi ? new RedpineModule({ onRequest: wifi.onRequest }) : null;
    const eeprom = createBrewEeprom();
    if (wifi) {
      if (wifi.eeprom) eeprom.bytes = wifi.eeprom.slice();
      else configureWifiEeprom(eeprom.bytes);
      eeprom.bytes[0x11] = wifi.onRequest ? 0xaa : 0xff;
    }
    this.halfSeconds = 1;
    this.clockPinHigh = true;
    this.verifiedWaitLoops = verifiedWaitLoops;
    this.panelIdle = operatorPlayback && verifiedWaitLoops ? new PanelIdle() : null;
    this.machine = resetProfileMachine(image, {
      eventDriven: verifiedWaitLoops,
      directLoadTiming: 'avrxm',
      signature: { bytes: new Map([[0x20, 0x5a], [0x21, 0x03]]) },
      eepromInput: eeprom,
      pe2: { stableHighMask: port => port === 'E' && this.clockPinHigh ? 4 : 0 },
      portf: { inputSampleAt: port => this.portInput(port) },
      spic: { createExchange: () => frame => {
        this.display.transfer(this.machine.gpio.port('C').out, frame.wireTx);
        return 0;
      } },
      spie: { createExchange: () => () => 0 },
      spieRegisters: { mapData: true, mapStatus: true },
      traceSpie: false,
      adca: { clockPhase: 0, sampleInput: (pin, cycle) => pin === 1 ? sensorCode(this.waterAt(cycle)) : 0 },
      twi: this.rtc,
      usartd0: {},
    });
    this.cpu = this.machine.cpu;
    if (wifi && verifiedWaitLoops) {
      // WiFi Setup in 1.1.27 clears a two-byte link on entry and reads it on
      // exit. With an empty list, Z is null and both accesses land in reserved I/O.
      for (const [address, storePc, loadPc] of [[0x27, 0x12e1e, 0x12f27], [0x28, 0x12e1f, 0x12f28]]) {
        this.cpu.bus.mmio.map(address, {
          read: () => {
            if (this.cpu.pc !== loadPc || this.cpu.pair(30) !== 0) this.cpu.bus.failData(address, 'read');
            return 0;
          },
          write: value => {
            if (value !== 0 || this.cpu.pc !== storePc || this.cpu.pair(30) !== 0) this.cpu.bus.failData(address, 'write', value);
          },
        });
      }
    }
    this.machine.port.setInput(2, true);
    this.machine.gpio.outputChanged = { D: (offset, cycle) => {
      if (offset > 7 && offset !== 0x10) return;
      const on = this.machine.gpio.drive('D', 0).drive === 1;
      if (on !== this.kettle.heating) this.kettle.setHeater(on, this.secondsAt(cycle ?? this.cpu.cycles));
    }, E: (_offset, cycle) => this.machine.port.observe(cycle ?? this.cpu.cycles) };
    this.nextEdge = 0;
    this.scheduleClock();
    this.receiveWifi = this.wifi ? attachWifiReceiver(this.machine, this.wifi) : null;
    this.serial = experimentalSerial(this.machine, 3061, this.wifi?.transmit.bind(this.wifi));
    this.idle = { strict: false, endCycle: Infinity, d0Level: () => this.machine.usartd0.interrupts.ctrla, f0ReadyAt: this.serial.f0ReadyAt };
  }

  secondsAt(cycle) {
    return this.machine.systemClock.timeAt(cycle) / TIME_TICKS_PER_SECOND;
  }

  waterAt(cycle) {
    return this.kettle.temperatureAt(this.secondsAt(cycle));
  }

  setVolume(litres) {
    this.kettle.advanceTo(this.secondsAt(this.cpu.cycles));
    this.kettle.setVolume(litres);
  }

  scheduleClock() {
    this.clockSegments = this.machine.systemClock.switches.length;
    this.nextEdge = this.machine.systemClock.cycleAt(this.halfSeconds * (TIME_TICKS_PER_SECOND / 2));
  }

  updateClock() {
    if (this.clockSegments !== this.machine.systemClock.switches.length) this.scheduleClock();
    while (this.cpu.cycles >= this.nextEdge) {
      this.lastClockEdge = this.nextEdge;
      const control = this.rtc.rtc[7];
      this.clockPinHigh = (control & 0x43) === 0x40 && (this.rtc.rtc[0] & 0x80)
        ? this.halfSeconds % 2 === 0 : Boolean(control & 0x80);
      this.machine.port.setInput(2, this.clockPinHigh);
      this.machine.port.observe(this.nextEdge);
      this.halfSeconds++;
      this.scheduleClock();
    }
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
    this.updateClock();
    this.receiveWifi?.(this.cpu.cycles);
    this.machine.advance(this.cpu.cycles);
  }

  runVerifiedLoop(limit) {
    switch (this.cpu.pc) {
      case 0x7fb4: // Foreground dispatcher has finished drawing.
        if (this.display.dirty) this.completeFrame = this.display.takeFrame();
        return this.panelIdle?.advance(this, limit);
      case 0x12e86: // WiFi Setup polls the keys inside its own modal menu loop.
        if (this.wifi && this.display.dirty) this.completeFrame = this.display.takeFrame();
        return false;
      case 0x13570: case 0x1358a:
        return advanceCalibration(this.machine, this.serial, limit);
      case 0x13499: case 0x134b3:
        return advanceQuietWait(this.machine, this.idle, limit);
      case 0xfd16:
        return advanceLcdTransfer(this, quietHorizon(this, limit));
      case 0x14e9b: case 0x14eaa: case 0x14e81: case 0x13d7b: case 0x13d8f:
        return advanceNvmPoll(this, limit);
      case 0x10299: case 0x108a4:
        return advanceAdcPoll(this, limit);
      case 0x10379: case 0x10521: case 0x10443: case 0x7fb9:
        return advanceByteWait(this, limit);
      default:
        return advanceCountedWait(this, limit);
    }
  }

  runBatch(limit, iterations = 256) {
    for (let i = 0; i < iterations && this.cpu.cycles < limit; i++) {
      if (this.verifiedWaitLoops && this.runVerifiedLoop(Math.min(limit, this.nextEdge, this.wifi?.next() ?? Infinity))) {
        this.updateClock();
        this.receiveWifi?.(this.cpu.cycles);
      } else this.step();
    }
  }

  snapshot() {
    const { cycles, steps, pc } = this.cpu;
    const { elapsedTicks, cpuClockHz } = this.machine.systemClock.snapshot(cycles);
    return { cycles, steps, pcWord: pc, clockHz: cpuClockHz, elapsedSeconds: elapsedTicks / TIME_TICKS_PER_SECOND,
      temperature: this.waterAt(cycles), heating: this.kettle.heating, litres: this.kettle.litres,
      frames: this.machine.spicCompleted(), pixelWrites: this.display.writes, wifi: this.wifi?.snapshot() };
  }
}
