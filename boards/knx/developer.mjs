import { parseHex } from '../../src/hex.mjs';
import { NetworkNode } from './network.mjs';
import { encodeTemperature } from './bus.mjs';

export async function readFirmware(file) {
  if (file.size > 4 * 1024 * 1024) throw Error('HEX-Datei ist größer als 4 MiB.');
  const image = parseHex(await file.text());
  if (!image.present[0] || !image.present[1]) throw Error('Am Resetvektor 0x0000 fehlt ein vollständiger Befehl.');
  return {image, name:file.name};
}

const fast = {trace:false, recordFetch:false};

// One local CPU. Neither a WebSocket notification nor a monitor refresh can
// advance the clock. Only a step or a bounded slice runs instructions.
export class DeveloperNode extends NetworkNode {
  running = false;
  fault = '';
  lastStep = '';
  releasedAt = 0;
  inputReadyAt = 0;
  applied = false;
  writes = [];

  constructor(images, device, firmware) {
    const trace = [];
    super(images, device, {image:firmware.image, boot:false, serial(cycle,direction,byte) {
      trace.push({cycle,direction,byte});
      if (trace.length > 128) trace.shift();
    }});
    this.trace = trace;
    this.firmware = firmware;
  }

  get cpu() { return this.node.board.cpu; }

  get inputBusy() { return this.cpu.cycles < this.inputReadyAt; }

  get feedback() {
    // A previous output, even one with the same level, is not a confirmation.
    if (this.sequence && !this.applied) return null;
    const pin = this.node.board.pin;
    return pin === this.value ? pin : null;
  }

  halt(reason) {
    this.running = false;
    this.fault = reason;
  }

  deliver(bytes) {
    this.applied = false;
    if (this.fault) return;
    if (this.node.port.queue.length >= 32 * 9) {
      this.halt('Empfangspuffer voll. Reset lädt den letzten Gruppenwert.');
      return;
    }
    this.node.port.enqueue(this.cpu.cycles,bytes);
  }

  send(temperature) {
    const {board,config} = this.node;
    if (config.type === 'actuator' || this.fault || this.pending || this.inputBusy) return;
    if (config.type === 'sensor') this.cpu.sram.set(encodeTemperature(temperature),5);
    this.cpu.sram[4] = 128 | this.value;
    this.after = this.sequence;
    board.gpio.setInputSample('C',1);
    this.releasedAt = this.cpu.cycles + 200;
    // Match Lab.pulse: let the UART finish the telegram and read the local
    // confirmation before a fast second click can get lost in the release loop.
    this.inputReadyAt = this.releasedAt + 80000;
  }

  // Stop at a complete frame. Wait for the server echo before accepting a
  // second one, including timer-driven writes that need no UI button.
  execute(single = false) {
    if (this.fault || this.pending || (single ? this.running : !this.running)) return;
    const {board,port,config} = this.node;
    const cpu = this.cpu;
    const end = cpu.cycles + 24000;
    const deadline = performance.now() + 6;
    let count = 0;
    try {
      do {
        const event = board.step(single ? {trace:true} : fast);
        this.lab.cycle = cpu.cycles;
        if (single) this.lastStep = event.mnemonic ?? 'Interrupt';
        if (this.releasedAt && cpu.cycles >= this.releasedAt) {
          board.gpio.setInputSample('C',0);
          this.releasedAt = 0;
        }
        if (port.queue.length > 32 * 9) throw Error('USARTD0-Empfangspuffer voll.');
        if (config.type === 'actuator' && !port.queue.length && !this.applied) {
          const a = cpu.accesses.at(-1);
          if (a?.kind === 'write' && a.addressByte >= 0x644 && a.addressByte <= 0x647) this.applied = true;
        }
        if (this.lab.bus.log.length) {
          const frame = this.lab.bus.log.shift();
          const dpt = config.type === 'sensor' ? '9.001' : '1.001';
          if (config.type === 'actuator' || frame.source !== config.address ||
              frame.group !== config.group || frame.dpt !== dpt) {
            throw Error('Telegramm passt nicht zu Gerät, Adresse oder Gruppe.');
          }
          const after = this.after ?? this.sequence;
          this.after = undefined;
          if (config.type === 'button' && after === this.sequence && frame.value === this.value) {
            throw Error('Der Taster muss den Gruppenwert umschalten.');
          }
          // Leave headroom for sync requests under the relay's 12 writes/s limit.
          const now = performance.now();
          this.writes = this.writes.filter(t => t > now-1000);
          if (this.writes.length >= 10) throw Error('Zu viele Sendungen pro Sekunde.');
          this.writes.push(now);
          this.pending = true;
          return {after,bytes:frame.bytes,retry:false};
        }
        // Interrupt entry does not retire an instruction.
        if (single && event.eventType === 'instruction') break;
        if (++count % 256 === 0 && performance.now() >= deadline) break;
      } while (cpu.cycles < end);
    } catch (error) {
      this.halt('PC 0x' + cpu.pc.toString(16).toUpperCase() + ' · ' + error.message);
    }
  }
}
