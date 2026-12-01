// ATxmega256A3 USARTF0.CTRLA, XMEGA A manual section 21.15.3.
import { USARTF0 } from './usart.mjs';
export const USARTF0_CTRLA = 0x0ba3;
export const USARTF0_DRE_VECTOR_WORD = 0x00f0;
const WRITABLE_LEVELS = 0x3f;

export class USARTInterruptControl {
  constructor({ layout = USARTF0, onAccess = null, dataRegisterEmpty = () => true } = {}) {
    this.layout = layout;
    this.onAccess = onAccess;
    this.dataRegisterEmpty = dataRegisterEmpty;
    this.reset();
  }

  reset() {
    this.ctrla = 0;
  }

  get dataRegisterEmptyInterrupt() {
    return this.dataRegisterEmptyRequest();
  }

  dataRegisterEmptyRequest(cycle) {
    const level = this.ctrla & 3;
    // DREIF is set at reset and remains set while the transmit buffer is empty.
    if (!level) return null;
    const empty = this.dataRegisterEmpty(cycle);
    if (empty === false) return null;
    const request = { peripheral: this.layout.name, vectorWord: this.layout.dreVectorWord, level, source: 'dre' };
    if (empty === null) request.uncertainty = {
      classification: 'USART_DRE_SHIFT_TIMING',
      reason: this.layout.name + ' DRE arbitration depends on when the queued character entered the shift register',
    };
    return request;
  }

  snapshot() {
    return {
      ctrla: this.ctrla,
      rxcLevel: (this.ctrla >> 4) & 3,
      txcLevel: (this.ctrla >> 2) & 3,
      dreLevel: this.ctrla & 3,
    };
  }

  register(registry, { context = () => ({}) } = {}) {
    if (this.registered) throw new Error(this.layout.name + ' interrupt control already registered');
    const access = (kind, value, cycle) => {
      const before = this.onAccess ? this.snapshot() : null;
      // Selecting a level configures the source. Its interrupt flag belongs to STATUS.
      if (kind === 'write') this.ctrla = value & WRITABLE_LEVELS;
      this.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...context(),
        peripheral: this.layout.name, register: 'CTRLA', addressByte: this.layout.base + 3, kind, cycle, value,
        completed: true, before, after: this.snapshot() });
      return value;
    };
    registry.map(this.layout.base + 3, {
      read: cycle => access('read', this.ctrla, cycle),
      write: (value, cycle) => access('write', value, cycle),
    });
    this.registered = true;
  }
}

export { USARTInterruptControl as USARTF0InterruptControl };
