import { Lab } from './lab.mjs';
import { decode } from './bus.mjs';

// Each browser owns one CPU. Only frames and membership cross the socket.
export class NetworkNode {
  sequence = 0;
  value = 0;
  pending = false;
  retries = 0;

  constructor(images, device, options) {
    this.lab = new Lab(...images, []);
    this.lab.add(device, options?.image, options);
    this.node = this.lab.boards[0];
  }

  send(temperature) {
    if (this.pending) throw Error('Bestätigung ausstehend.');
    this.retries = 0;
    const {config} = this.node;
    if (config.type === 'sensor') this.lab.edit(0, {...config,temperature});
    return this.write();
  }

  write() {
    const {board} = this.node;
    board.cpu.bus.sram[4] = 128 | this.value;
    this.lab.press(board);
    const frame = this.lab.bus.log.pop();
    if (!frame) throw Error('Kein AVR-Telegramm.');
    this.pending = true;
    return { after:this.sequence, bytes:frame.bytes };
  }

  deliver(bytes) {
    const {board,port} = this.node;
    port.enqueue(this.lab.cycle,bytes);
    this.lab.advance(24000);
    if (board.pin !== this.value) throw Error('PC0 stimmt nicht mit dem Telegramm überein.');
  }

  get feedback() { return this.node.board.pin; }

  receive(packet) {
    if (packet.kind === 'retry') {
      if (!this.pending || ++this.retries > 3) throw Error('Bus belegt. Bitte neu verbinden.');
      if (packet.frame) this.receive(packet.frame);
      return { retry:this.write() };
    }
    const frame = decode(packet.bytes);
    if (!frame || !Number.isSafeInteger(packet.seq)) throw Error('Ungültiges Bustelegramm.');
    const {config} = this.node;
    if (frame.group === config.group && packet.seq > this.sequence) {
      this.lastFrame = packet;
      this.sequence = packet.seq;
      if (frame.source === config.address) this.pending = false;
      if (frame.dpt === '1.001') {
        this.value = frame.value;
        if (config.type === 'actuator') this.deliver(packet.bytes);
      }
    }
    return frame;
  }
}
