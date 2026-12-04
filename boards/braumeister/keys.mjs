// The original debounce routine reads PORTF several times per interrupt. An
// ordinary click supplies a full high pulse followed by a low release interval.
export class PanelKeys {
  constructor() {
    this.queue = [];
    this.position = 0;
  }

  press(pin) {
    if (!Number.isInteger(pin) || pin < 4 || pin > 7 || this.queue.length >= 8) return false;
    this.queue.push(pin);
    return true;
  }

  sample() {
    if (!this.queue.length) return 0;
    const mask = this.position >= 8 && this.position < 52 ? 1 << this.queue[0] : 0;
    if (++this.position === 144) {
      this.position = 0;
      this.queue.shift();
    }
    return mask;
  }
}
