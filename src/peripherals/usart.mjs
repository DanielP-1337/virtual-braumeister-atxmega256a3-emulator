// ATxmega256A3 USARTF0, XMEGA A manual section 21.15.4.
export const USARTF0 = Object.freeze({ name: 'USARTF0', base: 0x0ba0, dreVectorWord: 0x00f0 });
export const USARTD0 = Object.freeze({ name: 'USARTD0', base: 0x09a0, dreVectorWord: 0x00b2 });
export const USARTF0_CTRLB = USARTF0.base + 4;
export const USARTF0_DATA = USARTF0.base;
const RXEN = 0x10, TXEN = 0x08, CLK2X = 0x04;
const WRITABLE = RXEN | TXEN | 0x07; // CLK2X, MPCM, TXB8

// Observations identify one accepted write to the holding register.
export function parseDreObservation(input) {
  if (typeof input === 'string' && input.includes(',')) {
    const observations = input.split(',').map(parseDreObservation);
    for (let i = 1; i < observations.length; i++) {
      const previous = observations[i - 1];
      const next = observations[i].queuedAt;
      const lastObservation = previous.emptyFrom ?? previous.observedAt;
      if (next <= previous.queuedAt || next < lastObservation || (next === lastObservation && previous.state === 'busy')) {
        throw new Error('Each queued write must follow the preceding write and its observations');
      }
    }
    return Object.freeze({ observations: Object.freeze(observations) });
  }
  const bounds = typeof input === 'string' && /^([0-9]+):([0-9]+):busy:([0-9]+):empty$/.exec(input);
  if (bounds) {
    const [queuedAt,busyThrough,emptyFrom] = bounds.slice(1).map(Number);
    if (![queuedAt,busyThrough,emptyFrom].every(Number.isSafeInteger) || queuedAt>busyThrough || busyThrough>=emptyFrom) {
      throw new Error('The queued write must precede or coincide with the busy observation, followed by the empty observation');
    }
    return Object.freeze({queuedAt,busyThrough,emptyFrom,state:'transition'});
  }
  const match = typeof input === 'string' && /^([0-9]+):([0-9]+):(busy|empty)$/.exec(input);
  if (!match) throw new Error('Expected a queued clock, an observation clock, and busy or empty');
  const queuedAt = Number(match[1]), observedAt = Number(match[2]);
  if (!Number.isSafeInteger(queuedAt) || !Number.isSafeInteger(observedAt) || observedAt < queuedAt) {
    throw new Error('The observation must occur at or after the queued write');
  }
  return Object.freeze({queuedAt, observedAt, state: match[3]});
}

export class USARTControl {
  constructor({ layout = USARTF0, onAccess = null, frameFormat = null, dreObservation = null,
    frameCycles = null, onTransmit = null } = {}) {
    this.layout = layout;
    this.onAccess = onAccess;
    this.frameFormat = frameFormat;
    this.frameCycles = frameCycles;
    this.onTransmit = onTransmit;
    this.dreObservation = dreObservation;
    this.dreByWrite = dreObservation?.observations
      ? new Map(dreObservation.observations.map(observation => [observation.queuedAt, observation])) : null;
    this.reset();
  }

  reset() {
    this.ctrlb = 0;
    this.transmitBuffer = null;
    this.shiftRegister = null;
    this.frameLoadedAt = null;
    this.frameEnd = null;
    this.transmitComplete = false;
    this.unresolvedQueuedFrame = null;
    this.queuedAt = null;
  }

  get unclockedFrame() {
    return this.frameCycles ? null : this.shiftRegister;
  }

  loadFrame(word, cycle, frame, ctrlb = this.ctrlb) {
    this.shiftRegister = word & ((1 << frame.dataBits) - 1);
    this.frameLoadedAt = cycle;
    if (this.frameCycles) this.frameEnd = cycle + this.frameCycles(frame, Boolean(ctrlb & CLK2X));
  }

  advanceTo(cycle) {
    while (this.frameEnd !== null && this.frameEnd <= cycle) {
      const end = this.frameEnd, sent = this.shiftRegister;
      if (this.transmitBuffer === null) {
        this.shiftRegister = null;
        this.frameLoadedAt = null;
        this.frameEnd = null;
        this.transmitComplete = true;
      } else {
        this.loadFrame(this.transmitBuffer, end, this.frameFormat());
        this.transmitBuffer = null;
      }
      // Keep fractional baud phase between frames. Report the first whole
      // peripheral clock on which the completed character is observable.
      this.onTransmit?.(Math.ceil(end), sent);
    }
  }

  get transmitBufferEmpty() {
    return this.dataRegisterEmptyAt();
  }

