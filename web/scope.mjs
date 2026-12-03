import { RESET_CLOCK_HZ } from '../src/timer-board.mjs';

export const WINDOW_CYCLES = 2 * RESET_CLOCK_HZ;

// Keep a bounded set of real edges, including high impedance (null). For a fast
// signal, the plot starts at the oldest known edge instead of inventing history.
export class PinTrace {
  constructor(capacity = 512) {
    this.points = new Array(capacity);
    this.next = 0;
    this.length = 0;
    this.record(0, null);
  }

  record(cycle, level) {
    this.points[this.next] = { cycle, level };
    this.next = (this.next + 1) % this.points.length;
    this.length = Math.min(this.points.length, this.length + 1);
  }

  window(end) {
    const start = end - WINDOW_CYCLES;
    const result = [];
    for (let i = this.length; i > 0; i--) {
      const point = this.points[(this.next - i + this.points.length) % this.points.length];
      if (point.cycle <= start) result.length = 0;
      result.push(point);
    }
    return result;
  }
}
