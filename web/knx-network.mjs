import { parseHex } from '../src/hex.mjs';
import { types, columns } from '../boards/knx/project.mjs';
import { NetworkNode } from '../boards/knx/network.mjs';

const el = id => document.getElementById(id);
const rows = document.querySelector('tbody');
let images, socket, node, timeout;

function end(message) {
  clearTimeout(timeout);
  socket?.close();
  socket = null;
  node = null;
  el('join').hidden = false;
  el('active').hidden = true;
  el('connect').disabled = false;
  el('connection').textContent = message;
}

function transmit(packet) {
  if (socket.readyState !== WebSocket.OPEN) throw Error('Keine Verbindung.');
  socket.send(JSON.stringify(packet));
  el('send').disabled = true;
  clearTimeout(timeout);
  timeout = setTimeout(() => end('Zeitüberschreitung. Bitte neu verbinden.'),10000);
}

function showFrame(packet) {
  const frame = node.receive(packet);
  if (frame.retry) return transmit(frame.retry);
  const fields = columns({...frame,...packet,cycle:0});
  const row = rows.insertRow(0);
  for (const field of [packet.seq,fields[1],fields[2],...fields.slice(4)]) {
    row.insertCell().textContent = field;
  }
  if (rows.rows.length > 100) rows.deleteRow(-1);
  if (!node.pending) {
    clearTimeout(timeout);
    el('send').disabled = false;
  }
  const pin = node.node.board.pin;
  el('pin').classList.toggle('on',pin === 1);
  el('pin').textContent = pin ? 'PC0 · EIN' : 'PC0 · AUS';
}

function message(data) {
  if (data.kind === 'error') return end(data.message);
  if (data.kind === 'ready') {
    clearTimeout(timeout);
    const {type,address,group} = node.node.config;
    el('join').hidden = true;
    el('active').hidden = false;
    el('connection').textContent = 'Verbunden · ' + address + ' → ' + group;
    el('name').textContent = types[type];
    el('sample').hidden = type !== 'sensor';
    el('pin').hidden = type !== 'actuator';
    el('pin').textContent = 'PC0 · AUS';
    el('pin').classList.remove('on');
    el('send').hidden = type === 'actuator';
    el('send').textContent = type === 'sensor' ? 'Senden' : 'Drücken';
    el('send').disabled = false;
    rows.replaceChildren();
    el('members').replaceChildren();
    if (data.frame) showFrame(data.frame);
  } else if (data.kind === 'members') {
    el('members').replaceChildren(...data.devices.map(d => {
      const li = document.createElement('li');
      li.textContent = d.address + ' · ' + types[d.type] + ' → ' + d.group;
      return li;
    }));
  } else showFrame(data);
}

el('type').onchange = () => {
  const type = el('type').value;
  el('address').value = {button:'1.1.1',actuator:'1.1.2',sensor:'1.1.3'}[type];
  el('group').value = type === 'sensor' ? '2/0/1' : '1/0/1';
};
el('join').onsubmit = event => {
  event.preventDefault();
  if (socket) return;
  try {
    const config = { type:el('type').value,address:el('address').value.trim(),
      group:el('group').value.trim(),temperature:21.5 };
    node = new NetworkNode(images,config);
    const ws = socket = new WebSocket('ws://' + location.host + '/bus');
    el('connect').disabled = true;
    el('connection').textContent = 'Verbindung wird aufgebaut …';
    timeout = setTimeout(() => end('Keine Antwort vom Server.'),10000);
    ws.onopen = () => {
      if (ws === socket) transmit({...config,token:el('code').value.trim()});
    };
    ws.onmessage = event => {
      if (ws !== socket) return;
      try { message(JSON.parse(event.data)); } catch (error) { end(error.message); }
    };
    ws.onclose = () => {
      if (ws === socket) end('Verbindung beendet. Bitte neu verbinden.');
    };
  } catch (error) { end(error.message); }
};
el('leave').onclick = () => end('Getrennt');
el('send').onclick = () => {
  if (node.node.config.type === 'sensor' && !el('temperature').reportValidity()) return;
  try { transmit(node.send(el('temperature').valueAsNumber)); } catch (error) { end(error.message); }
};
window.addEventListener('pagehide', () => end('Getrennt'));
try {
  images = await Promise.all(['button','actuator','sensor'].map(async name => {
    const response = await fetch('./examples/knx/' + name + '.hex');
    if (!response.ok) throw Error('Firmware fehlt: ' + name);
    return parseHex(await response.text());
  }));
  el('connect').disabled = false;
} catch (error) { el('connection').textContent = error.message; }
