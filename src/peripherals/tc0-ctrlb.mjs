// TC0 control accounts for clock edges through the MMIO completion cycle in the previously selected mode.
import { timerRegisterMappers } from './timer-registers.mjs';
import { TimerWaveformControl } from './timer-waveform.mjs';

export class TC0WaveformControl extends TimerWaveformControl {
  constructor(peripheral, { clock, onAccess = null }) {
    if (peripheral !== 'TCC0' && peripheral !== 'TCD0') throw new RangeError('Unsupported TC0 instance');
    super(peripheral);
    this.clock = clock;
    this.onAccess = onAccess;
  }

  reset() {
    super.reset();
    this.compareOutput = 0;
  }

  register(registry, { context = () => ({}), fault = (reason, details) => {
    throw Object.assign(new Error(reason), details);
  }, mapCompareOutput = false } = {}) {
    const counter = this.clock.counter, peripheral = this.peripheral;
    const addressByte = counter.base + 1;
    if (mapCompareOutput && (peripheral !== 'TCD0' || registry.handlers.has(counter.base + 2))) {
      throw new Error('Compare output control needs a free TCD0.CTRLC register');
    }
    if (counter.peripheral !== peripheral || this.clock.peripheral !== peripheral || counter.clock !== this.clock ||
        counter.registry !== registry || this.clock.waveform || registry.handlers.has(addressByte)) {
      throw new Error(peripheral + ' waveform control requires its registered clock and a free CTRLB handler');
    }
    const { mapByte } = timerRegisterMappers(this, registry, [addressByte], {
      context, fault, beforeAccess: (_address, _kind, cycle) => this.clock.advanceTo(cycle),
    });
    this.mapControl(counter.base, mapByte, this.onAccess);
    if (mapCompareOutput) {
      const outputAddress = counter.base + 2;
      const access = (kind, value, cycle) => {
        const before = this.compareOutput;
        const issue = this.clock.ctrla ? 'TCD0_COMPARE_OUTPUT_RUNNING'
          : kind === 'read' && before === null ? 'TCD0_COMPARE_OUTPUT_UNKNOWN' : null;
        if (!issue) {
          this.clock.advanceTo(cycle);
          if (kind === 'write') this.compareOutput = value & 15;
          else value = this.compareOutput;
        }
        this.onAccess?.({ origin: 'peripheral-model', eventType: 'timer-access', ...context(),
          peripheral, register: 'CTRLC', addressByte: outputAddress, kind, value, cycle, completed: !issue,
          before: { compareOutput: before }, after: { compareOutput: this.compareOutput },
          ...(issue ? { classification: issue } : {}) });
        if (issue) return fault(issue === 'TCD0_COMPARE_OUTPUT_RUNNING'
          ? 'Direct TCD0 compare-output access requires a stopped timer'
          : 'TCD0 compare-output levels after PWM edges are unresolved',
        { classification: issue, addressByte: outputAddress, accessKind: kind, attemptedValue: value });
        return value;
      };
      registry.map(outputAddress, { read: cycle => access('read', null, cycle),
        write: (value, cycle) => access('write', value, cycle) });
    }
    this.clock.waveform = this;
  }
}
