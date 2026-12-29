import { TimerBoard } from '../../src/timer-board.mjs';
import { VirtualBus, TpUart } from './bus.mjs';

export class Lab {
  bus = new VirtualBus();
  boards = [];
  cycle = 0;

  constructor(button, actuator) {
    this.button = this.attach(button, null);
    this.button.gpio.setInputSample('C', 0);
    this.actuator = this.attach(actuator, '1/0/1');
    this.advance(100);
  }

  attach(image, group) {
    const port = new TpUart(this.bus, group);
    const offset = this.cycle;
    const board = new TimerBoard(image, {
      receiver: { ready: c => port.ready(c + offset), read: () => port.read() },
      onTransmit: (c,b) => port.write(c + offset,b),
    });
    this.boards.push({board, offset});
    return board;
  }

  advance(clocks) {
    this.cycle += clocks;
    // Keep clocks close enough that no receiver can miss a newly queued byte.
    for (let end = this.cycle - clocks; end < this.cycle;) {
      end = Math.min(end + 128, this.cycle);
      for (const {board,offset} of this.boards) {
        while (board.cpu.cycles + offset < end) board.step();
      }
    }
  }

  press() {
    this.button.gpio.setInputSample('C', 1);
    this.advance(200);
    this.button.gpio.setInputSample('C', 0);
    this.advance(64000);
  }
}
