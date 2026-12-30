import { TimerBoard } from '../../src/timer-board.mjs';
import { VirtualBus, TpUart, encodeTemperature } from './bus.mjs';
import { addressBytes, validate, initial } from './project.mjs';

export class Lab {
  bus = new VirtualBus();
  boards = [];
  cycle = 0;

  constructor(button, actuator, sensor, devices = initial.slice(0, sensor ? 3 : 2)) {
    this.images = { button, actuator, sensor };
    for (const config of validate(devices)) this.add(config);
  }

  get devices() { return this.boards.map(node => ({ ...node.config })); }
  get button() { return this.boards.find(n => n.config.type === 'button')?.board; }
  get actuator() { return this.boards.find(n => n.config.type === 'actuator')?.board; }

  nextAddress() {
    const used = new Set(this.devices.map(d => d.address));
    let i = 1;
    while (used.has('1.1.' + i)) i++;
    return '1.1.' + i;
  }

  attach(image, group) {
    return this.add({ type: group ? 'actuator' : 'button', address: this.nextAddress(),
      group: group ?? '1/0/1' }, image);
  }

  add(device, image = this.images[device.type], {boot = true, serial} = {}) {
    const config = validate([...this.devices, device]).at(-1);
    if (!image) throw Error('Firmware fehlt.');
    const port = new TpUart(this.bus, null);
    const offset = this.cycle;
    const board = new TimerBoard(image, {
      receiver: {
        ready: c => port.ready(c + offset),
        read(c) {
          const byte = port.read();
          serial?.(c,'RX',byte);
          return byte;
        },
      },
      onTransmit(c,b) {
        serial?.(c,'TX',b);
        port.write(c + offset,b);
      },
    });
    board.gpio.setInputSample('C', 0);
    const node = { board, port, offset };
    this.configure(node, config);
    this.boards.push(node);
    if (boot) this.advance(100);
    return board;
  }

  configure(node, config) {
    node.config = config;
    node.port.group = config.type === 'actuator' ? config.group : null;
    // The AVR reads its configuration and sample from SRAM at 0x2000.
    node.board.cpu.bus.sram.set([...addressBytes(config.address), ...addressBytes(config.group, true),
      0x80, ...encodeTemperature(config.temperature ?? 0)]);
  }

  edit(index, device) {
    const devices = this.devices;
    if (devices[index]?.type !== device.type) throw Error('Gerätetyp kann nicht geändert werden.');
    devices[index] = device;
    this.configure(this.boards[index], validate(devices)[index]);
  }

  remove(index) {
    if (!this.boards[index]) throw Error('Unbekanntes Gerät.');
    this.bus.ports.delete(this.boards[index].port);
    this.boards.splice(index, 1);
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

  press(board = this.button) {
    for (const _ of this.pulse(board)) { /* run synchronously in Node */ }
  }

  *pulse(board) {
    const node = this.boards.find(n => n.board === board);
    if (!node || node.config.type === 'actuator') throw Error('Kein Sender ausgewählt.');
    if (node.config.type === 'button') {
      // Multiple buttons toggle the same group from the last confirmed state.
      const state = this.boards.find(n => n.port.group === node.config.group)?.board.pin;
      if (state != null) board.cpu.bus.sram[4] = 0x80 | state;
    }
    board.gpio.setInputSample('C', 1);
    this.advance(200);
    board.gpio.setInputSample('C', 0);
    // Bound the work between browser yields even for large projects.
    const chunk = Math.ceil(16000 / this.boards.length);
    for (let left = 80000; left > 0; left -= chunk) {
      this.advance(Math.min(left, chunk));
      yield;
    }
  }
}
