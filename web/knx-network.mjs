import { parseHex } from '../src/hex.mjs';
import { types, columns } from '../boards/knx/project.mjs';
import { Session } from '../boards/knx/session.mjs';
import { developerPanel } from './knx-developer.mjs';

let panel;
const el = id => document.getElementById(id);
const rows = document.querySelector('tbody');

function state(panel, text) {
  for (const id of ['join','active','cancel']) el(id).hidden = panel !== id;
  el('connection').textContent = text;
}

const view = {
  processor(node) { panel.processor(node); },
  refresh() { panel.refresh(); },
  closed(message) { panel.stop(); state('join',message); },
  waiting(message) { panel.stop(); state('cancel',message); },
  syncing(busy,{type,address,group}) {
    state('active',busy ? 'Zustand wird abgeglichen …' : 'Verbunden · ' + address + ' → ' + group);
    el('send').disabled = busy;
    el('pin').hidden = busy || type !== 'actuator';
    el('outputs').hidden = busy || type !== 'button';
    panel.refresh();
  },
  ready(config) {
    const {type} = config;
    this.syncing(false,config);
    el('name').textContent = types[type];
    el('sample').hidden = type !== 'sensor';
    el('pin').textContent = 'PC0 · AUS';
    el('pin').classList.remove('on');
    el('outputs').replaceChildren();
    el('send').hidden = type === 'actuator';
    el('send').textContent = type === 'sensor' ? 'Senden' : 'Drücken';
    rows.replaceChildren();
    el('members').replaceChildren();
  },
  outputs(actuators) {
    const list = el('outputs');
    if (!actuators.length) {
      list.textContent = 'Kein Schaltaktor in dieser Gruppe.';
      return;
    }
    list.replaceChildren(...actuators.map(({address,pin}) => {
      const item = document.createElement(pin === null ? 'span' : 'output');
      item.textContent = address + ' · ' + (pin === null ? 'Rückmeldung ausstehend' : pin ? 'PC0 EIN' : 'PC0 AUS');
      item.classList.toggle('on',pin === 1);
      return item;
    }));
  },
  members(devices) {
    el('members').replaceChildren(...devices.map(d => {
      const li = document.createElement('li');
      li.textContent = d.address + ' · ' + types[d.type] + ' → ' + d.group;
      return li;
    }));
  },
  frame(packet,frame,pin,disabled) {
    const fields = columns({...frame,...packet,cycle:0});
    const row = rows.insertRow(0);
    for (const field of [packet.seq,fields[1],fields[2],...fields.slice(4)]) {
      row.insertCell().textContent = field;
    }
    if (rows.rows.length > 100) rows.deleteRow(-1);
    el('send').disabled = disabled;
    el('pin').classList.toggle('on',pin === 1);
    el('pin').textContent = pin ? 'PC0 · EIN' : 'PC0 · AUS';
    panel.refresh();
  }
};

el('type').onchange = () => {
  const type = el('type').value;
  el('address').value = {button:'1.1.1',actuator:'1.1.2',sensor:'1.1.3'}[type];
  el('group').value = type === 'sensor' ? '2/0/1' : '1/0/1';
};

try {
  const images = await Promise.all(['button','actuator','sensor'].map(async name => {
    const response = await fetch('./examples/knx/' + name + '.hex');
    if (!response.ok) throw Error('Firmware fehlt: ' + name);
    return parseHex(await response.text());
  }));
  const session = new Session(images, () => new WebSocket('ws://' + location.host + '/bus'), view);
  panel = developerPanel(session);
  el('join').onsubmit = event => {
    event.preventDefault();
    session.join({type:el('type').value,address:el('address').value.trim(),
      group:el('group').value.trim(),temperature:21.5}, el('code').value.trim());
  };
  el('leave').onclick = el('cancel').onclick = () => session.leave();
  el('send').onclick = () => {
    if (!el('sample').hidden && !el('temperature').reportValidity()) return;
    el('send').disabled = true;
    try { session.send(el('temperature').valueAsNumber); panel.refresh(); }
    catch (error) { session.leave(error.message); }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') session.check({wake:true});
  });
  window.addEventListener('online', () => session.check({wake:true}));
  window.addEventListener('pagehide', () => session.leave());
  el('connect').disabled = false;
} catch (error) { el('connection').textContent = error.message; }
