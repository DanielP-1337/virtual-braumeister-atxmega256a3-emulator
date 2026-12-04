// The menu uses the MCP79412 clock/SRAM at 0x6f and the separate EEPROM at
// 0x57. Fixed synthetic power-on inputs include a locally administered EUI-64.
export class MenuRtc {
  constructor(elapsed = () => 0, eui = Uint8Array.of(2, 0, 0, 0, 0, 0, 0, 1)) {
    this.elapsed = elapsed;
    this.lastSecond = 0;
    this.rtc = new Uint8Array(0x60);
    // 15 January 2026, 12:00:00 in 24-hour mode. Oscillator and battery enabled.
    this.rtc.set([0x80, 0x00, 0x12, 0x2d, 0x15, 0x01, 0x26, 0xc0]);
    this.eeprom = new Uint8Array(256).fill(0xff);
    if (!(eui instanceof Uint8Array) || eui.length !== 8) throw new RangeError('Expected an eight-byte virtual EUI');
    this.eeprom.set(eui, 0xf0);
    this.pointer = { 0x6f: 0, 0x57: 0 };
  }

  sync() {
    const now = Math.floor(this.elapsed()), delta = now - this.lastSecond;
    if (delta <= 0) return;
    this.lastSecond = now;
    const r = this.rtc;
    if (!(r[0] & 0x80)) return;
    const dec = b => (b >> 4) * 10 + (b & 15);
    const bcd = n => ((Math.floor(n / 10) << 4) | n % 10);
    const hours12 = r[2] & 0x40;
    const hours = hours12 ? dec(r[2] & 0x1f) % 12 + (r[2] & 0x20 ? 12 : 0) : dec(r[2] & 0x3f);
    const date = new Date(Date.UTC(2000 + dec(r[6]), dec(r[5] & 0x1f) - 1, dec(r[4] & 0x3f),
      hours, dec(r[1] & 0x7f), dec(r[0] & 0x7f) + delta));
    const h = date.getUTCHours();
    r[0] = 0x80 | bcd(date.getUTCSeconds());
    r[1] = bcd(date.getUTCMinutes());
    r[2] = hours12 ? 0x40 | (h >= 12 ? 0x20 : 0) | bcd(h % 12 || 12) : bcd(h);
    r[3] = (r[3] & 0xf8) | (date.getUTCDay() + 1);
    r[4] = bcd(date.getUTCDate());
    r[5] = bcd(date.getUTCMonth() + 1) | (date.getUTCFullYear() % 4 === 0 ? 0x20 : 0);
    r[6] = bcd(date.getUTCFullYear() % 100);
  }

  respond({ action, address, index }) {
    const memory = address === 0x6f ? this.rtc : address === 0x57 ? this.eeprom : null;
    if (action === 'address') return memory !== null;
    if (!memory) return;
    const offset = this.pointer[address];
    if (action === 'read') {
      if (address === 0x6f && offset < 7) this.sync();
      return memory[offset];
    }
    if (action === 'write') return index === 0 || (address === 0x6f && offset < memory.length);
  }

  // Commit only wire events. A speculative read/ACK query must not consume
  // the register pointer or write a byte before the master clocks it through.
  onTransfer = ({ action, ack, address, index, value }) => {
    if (action === 'write' && ack) {
      if (index === 0) { this.pointer[address] = value; return; }
      if (address === 0x6f) { this.sync(); this.rtc[this.pointer[address]] = value; }
    } else if (action !== 'read') return;
    this.pointer[address] = (this.pointer[address] + 1) & 255;
  };
}
