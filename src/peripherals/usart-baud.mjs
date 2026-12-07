// ATxmega256A3 USARTF0 baud rate register A, XMEGA A manual section 21.15.6.
import { USARTF0 } from './usart.mjs';
export const USARTF0_BAUDCTRLA = 0x0ba6;

export class USARTBaudControl {
  constructor({ layout = USARTF0, onAccess = null, onWrite = null } = {}) {
    this.layout = layout;
    this.onAccess = onAccess;
    this.onWrite = onWrite;
    this.reset();
  }

  reset() { this.baudctrla = 0; }

  snapshot() { return { baudctrla: this.baudctrla, bselLow: this.baudctrla }; }

  register(registry, { context = () => ({}) } = {}) {
    if (this.registered) throw new Error(this.layout.name + ' baud control already registered');
    const access = (kind, value, cycle) => {
      const before = this.onAccess ? this.snapshot() : null;
      if (kind === 'write') {
        this.baudctrla = value;
        this.onWrite?.(cycle);
      }
      this.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...context(),
        peripheral: this.layout.name, register: 'BAUDCTRLA', addressByte: this.layout.base + 6,
        kind, cycle, value, completed: true, before, after: this.snapshot() });
      return value;
    };
    registry.map(this.layout.base + 6, {
      read: cycle => access('read', this.baudctrla, cycle),
      write: (value, cycle) => access('write', value, cycle),
    });
    this.registered = true;
  }
}

export { USARTBaudControl as USARTF0BaudControl };
