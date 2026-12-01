// ATxmega256A3 DACB control, status and channel-zero data. XMEGA A manual, sections 3.11 and 26.10.
const CTRLA = { register: 'CTRLA', addressByte: 0x0320, mask: 0x1f };
const CTRLB = { register: 'CTRLB', addressByte: 0x0321, mask: 0x63 };
const CTRLC = { register: 'CTRLC', addressByte: 0x0322, mask: 0x19 };
const STATUS = { register: 'STATUS', addressByte: 0x0325 };
const CH0DATAL = { register: 'CH0DATAL', addressByte: 0x0338 };
const CH0DATAH = { register: 'CH0DATAH', addressByte: 0x0339 };

export class DACBControl {
  constructor({ onAccess = null } = {}) {
    this.onAccess = onAccess;
    this.reset();
  }

  reset() {
    this.ctrla = 0;
    this.ctrlb = 0;
    this.ctrlc = 0;
    this.temp = 0;
    this.ch0Data = 0;
    this.ch0PendingAt = null;
    this.ch0LastStart = null;
  }

  snapshot() {
    return { ctrla: this.ctrla, ctrlb: this.ctrlb, ctrlc: this.ctrlc };
  }

  get status() {
    if (!(this.ctrla & 1)) return 0;
    // CHSEL enables either channel zero alone or both sample-and-hold channels.
    return (this.ctrlb & 0x40 ? 2 : 0) | (this.ch0PendingAt === null ? 1 : 0);
  }

  dataSnapshot() {
    return { status: this.status, temp: this.temp, ch0Data: this.ch0Data,
      ch0Pending: this.ch0PendingAt !== null, ch0LastStart: this.ch0LastStart };
  }

  #startAutomaticConversion(cycle) {
    if (this.ch0PendingAt === null || !(this.ctrla & 1) || (this.ctrlb & 1)) return;
    // TIMCTRL is at reset on this modeled path: one clkPER between conversion starts.
    const earliest = this.ch0LastStart === null ? this.ch0PendingAt : Math.max(this.ch0PendingAt, this.ch0LastStart + 1);
    if (earliest <= cycle) {
      this.ch0LastStart = earliest;
      this.ch0PendingAt = null;
    }
  }

  register(registry, { mapCtrla = true, mapCtrlb = true, mapCtrlc = true,
    mapStatus = mapCtrla, mapCh0DataLow = mapStatus, mapCh0DataHigh = mapCh0DataLow, context = () => ({}), fault = (message, details) => {
    throw Object.assign(new Error(message), details);
  } } = {}) {
    const registers = [];
    if (mapCtrla) registers.push(CTRLA);
    if (mapCtrlb) registers.push(CTRLB);
    if (mapCtrlc) registers.push(CTRLC);
    const dataRegisters = [];
    if (mapStatus) dataRegisters.push({ ...STATUS, read: () => this.status });
    if (mapCh0DataLow) dataRegisters.push({ ...CH0DATAL,
      read: () => {
        const word = this.ctrlc & 1 ? this.ch0Data << 4 : this.ch0Data;
        this.temp = word >>> 8;
        return word & 0xff;
      },
      write: value => { this.temp = value; },
    });
    if (mapCh0DataHigh) dataRegisters.push({ ...CH0DATAH,
      read: () => this.temp,
      write: (value, cycle) => {
        const word = (value << 8) | this.temp;
        this.ch0Data = this.ctrlc & 1 ? word >>> 4 : word & 0x0fff;
        this.ch0PendingAt = cycle;
        this.#startAutomaticConversion(cycle);
      },
    });
    if (this.registered || [...registers, ...dataRegisters].some(({ addressByte }) => registry.handlers.has(addressByte))) {
      throw new Error('DACB MMIO registration collision');
    }
    for (const { register, addressByte, mask } of registers) {
      const key = register.toLowerCase();
      const access = (kind, value, cycle) => {
        this.#startAutomaticConversion(cycle);
        const before = this.onAccess ? this.snapshot() : null;
        // CHSEL 01 and 11 are reserved.
        const reservedChannel = kind === 'write' && register === 'CTRLB' && (value & 0x20) !== 0;
        if (kind === 'write' && !reservedChannel) {
          this[key] = value & mask;
          if (this.ch0PendingAt !== null && (this.ctrla & 1) && !(this.ctrlb & 1)) {
            this.ch0PendingAt = cycle;
            this.#startAutomaticConversion(cycle);
          }
        }
        this.onAccess?.({ origin: 'peripheral-model', eventType: 'dac-access', ...context(),
          peripheral: 'DACB', register, addressByte, kind, cycle, value,
          completed: !reservedChannel, before, after: this.snapshot() });
        if (reservedChannel) {
          return fault('Reserved DACB.CTRLB channel selection', { classification: 'DACB_RESERVED_CHSEL',
            addressByte, accessKind: kind, attemptedValue: value });
        }
        return value;
      };
      registry.map(addressByte, {
        read: cycle => access('read', this[key], cycle),
        write: (value, cycle) => access('write', value, cycle),
      });
    }
    for (const { register, addressByte, read, write } of dataRegisters) {
      const access = (kind, byte, cycle) => {
        this.#startAutomaticConversion(cycle);
        const before = this.onAccess ? this.dataSnapshot() : null;
        if (kind === 'read') byte = read(cycle);
        else write(byte, cycle);
        this.onAccess?.({ origin: 'peripheral-model', eventType: 'dac-access', ...context(),
          peripheral: 'DACB', register, addressByte, kind, cycle, value: byte, completed: true,
          before, after: this.dataSnapshot() });
        return byte;
      };
      const handler = { read: cycle => access('read', undefined, cycle) };
      if (write) handler.write = (byte, cycle) => access('write', byte, cycle);
      registry.map(addressByte, handler);
    }
    this.registered = true;
  }
}
