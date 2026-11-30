// ATxmega256A3 USARTF0, XMEGA A manual section 21.15.4.
export const USARTF0_CTRLB = 0x0ba4;
export const USARTF0_DATA = 0x0ba0;
const RXEN = 0x10, TXEN = 0x08;
const WRITABLE = RXEN | TXEN | 0x07; // CLK2X, MPCM, TXB8

export class USARTF0Control {
  constructor({ onAccess = null, frameFormat = null } = {}) {
    this.onAccess = onAccess;
    this.frameFormat = frameFormat;
    this.reset();
  }

  reset() {
    this.ctrlb = 0;
    this.transmitBuffer = null;
    this.unclockedFrame = null;
    this.frameLoadedAt = null;
  }

  get transmitBufferEmpty() { return this.transmitBuffer === null; }

  snapshot() {
    return { ctrlb: this.ctrlb, receiverEnabled: Boolean(this.ctrlb & RXEN),
      transmitterEnabled: Boolean(this.ctrlb & TXEN) };
  }

  register(registry, { context = () => ({}), mapTransmitData = false,
    fault = (message, details) => { throw Object.assign(new Error(message), details); } } = {}) {
    if (this.registered) throw new Error('USARTF0 control already registered');
    if (mapTransmitData && (registry.handlers.has(USARTF0_DATA) || registry.handlers.has(USARTF0_CTRLB))) {
      throw new Error('USARTF0 transmit register mapping collision');
    }
    registry.map(USARTF0_CTRLB, {
      read: cycle => this.access('read', this.ctrlb, cycle, context),
      write: (value, cycle) => {
        if (!this.transmitBufferEmpty && (value & TXEN)) return this.requireShiftClock(USARTF0_CTRLB, value, fault);
        if (this.unclockedFrame !== null && ((this.ctrlb ^ value) & (TXEN | 4))) {
          return this.requireShiftClock(USARTF0_CTRLB, value, fault);
        }
        return this.access('write', value, cycle, context);
      },
    });
    if (mapTransmitData) {
      registry.map(USARTF0_DATA, { write: (value, cycle) => this.writeData(value, cycle, context, fault) });
    }
    this.registered = true;
  }

  requireShiftClock(addressByte, value, fault) {
    return fault('USARTF0 needs transmit shift-register timing', {
      classification: 'USART_TX_SHIFT_TIMING', addressByte, accessKind: 'write', attemptedValue: value,
    });
  }

  writeData(value, cycle, context, fault) {
    const before = this.transmitBuffer, accepted = this.transmitBufferEmpty;
    let loaded = false;
    if (accepted) {
      const word = value | ((this.ctrlb & 1) << 8);
      if (this.ctrlb & TXEN) {
        const frame = this.frameFormat?.();
        if (this.unclockedFrame !== null || frame?.mode !== 'asynchronous' || !frame.dataBits) {
          return this.requireShiftClock(USARTF0_DATA, value, fault);
        }
        // Section 21.6.1: an idle, enabled shifter loads the character.
        // DRE describes the holding buffer. No wire edge or TXC time is asserted here.
        this.unclockedFrame = word & ((1 << frame.dataBits) - 1);
        this.frameLoadedAt = cycle;
        loaded = true;
      } else {
        this.transmitBuffer = word;
      }
    }
    this.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...context(), peripheral: 'USARTF0',
      register: 'DATA', addressByte: USARTF0_DATA, kind: 'write', cycle, value, completed: true, accepted,
      before: { transmitBuffer: before }, after: { transmitBuffer: this.transmitBuffer },
      ...(loaded ? { loadedFrame: this.unclockedFrame } : {}) });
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
