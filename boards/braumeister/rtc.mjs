// The menu uses the MCP79412 clock/SRAM at 0x6f and the separate EEPROM at
// 0x57. Fixed synthetic power-on inputs include a locally administered EUI-64.
// The model keeps its calendar fixed for repeatable menu runs.
export class MenuRtc {
  constructor() {
    this.rtc = new Uint8Array(0x60);
    // 15 January 2026, 12:00:00 in 24-hour mode. Oscillator and battery enabled.
    this.rtc.set([0x80, 0x00, 0x12, 0x2d, 0x15, 0x01, 0x26, 0]);
    this.eeprom = new Uint8Array(256).fill(0xff);
    this.eeprom.set([0x02, 0, 0, 0, 0, 0, 0, 1], 0xf0);
    this.pointer = { 0x6f: 0, 0x57: 0 };
  }

  respond({ action, address, index }) {
    const memory = address === 0x6f ? this.rtc : address === 0x57 ? this.eeprom : null;
    if (action === 'address') return memory !== null;
    if (!memory) return;
    const offset = this.pointer[address];
    if (action === 'read') return memory[offset];
    if (action === 'write') return index === 0 || (address === 0x6f && offset < memory.length);
  }

  // Commit only wire events. A speculative read/ACK query must not consume
  // the register pointer or write a byte before the master clocks it through.
  onTransfer = ({ action, ack, address, index, value }) => {
    if (action === 'write' && ack) {
      if (index === 0) { this.pointer[address] = value; return; }
      if (address === 0x6f) this.rtc[this.pointer[address]] = value;
    } else if (action !== 'read') return;
    this.pointer[address] = (this.pointer[address] + 1) & 255;
  };
}
