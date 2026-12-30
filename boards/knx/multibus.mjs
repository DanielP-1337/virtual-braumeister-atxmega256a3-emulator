import { addressBytes } from './project.mjs';
import { decode } from './bus.mjs';

export const limit = 8;
export const profiles = {
  bank:   {title:'Schaltaktor · 24 Kanäle', type:'actuator', count:24},
  pad:    {title:'Touch-Taster · 2 × 6', type:'button', count:12, page:6},
  pad4:   {title:'Touch-Taster · 3 × 4', type:'button', count:12, page:4},
  button: {title:'Taster', type:'button', count:1},
  relay:  {title:'Schaltaktor', type:'actuator', count:1},
  sensor: {title:'Temperatursensor', type:'sensor', count:1},
};

export function preset(profile,address,first) {
  const {count,type} = profiles[profile];
  const [a,b] = addressBytes(first,true);
  const channels = Array.from({length:count},(_,i) => {
    const n = (a*256+b)+i;
    if (n > 65535) throw Error('Zu wenig Gruppen ab dieser Startadresse.');
    return {group:[n>>11,(n>>8)&7,n&255].join('/'),
      label:type === 'sensor' ? 'Temperatur' : 'Licht '+String(i+1).padStart(2,'0')};
  });
  return {profile,address,channels};
}

export function checked(config,others) {
  const {profile,address,channels} = config;
  addressBytes(address);
  if (typeof profile !== 'string' || !Object.hasOwn(profiles,profile) ||
      !Array.isArray(channels) || channels.length !== profiles[profile].count) {
    throw Error('Geräteprofil und Kanäle prüfen.');
  }
  const sensor = profiles[profile].type === 'sensor';
  const incompatible = new Set();
  for (const other of others) {
    if (other.address === address) throw Error('Adresse bereits belegt: '+address);
    if ((profiles[other.profile].type === 'sensor') !== sensor) {
      for (const c of other.channels) incompatible.add(c.group);
    }
  }
  return {profile,address,channels:channels.map(({group,label}) => {
    addressBytes(group,true);
    if (incompatible.has(group)) throw Error('Temperatur und Schalten brauchen getrennte Gruppen: '+group);
    if (typeof label !== 'string' || !label.trim() || label.length > 24 || /[\u0000-\u001f]/.test(label)) {
      throw Error('Kanalnamen mit 1 bis 24 Zeichen eingeben.');
    }
    return {group,label:label.trim()};
  })};
}

function telegram(device,index,bytes) {
  const type = profiles[device.profile].type;
  const frame = type !== 'actuator' && Number.isInteger(index) && device.channels[index] &&
    Array.isArray(bytes) && bytes.length === (type === 'sensor' ? 11 : 9) &&
    bytes.every(b => Number.isInteger(b) && b >= 0 && b <= 255) && decode(bytes);
  if (!frame || frame.source !== device.address || frame.group !== device.channels[index].group ||
      frame.dpt !== (type === 'sensor' ? '9.001' : '1.001')) throw Error('Telegramm passt nicht zum Kanal.');
  return frame;
}

// IDs belong to data channels. Never accept a sender ID supplied by a guest.
export class MultiBus {
  members = new Map();
  latest = new Map();
  log = [];
  seq = 0;

  constructor(deliver) { this.deliver = deliver; }

  broadcast(packet,except) {
    for (const [id,d] of this.members) if (d.online && id !== except) this.deliver(id,packet);
  }

  validate(id,config) {
    if (!this.members.has(id) && this.members.size >= limit) throw Error('Bus voll.');
    return checked(config,[...this.members.values()].filter(d => d.id !== id));
  }

  configure(id,config) {
    const next = this.validate(id,config);
    const revision = (this.members.get(id)?.revision ?? 0)+1;
    this.members.set(id,{...next,id,revision,online:true,pins:[]});
    this.prune();
    this.sync(id);
    this.roster(id);
  }

  // A group retains its state while at least one device still owns it.
  prune() {
    const groups = new Map();
    for (const d of this.members.values()) {
      for (const c of d.channels) groups.set(c.group,profiles[d.profile].type === 'sensor' ? '9.001':'1.001');
    }
    for (const [group,frame] of this.latest) {
      if (groups.get(group) !== decode(frame.bytes).dpt) this.latest.delete(group);
    }
  }

  roster(except) {
    this.broadcast({kind:'roster',members:[...this.members.values()]},except);
  }

  sync(id) {
    const device = this.members.get(id);
    this.deliver(id,{kind:'snapshot',self:id,members:[...this.members.values()],
      log:this.log,latest:[...new Set(device.channels.map(c => this.latest.get(c.group)).filter(Boolean))]});
  }

  offline(id) {
    const d = this.members.get(id);
    d.online = false;
    d.pins = [];
    this.roster();
  }

  resume(id) {
    this.members.get(id).online = true;
    this.sync(id);
    this.roster(id);
  }

  remove(id) {
    this.members.delete(id);
    this.prune();
    this.roster();
  }

  handle(id,p) {
    const d = this.members.get(id);
    if (!d?.online || d.revision !== p.revision) return;
    if (p.kind === 'configure') {
      try { this.configure(id,p.config); }
      catch (error) { this.deliver(id,{kind:'error',message:error.message}); }
      return;
    }
    if (p.kind === 'pins') {
      if (profiles[d.profile].type !== 'actuator' || !Array.isArray(p.values) ||
          p.values.length !== d.channels.length) throw Error('Ungültige Rückmeldung.');
      d.pins = d.channels.map(({group},i) => {
        const last = this.latest.get(group);
        const {seq,pin} = p.values[i];
        if (seq !== (last?.seq ?? 0)) return d.pins[i] ?? null;
        if (pin !== null && pin !== (last ? decode(last.bytes).value : 0)) throw Error('PC0 passt nicht zur Gruppe.');
        return pin;
      });
      this.broadcast({kind:'pins',id,pins:d.pins});
      return;
    }
    if (p.kind !== 'write') throw Error('Unbekannte Nachricht.');
    const {index,bytes,after} = p;
    const frame = telegram(d,index,bytes);
    const last = this.latest.get(frame.group);
    if (frame.dpt === '1.001') {
      if (after !== (last?.seq ?? 0)) {
        this.deliver(id,{kind:'conflict',index,last});
        return;
      }
      if (frame.value === (last ? decode(last.bytes).value : 0)) throw Error('Der Taster muss umschalten.');
    }
    let recipients = 0;
    for (const target of this.members.values()) {
      if (!target.online || profiles[target.profile].type !== 'actuator') continue;
      target.channels.forEach(({group},i) => {
        if (group === frame.group) { recipients++; target.pins[i] = null; }
      });
    }
    const packet = {kind:'frame',seq:++this.seq,bytes,recipients,index};
    this.latest.set(frame.group,packet);
    this.log.push(packet);
    if (this.log.length > 100) this.log.shift();
    this.broadcast(packet);
  }
}
