// ATxmega256A3 USARTF0 baud rate register B, XMEGA A manual section 21.15.7.
import { USARTF0 } from './usart.mjs';
export const USARTF0_BAUDCTRLB = 0x0ba7;

export class USARTBaudHighControl {
  constructor({ layout = USARTF0, low, onAccess = null }) {
    this.layout = layout;
    this.low = low;
    this.onAccess = onAccess;
    this.reset();
  }

  reset() { this.baudctrlb = 0; }

  snapshot() {
    const bselHigh = this.baudctrlb & 0x0f;
    const scale = this.baudctrlb >>> 4;
    // This is the programmed register pair. BAUDCTRLA triggers a prescaler update.
    return { baudctrlb: this.baudctrlb, bselHigh, bscale: scale < 8 ? scale : scale - 16,
      bsel: (bselHigh << 8) | this.low.snapshot().bselLow };
  }

  register(registry, { context = () => ({}), fault = (message, details) => {
    throw Object.assign(new Error(message), details);
  } } = {}) {
    if (this.registered) throw new Error(this.layout.name + ' high baud control already registered');
    const access = (kind, value, cycle) => {
      const before = this.onAccess ? this.snapshot() : null;
      const reserved = kind === 'write' && (value >>> 4) === 8;
      if (kind === 'write' && !reserved) this.baudctrlb = value;
      this.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...context(),
        peripheral: this.layout.name, register: 'BAUDCTRLB', addressByte: this.layout.base + 7, kind,
        cycle, value, completed: !reserved, ...(reserved ? { classification: 'USART_RESERVED_BSCALE' } : {}),
        before, after: this.snapshot() });
      if (reserved) return fault('Reserved ' + this.layout.name + ' BSCALE encoding (0x8)', {
        classification: 'USART_RESERVED_BSCALE', accessKind: kind, addressByte: this.layout.base + 7, attemptedValue: value,
      });
      return value;
    };
    registry.map(this.layout.base + 7, {
      read: cycle => access('read', this.baudctrlb, cycle),
      write: (value, cycle) => access('write', value, cycle),
    });
    this.registered = true;
  }
}

export { USARTBaudHighControl as USARTF0BaudHighControl };
