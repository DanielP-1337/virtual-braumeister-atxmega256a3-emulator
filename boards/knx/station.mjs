import { NetworkNode } from './network.mjs';
import { DeveloperNode } from './developer.mjs';
import { profiles } from './multibus.mjs';
import { decode } from './bus.mjs';

// Each channel runs one independent AVR image. Only the selected channel
// can run custom firmware continuously, keeping background CPU work bounded.
export class Station {
  selected = 0;
  established = false;
  editing = false;
  nodes = [];
  members = [];
  log = [];

  constructor(images,send,view) {
    this.images = images;
    this.send = send;
    this.view = view;
  }

  get node() { return this.nodes[this.selected]; }
  get config() { return this.node.node.config; }
  get firmware() { return this.node.firmware; }
  get busy() { return !this.established || this.editing || this.node.pending; }

  post(packet) { this.send({...packet,revision:this.device.revision}); }

  pause() {
    this.established = false;
    this.editing = false;
    for (const n of this.nodes) n.running = false;
    this.view.stop();
  }

  select(index) {
    if (this.node) this.node.running = false;
    this.selected = index;
    this.view.processor(this.node);
  }

  useFirmware(firmware) {
    if (this.busy) return;
    const next = firmware ? new DeveloperNode(this.images,this.config,firmware)
      : new NetworkNode(this.images,this.config);
    if (this.node.lastFrame) next.receive(this.node.lastFrame);
    this.nodes[this.selected] = next;
    this.view.processor(next);
    this.report();
  }

  report() {
    if (!this.established || this.config.type !== 'actuator') return;
    const values = this.nodes.map(n => ({seq:n.sequence,pin:n.feedback}));
    const stamp = JSON.stringify(values);
    if (this.reported === stamp) return;
    this.reported = stamp;
    this.post({kind:'pins',values});
  }

  execute(single) {
    if (this.busy || !this.firmware) return;
    const write = this.node.execute(single);
    if (write) this.post({kind:'write',index:this.selected,...write});
    if (this.config.type === 'actuator') this.report();
  }

  press(index,temperature) {
    const n = this.nodes[index];
    if (!this.established || this.editing || !n || n.fault || n.inputBusy ||
        n.node.config.type === 'actuator') return;
    if (this.nodes.some(other => other.pending && other.node.config.group === n.node.config.group)) return;
    const write = n.send(temperature);
    if (write) this.post({kind:'write',index,...write});
    this.view.refresh();
  }

  deliver(packet) {
    const frame = decode(packet.bytes);
    for (const n of this.nodes) {
      if (n.node.config.group === frame.group && packet.seq > n.sequence) n.receive(packet);
    }
    return frame;
  }

  snapshot(p) {
    this.members = p.members;
    const next = p.members.find(d => d.id === p.self);
    const changed = next.revision !== this.device?.revision;
    if (changed) {
      this.view.stop();
      const type = profiles[next.profile].type;
      this.nodes = next.channels.map(({group}) =>
        new NetworkNode(this.images,{type,address:next.address,group,temperature:21.5}));
      this.selected = 0;
    }
    this.device = next;
    this.log = p.log;
    for (const n of this.nodes) n.pending = false;
    for (const packet of p.latest) this.deliver(packet);
    this.editing = false;
    this.established = true;
    this.reported = null;
    this.view.ready(changed);
    this.view.processor(this.node);
    this.report();
  }

  receive(p) {
    if (p.kind === 'snapshot') return this.snapshot(p);
    if (!this.established) return;
    switch (p.kind) {
      case 'roster':
        this.members = p.members;
        this.view.roster();
        break;
      case 'pins':
        this.members.find(d => d.id === p.id).pins = p.pins;
        this.view.pins();
        break;
      case 'frame': {
        const frame = this.deliver(p);
        this.log.push(p);
        if (this.log.length > 100) this.log.shift();
        this.view.frame(p,frame);
        this.report();
        break;
      }
      case 'conflict': {
        const n = this.nodes[p.index];
        if (!n.pending) return;
        // Only the known demo may repeat an uncommitted toggle. Never pulse
        // a user's firmware again after a collision or a lost confirmation.
        if (n.firmware || n.retries >= 3) {
          n.running = n.pending = false;
          n.lastStep = 'Gruppe inzwischen geändert. Bitte erneut betätigen.';
          this.view.error(n.lastStep);
        } else {
          const {retry} = n.receive({kind:'retry',frame:p.last});
          this.post({kind:'write',index:p.index,...retry});
        }
        break;
      }
      case 'error':
        this.editing = false;
        this.view.error(p.message);
        break;
      default: throw Error('Unbekannte Busnachricht.');
    }
    this.view.refresh();
  }
}
