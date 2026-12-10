export const LCD_WIDTH = 320;
export const LCD_HEIGHT = 240;

// Logical LCD wiring from the cold-start SPI decoder. PC4 selects the LCD
// (active low), PC3 selects data. Each SPIC pixel occupies three bytes.
export class BrewDisplay {
  constructor() {
    this.rgba = new Uint8ClampedArray(LCD_WIDTH * LCD_HEIGHT * 4);
    this.registers = new Uint16Array(256);
    this.mode = -1;
    this.command = -1;
    this.partial = 0;
    this.length = 0;
    this.writes = 0;
    this.dirty = true;
  }

  transfer(control, byte) {
    const mode = control & 0x18;
    if (mode !== this.mode) {
      this.mode = mode;
      this.partial = 0;
      this.length = 0;
    }
    if (mode & 0x10) {
      this.command = -1;
      return;
    }
    this.partial = (this.partial << 8) | byte;
    this.length++;
    if (mode === 0) {
      if (this.length < 2) return;
      this.command = this.partial;
    } else if (this.command === 0x22) {
      if (this.length < 3) return;
      this.pixel(this.partial);
    } else {
      if (this.length < 2) return;
      if (this.command >= 0 && this.command < 256) this.registers[this.command] = this.partial;
    }
    this.partial = 0;
    this.length = 0;
  }

  pixel(rgb) {
    const r = this.registers;
    const x = r[0x4e], y = r[0x4f];
    const left = r[0x45], right = r[0x46], top = r[0x44] & 255, bottom = r[0x44] >>> 8;
    // Clip excess pixels in the uniform full-screen clear at power-on.
    if (left > x || x > right || right >= LCD_WIDTH || top > y || y > bottom || bottom >= LCD_HEIGHT) return;
    const p = 4 * (y * LCD_WIDTH + x);
    // Driver Output Control (R01h), bit 11 selects BGR for writes to display RAM.
    const bgr = (r[0x01] & 0x0800) !== 0;
    const first = rgb >>> 16, green = (rgb >>> 8) & 255, last = rgb & 255;
    const red = bgr ? last : first, blue = bgr ? first : last;
    if (this.rgba[p] !== red || this.rgba[p + 1] !== green || this.rgba[p + 2] !== blue || this.rgba[p + 3] !== 255) {
      this.rgba.set([red, green, blue, 255], p);
      this.dirty = true;
    }
    this.writes++;
    r[0x4e] = x === right ? left : x + 1;
    if (x === right) r[0x4f] = y + 1;
  }

  takeFrame() {
    if (!this.dirty) return null;
    this.dirty = false;
    return this.rgba.slice();
  }
}
