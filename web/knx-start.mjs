import { parseHex } from '../src/hex.mjs';
import { initial, columns } from '../boards/knx/project.mjs';
import { DeveloperNode } from '../boards/knx/developer.mjs';
import { NetworkNode } from '../boards/knx/network.mjs';
import { developerPanel } from './knx-developer.mjs';
import { startLab } from './knx.mjs';

const el = id => document.getElementById(id);
const rows = el('bench').querySelector('tbody');
let panel;

// Same frame exchange as the LAN debugger, but both AVR instances live in
// this tab. The peer runs its demo independently of the inspected clock.
class LocalSession {
  established = true;

  constructor(images) {
    this.images = images;
  }

  useFirmware(firmware) {
    const {type,group} = this.config;
    this.firmware = firmware;
    this.node = new DeveloperNode(this.images,this.config,firmware);
    this.peer = type === 'sensor' ? null :
      new NetworkNode(this.images,initial.find(d => d.type === (type === 'button' ? 'actuator' : 'button')));
    rows.replaceChildren();
    el('monitor-note').hidden = false;
    el('monitor-note').textContent = type === 'sensor' ? 'Starte die CPU und sende einen Messwert.' :
      'Starte die CPU und betätige den Taster.';
    el('target').textContent = 'Gruppe ' + group;
    el('sample').hidden = type !== 'sensor';
    el('send').textContent = type === 'sensor' ? 'Senden' : 'Taster drücken';
    el('pin').hidden = type !== 'actuator';
    el('peer-pin').hidden = type !== 'button';
    if (type === 'button') this.output();
    panel.processor(this.node);
  }

  output() {
    const on = this.peer.feedback === 1;
    el('peer-pin').textContent = '1.1.2 · PC0 ' + (on ? 'EIN' : 'AUS');
    el('peer-pin').classList.toggle('on',on);
  }

  exchange(write) {
    const packet = {seq:this.node.sequence+1,bytes:write.bytes};
    const frame = this.node.receive(packet);
    this.peer?.receive(packet);
    if (this.config.type === 'button') this.output();
    const fields = columns({...frame,...packet,cycle:0});
    const row = rows.insertRow(0);
    for (const value of [packet.seq,fields[1],fields[2],fields[4],fields[5],fields[7]]) {
      row.insertCell().textContent = value;
    }
    if (rows.rows.length > 100) rows.deleteRow(-1);
    el('monitor-note').hidden = true;
  }

  execute(single) {
    try {
      const write = this.node.execute(single);
      if (write) this.exchange(write);
    } catch (error) { this.node.halt(error.message); }
  }

  send() {
    try {
      if (this.config.type === 'actuator') this.exchange(this.peer.send());
      else this.node.send(el('temperature').valueAsNumber);
    } catch (error) { this.node.halt(error.message); }
    panel.refresh();
  }
}

function startDebugger(images) {
  const session = new LocalSession(images);
  panel = developerPanel(session,{local:true});
  el('profile').onchange = () => {
    session.config = initial.find(d => d.type === el('profile').value);
    session.useFirmware({name:session.config.type+'.hex'});
  };
  el('send').onclick = () => {
    if (!el('sample').hidden && !el('temperature').reportValidity()) return;
    session.send();
  };
  el('profile').onchange();
  el('debug-status').hidden = true;
  el('bench').hidden = false;
}

function navigate() {
  const sections = [...document.querySelectorAll('main > section')];
  const target = sections.find(s => '#'+s.id === location.hash) ?? el('start');
  if (target !== el('entwickler')) panel?.pause();
  for (const section of sections) section.hidden = section !== target;
  if (el('editor').open) el('editor').close();
  const home = target === el('start');
  el('back').href = home ? './' : '#start';
  el('back').textContent = home ? '← XMEGA Labor' : '← KNX Virtual Lab';
  const heading = target.querySelector('h1');
  document.title = heading.textContent + (home ? ' · XMEGA Labor' : ' · KNX Virtual Lab');
  heading.tabIndex = -1;
  heading.focus({preventScroll:true});
  window.scrollTo(0,0);
}

window.addEventListener('hashchange',navigate);
window.addEventListener('pagehide',() => panel?.pause());
navigate();

try {
  const images = await Promise.all(['button','actuator','sensor'].map(async name => {
    const response = await fetch('./examples/knx/'+name+'.hex');
    if (!response.ok) throw Error(name+' · HTTP '+response.status);
    return parseHex(await response.text());
  }));
  startLab(images);
  startDebugger(images);
} catch (error) {
  for (const id of ['status','debug-status']) el(id).textContent = 'Start fehlgeschlagen · '+error.message;
}
