import { NetworkNode } from './network.mjs';
import { DeveloperNode } from './developer.mjs';

// A connection attempt gets a fresh CPU. After a drop, only the server snapshot
// may restore state. Never retransmit a switch press whose outcome is unknown.
const delays = [1000, 2000, 4000, 8000, 12000, 16000];

export class Session {
  waking = false;

  constructor(images, openSocket, view) {
    this.images = images;
    this.openSocket = openSocket;
    this.view = view;
  }

  join(config, token) {
    if (this.config) return;
    this.config = config;
    this.token = token;
    this.established = false;
    this.attempt = 0;
    this.connect();
  }

  detach() {
    clearTimeout(this.timer);
    clearInterval(this.interval);
    clearTimeout(this.probe);
    this.probe = null;
    this.waking = false;
    const socket = this.socket;
    this.socket = null;
    this.node = null;
    this.actuators = null;
    socket?.close();
  }

  leave(message = 'Getrennt') {
    this.detach();
    this.config = null;
    this.firmware = null;
    this.token = null;
    this.view.closed(message);
  }

  lost() {
    this.detach();
    if (!this.established || this.attempt >= delays.length) {
      this.leave('Verbindung unterbrochen. Bitte neu verbinden.');
      return;
    }
    const delay = delays[this.attempt++];
    this.view.waiting('Verbindung unterbrochen. Neuer Versuch in ' + delay / 1000 +
      ' s (' + this.attempt + '/' + delays.length + ').');
    this.timer = setTimeout(() => this.connect(), delay);
  }

  armTimeout() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.lost(), 10000);
  }

  // An idle actuator has no outgoing writes to time out. Probe both directions
  // independently of the write timer, including when a mobile tab wakes up.
  check({wake = false} = {}) {
    if (!this.established || this.attempt || !this.node) return;
    if (this.socket.readyState !== WebSocket.OPEN) return this.lost();
    if (wake && !this.waking) {
      this.waking = true;
      this.view.syncing(true,this.config);
    }
    // A previous probe can carry a pre-sleep snapshot. Wait for it or an
    // outstanding write to finish, then request the current state.
    if (this.node.pending || this.probe) return;
    try {
      this.wakeProbe = this.waking;
      this.socket.send(JSON.stringify({kind:'sync'}));
      this.probe = setTimeout(() => this.lost(), 5000);
    } catch { this.lost(); }
  }

  makeNode(firmware) {
    return firmware ? new DeveloperNode(this.images,this.config,firmware)
      : new NetworkNode(this.images,this.config);
  }

  get busy() {
    return !this.node || this.node.pending || this.waking || !this.established || !!this.attempt;
  }

  // Reset only this CPU, without leaving the room, changing the group or
  // replaying an outgoing write. The latest received frame goes back to RX.
  useFirmware(firmware) {
    if (this.busy) throw Error('Bitte den Zustandsabgleich abwarten.');
    const next = this.makeNode(firmware);
    if (this.node.lastFrame) next.receive(this.node.lastFrame);
    this.firmware = firmware;
    this.node = next;
    if (this.config.type === 'actuator') this.reportOutput();
    this.view.processor?.(next);
  }

  execute(single = false) {
    if (this.busy || !this.firmware) return;
    const packet = this.node.execute(single);
    if (packet) this.transmit(packet);
    if (this.config.type === 'actuator') this.reportOutput();
  }

  connect() {
    try {
      this.view.waiting(this.attempt ? 'Verbindung wird wiederhergestellt …' : 'Verbindung wird aufgebaut …');
      this.node = this.makeNode(this.firmware);
      this.reported = null;
      const socket = this.socket = this.openSocket();
      this.armTimeout();
      socket.onopen = () => {
        if (socket === this.socket) this.transmit({...this.config, token:this.token});
      };
      socket.onclose = () => {
        if (socket === this.socket) this.lost();
      };
      socket.onmessage = event => {
        if (socket !== this.socket) return;
        try {
          const node = this.node;
          const packet = JSON.parse(event.data);
          if (packet.kind === 'error') {
            // The old connection may still be waiting for the relay heartbeat.
            if (this.attempt && packet.code === 'address_busy') this.lost();
            else this.leave(packet.message);
          } else if (packet.kind === 'ready') {
            clearTimeout(this.timer);
            this.attempt = 0;
            this.established = true;
            this.interval = setInterval(() => this.check(), 15000);
            this.view.ready(node.node.config);
            if (packet.frame) this.frame(packet.frame);
            else if (this.config.type === 'actuator') this.reportOutput();
            this.view.processor?.(node);
          } else if (packet.kind === 'conflict' && this.firmware) {
            clearTimeout(this.timer);
            node.pending = false;
            node.running = false;
            if (packet.frame && packet.frame.seq > node.sequence) this.frame(packet.frame);
            node.lastStep = 'Gruppe inzwischen geändert. Erneut starten und drücken.';
            this.view.refresh?.();
            if (this.waking) this.check();
          } else if (packet.kind === 'sync') {
            clearTimeout(this.probe);
            // Do not feed an already applied snapshot to the USART or monitor.
            if (packet.frame && packet.frame.seq > node.sequence) this.frame(packet.frame);
            if (packet.devices) this.members(packet.devices);
            this.probe = null;
            if (this.waking && this.wakeProbe) {
              this.waking = false;
              this.view.syncing(false,this.config);
            } else if (this.waking) this.check();
          } else if (packet.kind === 'members') {
            this.members(packet.devices);
          } else if (packet.kind === 'pc0') {
            const actuator = this.actuators?.find(d => d.address === packet.address);
            if (actuator && packet.seq === node.sequence) {
              actuator.output = packet;
              this.showOutputs();
            }
          } else {
            this.frame(packet);
          }
        } catch (error) { this.leave(error.message); }
      };
    } catch (error) { this.leave(error.message); }
  }

  members(devices) {
    this.view.members(devices);
    if (this.config.type !== 'button') return;
    this.actuators = devices.filter(d => d.type === 'actuator' && d.group === this.config.group);
    this.showOutputs();
  }

  showOutputs() {
    if (!this.actuators) return;
    this.view.outputs(this.actuators.map(({address,output}) => ({
      address, pin:output?.seq === this.node.sequence ? output.pin : null
    })));
  }

  reportOutput() {
    // This is the emulated pin after firmware execution, never a new bus write.
    try {
      if (this.socket.readyState !== WebSocket.OPEN) return this.lost();
      const seq = this.node.sequence, pin = this.node.feedback;
      if (this.reported?.seq === seq && this.reported.pin === pin) return;
      this.socket.send(JSON.stringify({kind:'pc0',seq,pin}));
      this.reported = {seq,pin};
    } catch { this.lost(); }
  }

  transmit(packet) {
    try {
      if (this.socket.readyState !== WebSocket.OPEN) return this.lost();
      this.socket.send(JSON.stringify(packet));
      this.armTimeout();
    } catch { this.lost(); }
  }

  send(temperature) {
    if (this.busy) return;
    const packet = this.node.send(temperature);
    if (packet) this.transmit(packet);
  }

  frame(packet) {
    const previous = this.node.sequence;
    const frame = this.node.receive(packet);
    if (frame.retry) return this.transmit(frame.retry);
    if (!this.node.pending) clearTimeout(this.timer);
    this.view.frame(packet, frame, this.node.node.board.pin, this.node.pending || this.waking);
    if (this.node.sequence !== previous) {
      if (this.config.type === 'actuator') this.reportOutput();
      else this.showOutputs();
    }
    if (this.waking && !this.probe && !this.node.pending) this.check();
  }
}