  dataRegisterEmptyAt(cycle) {
    if (this.frameCycles) this.advanceTo(cycle);
    if (this.unresolvedQueuedFrame === null) return this.transmitBuffer === null;
    const observation = this.dreByWrite ? this.dreByWrite.get(this.queuedAt) : this.dreObservation;
    if (!observation || observation.queuedAt !== this.queuedAt || !Number.isSafeInteger(cycle) || cycle < this.queuedAt) return null;
    // In between accepted DATA writes a holding register can only go from full to empty.
    if (observation.state === 'transition') {
      if (cycle <= observation.busyThrough) return false;
      if (cycle >= observation.emptyFrom) return true;
      return null;
    }
    if (observation.state === 'busy' && cycle <= observation.observedAt) return false;
    if (observation.state === 'empty' && cycle >= observation.observedAt) return true;
    return null;
  }

  snapshot() {
    return { ctrlb: this.ctrlb, receiverEnabled: Boolean(this.ctrlb & RXEN),
      transmitterEnabled: Boolean(this.ctrlb & TXEN) };
  }

  register(registry, { context = () => ({}), readData = undefined, mapTransmitData = false, mapTransmitQueue = false,
    fault = (message, details) => { throw Object.assign(new Error(message), details); } } = {}) {
    if (this.registered) throw new Error(this.layout.name + ' control already registered');
    if (mapTransmitData && (registry.handlers.has(this.layout.base) || registry.handlers.has(this.layout.base + 4))) {
      throw new Error(this.layout.name + ' transmit register mapping collision');
    }
    registry.map(this.layout.base + 4, {
      read: cycle => this.access('read', this.ctrlb, cycle, context),
      write: (value, cycle) => {
        const empty = this.dataRegisterEmptyAt(cycle);
        const clockChanges = this.frameCycles ? CLK2X : TXEN | CLK2X;
        if (this.shiftRegister !== null && ((this.ctrlb ^ value) & clockChanges)) {
          return this.requireShiftClock(this.layout.base + 4, value, fault);
        }
        if (!empty && (value & TXEN)) {
          if (!this.frameCycles) return this.requireShiftClock(this.layout.base + 4, value, fault);
          if (this.shiftRegister === null) {
            const frame = this.frameFormat();
            if (!frame.dataBits) return this.requireShiftClock(this.layout.base + 4, value, fault);
            this.loadFrame(this.transmitBuffer, cycle, frame, value);
            this.transmitBuffer = null;
          }
        }
        return this.access('write', value, cycle, context);
      },
    });
    if (mapTransmitData) {
      registry.map(this.layout.base, { read: readData, write: (value, cycle) => this.writeData(value, cycle, context, fault, mapTransmitQueue) });
    }
    this.registered = true;
  }

  requireShiftClock(addressByte, value, fault) {
    return fault(this.layout.name + ' needs transmit shift-register timing', {
      classification: 'USART_TX_SHIFT_TIMING', addressByte, accessKind: 'write', attemptedValue: value,
    });
  }

  writeData(value, cycle, context, fault, mapTransmitQueue) {
    const accepted = this.dataRegisterEmptyAt(cycle);
    const before = this.transmitBuffer;
    if (accepted === null) return this.requireShiftClock(this.layout.base, value, fault);
    let loaded = false;
    if (accepted) {
      const word = value | ((this.ctrlb & 1) << 8);
      if (this.ctrlb & TXEN) {
        const frame = this.frameFormat?.();
        if (frame?.mode !== 'asynchronous' || !frame.dataBits || (this.shiftRegister !== null && !mapTransmitQueue)) {
          return this.requireShiftClock(this.layout.base, value, fault);
        }
        if (this.shiftRegister === null) {
          this.loadFrame(word, cycle, frame);
          loaded = true;
        } else if (this.frameCycles) {
          this.transmitBuffer = word;
        } else {
          if (this.unresolvedQueuedFrame !== null) {
            // The previous queued word reached the shifter. Its exact load clock is open.
            this.shiftRegister = this.unresolvedQueuedFrame;
            this.frameLoadedAt = null;
          }
          // DATA was empty in both possible shift states. The store retires in
          // either case; only a later observer needs the first frame's end time.
          this.unresolvedQueuedFrame = word & ((1 << frame.dataBits) - 1);
          this.queuedAt = cycle;
        }
      } else {
        this.transmitBuffer = word;
      }
    }
    this.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...context(), peripheral: this.layout.name,
      register: 'DATA', addressByte: this.layout.base, kind: 'write', cycle, value, completed: true, accepted,
      before: { transmitBuffer: before }, after: { transmitBuffer: this.transmitBuffer },
      ...(loaded ? { loadedFrame: this.shiftRegister } : {}),
      ...(this.unresolvedQueuedFrame === null ? {} : accepted ? { acceptedFrame: this.unresolvedQueuedFrame, holdingEmpty: null } : { holdingEmpty: false }) });
    return value;
  }

  access(kind, value, cycle, context) {
    const before = this.onAccess ? this.snapshot() : null;
    if (kind === 'write') this.ctrlb = value & WRITABLE;
    this.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...context(),
      peripheral: this.layout.name, register: 'CTRLB', addressByte: this.layout.base + 4, kind,
      cycle, value, completed: true, before, after: this.snapshot() });
    return value;
  }
}

export { USARTControl as USARTF0Control };
