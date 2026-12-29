import { parseHex } from '../src/hex.mjs';
import { Lab } from '../boards/knx/lab.mjs';
import { types, headings, columns, csv, filterFrames, importProject, exportProject } from '../boards/knx/project.mjs';

const el = id => document.getElementById(id);
const status = el('status');
const editor = el('editor');
const rows = document.querySelector('tbody');
let lab, images, editing;

function download(name, text, mime) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], {type: mime + ';charset=utf-8'}));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function filtered() {
  return filterFrames(lab.bus.log, el('query').value, el('dpt').value);
}

function monitor() {
  const frames = filtered();
  el('summary').textContent = frames.length + ' von ' + lab.bus.log.length + ' Telegrammen';
  el('csv').disabled = !frames.length;
  rows.replaceChildren();
  for (const frame of frames) {
    const row = rows.insertRow();
    for (const value of columns(frame)) row.insertCell().textContent = value;
  }
}

function update() {
  for (const [i, node] of lab.boards.entries()) {
    if (node.config.type !== 'actuator') continue;
    const output = el('devices').children[i].querySelector('output');
    output.classList.toggle('on', node.board.pin === 1);
    output.textContent = ['AUS','EIN'][node.board.pin] ?? 'Hochohmig';
  }
  monitor();
}

async function send(node) {
  el('lab').inert = true;
  el('count').textContent = 'Übertragung läuft …';
  status.textContent = '';
  try {
    let start = performance.now();
    for (const _ of lab.pulse(node.board)) {
      if (performance.now() - start > 12) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        start = performance.now();
      }
    }
    update();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    el('lab').inert = false;
    el('count').textContent = lab.boards.length + ' Geräte · 2 MHz';
  }
}

function render() {
  status.textContent = '';
  el('devices').replaceChildren();
  el('count').textContent = lab.boards.length + ' Geräte · 2 MHz';
  for (const [i,node] of lab.boards.entries()) {
    const {type,address,group,temperature} = node.config;
    const card = el('device').content.firstElementChild.cloneNode(true);
    card.dataset.type = type;
    card.querySelector('small').textContent = address + ' → ' + group;
    card.querySelector('h2').textContent = types[type];
    card.querySelector('.edit').onclick = () => openEditor(i);
    const action = card.querySelector('.action');
    if (type === 'actuator') {
      action.append(document.createElement('output'));
    } else {
      const button = document.createElement('button');
      button.className = 'primary';
      button.textContent = type === 'button' ? 'Drücken' : 'Senden';
      if (type === 'sensor') {
        const input = document.createElement('input');
        input.type = 'number';
        input.setAttribute('aria-label', 'Temperatur in °C für ' + address);
        input.required = true;
        input.step = 'any';
        input.min = '-273';
        input.max = '670760.96';
        input.value = temperature;
        input.onchange = () => {
          if (input.checkValidity()) lab.edit(i, {...node.config,temperature:input.valueAsNumber});
        };
        button.onclick = () => {
          if (!input.reportValidity()) return;
          input.onchange();
          send(node);
        };
        action.append(input, ' °C');
      } else button.onclick = () => send(node);
      action.append(button);
    }
    el('devices').append(card);
  }
  update();
}

function suggestGroup() {
  const sensor = el('type').value === 'sensor';
  const match = lab.devices.find(d => (d.type === 'sensor') === sensor);
  let group = match?.group ?? (sensor ? '2/0/1' : '1/0/1');
  for (let i = 1; !match && lab.devices.some(d => d.group === group); i++) group = '1/0/' + i;
  el('group').value = group;
}

function openEditor(index) {
  editing = index;
  const device = lab.devices[index];
  el('title').textContent = device ? 'Gerät bearbeiten' : 'Gerät hinzufügen';
  el('type').disabled = Boolean(device);
  el('type').value = device?.type ?? 'button';
  el('address').value = device?.address ?? lab.nextAddress();
  if (device) el('group').value = device.group;
  else suggestGroup();
  el('remove').hidden = !device;
  el('error').textContent = '';
  editor.showModal();
}

el('settings').onsubmit = event => {
  event.preventDefault();
  const type = el('type').value;
  const config = { type, address:el('address').value.trim(), group:el('group').value.trim() };
  if (type === 'sensor') config.temperature = lab.devices[editing]?.temperature ?? 21.5;
  try {
    if (editing === undefined) lab.add(config);
    else lab.edit(editing,config);
    editor.close();
    render();
  } catch (error) {
    el('error').textContent = error.message;
  }
};
el('cancel').onclick = () => editor.close();
el('remove').onclick = () => {
  lab.remove(editing);
  editor.close();
  render();
};
el('add').onclick = () => openEditor();
el('type').onchange = suggestGroup;
el('query').oninput = el('dpt').onchange = monitor;
el('clear').onclick = () => { lab.bus.log.length = 0; monitor(); };
el('csv').onclick = () => download('knx-monitor.csv',csv(filtered()),'text/csv');
el('save').onclick = () => download('knx-projekt.json',exportProject(lab.devices),'application/json');
el('load').onclick = () => el('file').click();

function start(devices) {
  lab = new Lab(...images, devices);
  el('query').value = el('dpt').value = '';
  render();
}
el('reset').onclick = () => start(lab.devices);
el('file').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 65536) throw Error('Maximal 64 KiB pro Projekt.');
    el('lab').inert = true;
    start(importProject(await file.text()));
  } catch (error) {
    status.textContent = 'Projekt nicht geladen. ' + error.message;
  } finally {
    el('lab').inert = false;
  }
};

try {
  for (const [key,label] of Object.entries(types)) el('type').add(new Option(label,key));
  for (const name of headings) {
    const th = document.createElement('th');
    th.textContent = name;
    document.querySelector('thead tr').append(th);
  }
  images = await Promise.all(['button','actuator','sensor'].map(async name => {
    const response = await fetch('./examples/knx/' + name + '.hex');
    if (!response.ok) throw Error(name + ' · HTTP ' + response.status);
    return parseHex(await response.text());
  }));
  start();
  el('lab').hidden = false;
} catch (error) {
  status.textContent = 'Start fehlgeschlagen · ' + error.message;
}
