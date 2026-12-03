import { XmegaCPU } from './xmega.mjs';
import { GPIOController, PORT_BASES } from './peripherals/gpio.mjs';
import { PMIC } from './peripherals/pmic.mjs';
import { TCC0Clock } from './peripherals/tcc0-clock.mjs';
import { TCC0Counter } from './peripherals/tcc0-counter.mjs';
import { TCC0WaveformControl } from './peripherals/tcc0-ctrlb.mjs';
import { TCC0InterruptControl } from './peripherals/tcc0-intctrla.mjs';

export const RESET_CLOCK_HZ = 2_000_000;
const interactive = { trace: false };

// Standalone A3 with its reset clock, GPIO banks, TCC0 and PMIC. Observers
// receive the pin drive after the instruction that changed it has retired.
export class TimerBoard {
  constructor(image, { onPinChange = null } = {}) {
    this.cpu = new XmegaCPU(image, { directLoadTiming: 'avrxm' });
    const { bus } = this.cpu;
    const wiring = { fault: (reason, details) => this.cpu.fault(reason, details) };
    this.counter = new TCC0Counter();
    this.clock = new TCC0Clock({ counter: this.counter });
    const waveform = new TCC0WaveformControl({ clock: this.clock });
    const interrupts = new TCC0InterruptControl({ clock: this.clock });
    this.counter.register(bus.mmio, { ...wiring, mapPeriod: true });
    this.clock.register(bus.mmio, wiring);
    waveform.register(bus.mmio, wiring);
    interrupts.register(bus.mmio);
    this.overflows = 0;
    bus.attachPMIC(new PMIC({
      sources: [cycle => interrupts.request(cycle)],
      onAcknowledge: (request, cycle) => {
        interrupts.acknowledge(request, cycle);
        this.overflows++;
      },
    }));
    this.gpio = new GPIOController();
    this.gpio.register(bus.mmio, wiring);
    this.onPinChange = onPinChange;
    this.pin = this.gpio.drive('C', 0).drive;
  }

  step(options = interactive) {
    const event = this.cpu.step(options);
    // The core records bus accesses in order. A GPIO store follows the fetches.
    const port = PORT_BASES.C;
    const access = this.cpu.accesses.at(-1);
    if (access?.kind === 'write' && access.addressByte >= port && access.addressByte <= port + 0x10) {
      const drive = this.gpio.drive('C', 0).drive;
      if (drive !== this.pin) {
        this.pin = drive;
        this.onPinChange?.(this.cpu.cycles, drive);
      }
    }
    return event;
  }

  snapshot() {
    const { cycles, steps, pc } = this.cpu;
    const { divider } = this.clock.snapshot(cycles);
    return { cycles, steps, pcWord: pc, pin: this.pin, overflows: this.overflows,
      counter: this.counter.cnt, period: this.counter.per, divider };
  }
}
