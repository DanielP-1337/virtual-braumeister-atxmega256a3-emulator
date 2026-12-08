// Sharp LS013B7DH03 in the watch's rotated mounting. USARTD0 sends the
// command, then a bit-reversed gate address, 16 data bytes and a trailer.
export class WatchDisplay {
  constructor() {
    this.bits = new Uint8Array(128 * 128);
    this.frames = 0;
    this.dirty = true;
  }

  receive(bytes) {
    if (bytes.length < 20 || (bytes.length - 2) % 18 || (bytes[0] & 0xa0) !== 0x80)
      throw new Error('Unsupported Sharp LCD transfer');
    for (let offset = 1; offset < bytes.length - 1; offset += 18) {
      let line = 0;
      for (let bit = 0; bit < 8; bit++) line = (line << 1) | ((bytes[offset] >> bit) & 1);
      if (line < 1 || line > 128) throw new Error('Invalid Sharp LCD line address');
      for (let y = 0; y < 128; y++) {
        this.bits[y * 128 + 128 - line] = (bytes[offset + 1 + (y >> 3)] >> (7 - (y & 7))) & 1;
      }
    }
    this.frames++;
    this.dirty = true;
  }

  takeFrame() {
    if (!this.dirty) return null;
    this.dirty = false;
    const rgba = new Uint8ClampedArray(this.bits.length * 4);
    for (let i = 0; i < this.bits.length; i++) {
      const shade = this.bits[i] ? 220 : 31;
      rgba.fill(shade, 4 * i, 4 * i + 3);
      rgba[4 * i + 3] = 255;
    }
    return rgba;
  }
}
