// ATxmega256A3 USARTF0, XMEGA A manual section 21.15.4.
export const USARTF0_CTRLB = 0x0ba4;
export const USARTF0_DATA = 0x0ba0;
const RXEN = 0x10, TXEN = 0x08;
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

export class USARTF0Control {
  constructor({ onAccess = null, frameFormat = null, dreObservation = null } = {}) {
    this.onAccess = onAccess;
    this.frameFormat = frameFormat;
    this.dreObservation = dreObservation;
    this.dreByWrite = dreObservation?.observations
      ? new Map(dreObservation.observations.map(observation => [observation.queuedAt, observation])) : null;
    this.reset();
  }

  reset() {
    this.ctrlb = 0;
    this.transmitBuffer = null;
    this.unclockedFrame = null;
    this.frameLoadedAt = null;
    this.unresolvedQueuedFrame = null;
    this.queuedAt = null;
  }

  get transmitBufferEmpty() {
    return this.dataRegisterEmptyAt();
  }

  dataRegisterEmptyAt(cycle) {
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

  register(registry, { context = () => ({}), mapTransmitData = false, mapTransmitQueue = false,
    fault = (message, details) => { throw Object.assign(new Error(message), details); } } = {}) {
    if (this.registered) throw new Error('USARTF0 control already registered');
    if (mapTransmitData && (registry.handlers.has(USARTF0_DATA) || registry.handlers.has(USARTF0_CTRLB))) {
      throw new Error('USARTF0 transmit register mapping collision');
    }
    registry.map(USARTF0_CTRLB, {
      read: cycle => this.access('read', this.ctrlb, cycle, context),
      write: (value, cycle) => {
        if (!this.dataRegisterEmptyAt(cycle) && (value & TXEN)) return this.requireShiftClock(USARTF0_CTRLB, value, fault);
        if (this.unclockedFrame !== null && ((this.ctrlb ^ value) & (TXEN | 4))) {
          return this.requireShiftClock(USARTF0_CTRLB, value, fault);
        }
        return this.access('write', value, cycle, context);
      },
    });
    if (mapTransmitData) {
      registry.map(USARTF0_DATA, { write: (value, cycle) => this.writeData(value, cycle, context, fault, mapTransmitQueue) });
    }
    this.registered = true;
  }

  requireShiftClock(addressByte, value, fault) {
    return fault('USARTF0 needs transmit shift-register timing', {
      classification: 'USART_TX_SHIFT_TIMING', addressByte, accessKind: 'write', attemptedValue: value,
    });
  }

  writeData(value, cycle, context, fault, mapTransmitQueue) {
    const before = this.transmitBuffer, accepted = this.dataRegisterEmptyAt(cycle);
    if (accepted === null) return this.requireShiftClock(USARTF0_DATA, value, fault);
    let loaded = false;
    if (accepted) {
      const word = value | ((this.ctrlb & 1) << 8);
      if (this.ctrlb & TXEN) {
        const frame = this.frameFormat?.();
        if (frame?.mode !== 'asynchronous' || !frame.dataBits || (this.unclockedFrame !== null && !mapTransmitQueue)) {
          return this.requireShiftClock(USARTF0_DATA, value, fault);
        }
        const character = word & ((1 << frame.dataBits) - 1);
        if (this.unclockedFrame === null) {
          this.unclockedFrame = character;
          this.frameLoadedAt = cycle;
          loaded = true;
        } else {
          if (this.unresolvedQueuedFrame !== null) {
            // The previous queued word reached the shifter. Its exact load clock is open.
            this.unclockedFrame = this.unresolvedQueuedFrame;
            this.frameLoadedAt = null;
          }
          // DATA was empty in both possible shift states. The store retires in
          // either case; only a later observer needs the first frame's end time.
          this.unresolvedQueuedFrame = character;
          this.queuedAt = cycle;
        }
      } else {
        this.transmitBuffer = word;
      }
    }
    this.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...context(), peripheral: 'USARTF0',
      register: 'DATA', addressByte: USARTF0_DATA, kind: 'write', cycle, value, completed: true, accepted,
      before: { transmitBuffer: before }, after: { transmitBuffer: this.transmitBuffer },
      ...(loaded ? { loadedFrame: this.unclockedFrame } : {}),
      ...(this.unresolvedQueuedFrame === null ? {} : accepted ? { acceptedFrame: this.unresolvedQueuedFrame, holdingEmpty: null } : { holdingEmpty: false }) });
    return value;
  }

  access(kind, value, cycle, context) {
    const before = this.onAccess ? this.snapshot() : null;
    if (kind === 'write') this.ctrlb = value & WRITABLE;
    this.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...context(),
      peripheral: 'USARTF0', register: 'CTRLB', addressByte: USARTF0_CTRLB, kind,
      cycle, value, completed: true, before, after: this.snapshot() });
    return value;
  }
}
