import { RESET_CLOCK_HZ, TimerBoard } from '../../src/timer-board.mjs';
import { BlueFoxCamera } from './camera.mjs';

const interactive = { trace: false, recordFetch: false };

// PC0 requests a picture from a virtual host. PC1 flags the new 8-bit
// result on PA. PB presents the threshold latched by that same request.
// Decisions come exclusively from the program driving PORTD.
export class BlueFoxBoard extends TimerBoard {
  constructor(image, { camera = new BlueFoxCamera() } = {}) {
    super(image);
    this.camera = camera;
    camera.reset();
    this.reports = this.timeouts = 0;
    this.report = null;
    this.onPinChange = (cycle, drive) => {
      if (drive === 1) camera.trigger(cycle);
    };
    this.gpio.inputSampleAt = (port, cycle) => this.input(port, cycle);
    this.gpio.outputChanged = { D: (_offset, cycle) => this.observeReport(cycle) };
    this.valid = false;
  }

  input(port, cycle) {
    if (!['A', 'B', 'C', 'D'].includes(port)) return undefined;
    const camera = this.camera;
    if (camera.pending && cycle >= camera.pending.readyAt) camera.advance(cycle);
    let pins = 0;
    if (port === 'A' && camera.ready) pins = camera.last.mean;
    if (port === 'B') pins = camera.threshold;
    if (port === 'C') pins = camera.ready ? 2 : 0;
    const dir = this.gpio.port(port).dir;
    for (let bit = 0; bit < 8; bit++) {
      if (!(dir & (1 << bit))) continue;
      const { drive } = this.gpio.drive(port, bit);
      if (drive !== null) pins = (pins & ~(1 << bit)) | (drive << bit);
    }
    return pins;
  }

  observeReport(cycle) {
    const valid = this.gpio.drive('D', 2).drive === 1;
    if (valid && !this.valid) {
      const { ready, last, triggeredAt, threshold, triggers } = this.camera;
      const pass = this.gpio.drive('D', 0).drive;
      const timeout = this.gpio.drive('D', 1).drive;
      if (timeout === 1) this.timeouts++;
      this.report = { id: ++this.reports, trigger: triggers, pass, timeout, threshold,
        mean: ready ? last.mean : null, frame: ready ? last.id : null,
        elapsedUs: triggeredAt === null ? null : (cycle - triggeredAt) * 1e6 / RESET_CLOCK_HZ };
    }
    this.valid = valid;
  }

  step(options = interactive) {
    const event = super.step(options);
    if (this.camera.pending && this.cpu.cycles >= this.camera.pending.readyAt) this.camera.advance(this.cpu.cycles);
    return event;
  }

  // The demo spends most of its time in "idle: rjmp idle". Account for
  // complete two-clock jumps up to (never across) the next timer TOP. Keep
  // interrupt entry, polling and all actual port accesses in the interpreter.
  runDemoBatch(limit, stopAfterTrigger = null) {
    const { cpu, counter, clock, usartd0 } = this;
    if (cpu.currentOpcode === 0xcfff && !this.camera.pending &&
        !usartd0.interrupts.ctrla && usartd0.control.frameEnd === null) {
      const { divider } = clock.snapshot(cpu.cycles);
      if (divider && !clock.interruptControl.overflowFlag && counter.cnt < counter.per) {
        const untilTop = (counter.per - counter.cnt) * divider - cpu.cycles % divider;
        const jumps = Math.floor(Math.min(limit - cpu.cycles, untilTop) / 2);
        if (jumps > 0) {
          cpu.advanceCycles(jumps * 2);
          cpu.steps += jumps;
          return;
        }
      }
    }
    for (let i = 0; i < 256 && cpu.cycles < limit; i++) {
      this.step();
      if (stopAfterTrigger !== null && this.report?.trigger >= stopAfterTrigger) break;
    }
  }

  snapshot() {
    return { ...super.snapshot(), camera: this.camera.snapshot(), report: this.report, timeouts: this.timeouts };
  }
}
