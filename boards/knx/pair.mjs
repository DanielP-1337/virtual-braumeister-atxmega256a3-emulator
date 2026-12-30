import { decode } from './bus.mjs';
import { NetworkNode } from './network.mjs';
import { DeveloperNode } from './developer.mjs';
import { initial } from './project.mjs';

function validate(bytes) {
  const frame = Array.isArray(bytes) && bytes.length === 9 &&
    bytes.every(b => Number.isInteger(b) && b >= 0 && b <= 255) && decode(bytes);
  if (!frame || frame.source !== initial[0].address || frame.group !== initial[0].group ||
      frame.dpt !== '1.001') throw Error('Ungültiges Schalttelegramm.');
  return frame;
}

// The actuator owns the sequence. A reconnect always requests its snapshot,
// never another pulse. Only the inspected AVR can confirm a PC0 transition.
export class Pair {
  established = false;

  constructor(images, host, view, transmit) {
    this.images = images;
    this.host = host;
    this.config = initial[host ? 1 : 0];
    this.view = view;
    this.transmit = transmit;
    this.node = new NetworkNode(images,this.config);
  }

  get busy() { return !this.established || this.node.pending; }

  suspend() {
    this.established = false;
    this.node.running = false;
    this.view.stop();
  }

  resume() {
    this.established = true;
    this.node.pending = false;
    this.view.processor(this.node);
    if (this.host) this.report(true);
  }

  useFirmware(firmware) {
    if (this.busy) return;
    const node = firmware ? new DeveloperNode(this.images,this.config,firmware)
      : new NetworkNode(this.images,this.config);
    if (this.node.lastFrame) node.receive(this.node.lastFrame);
    this.firmware = firmware;
    this.node = node;
    this.view.processor(node);
    if (this.host) this.report(true);
  }

  report(force = false) {
    const {sequence:seq,feedback:pin,lastFrame} = this.node;
    if (!force && pin === this.reported) return;
    this.reported = pin;
    this.transmit({kind:'state',seq,pin,bytes:lastFrame?.bytes});
  }

  execute(single) {
    if (this.busy || !this.firmware) return;
    const write = this.node.execute(single);
    if (write) this.transmit({kind:'write',after:write.after,bytes:write.bytes});
    if (this.host) this.report();
  }

  send() {
    if (this.host || this.busy) return;
    const write = this.node.send();
    if (write) this.transmit({kind:'write',after:write.after,bytes:write.bytes});
    this.view.refresh();
  }

  receive(packet) {
    const {node} = this;
    const {kind,seq,bytes,pin,after} = packet;
    if (this.host) {
      if (kind !== 'write' || !this.established) throw Error('Unerwartetes Telegramm.');
      if (after !== node.sequence) return this.report(true);
      if (validate(bytes).value === node.value) throw Error('Der Taster muss umschalten.');
      const next = {seq:after+1,bytes};
      this.view.frame(next,node.receive(next));
      this.report(true);
    } else {
      if (kind !== 'state' || !Number.isSafeInteger(seq) || seq < node.sequence ||
          ![null,0,1].includes(pin)) throw Error('Ungültiger Gruppenstand.');
      const value = seq ? validate(bytes).value : 0;
      if (pin !== null && pin !== value) throw Error('Ungültige Rückmeldung.');
      if (seq > node.sequence) {
        const next = {seq,bytes};
        this.view.frame(next,node.receive(next));
      }
      this.view.output(pin);
    }
    this.view.refresh();
  }
}
