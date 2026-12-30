import { profiles, limit } from '../boards/knx/multibus.mjs';
import { decode } from '../boards/knx/bus.mjs';
import { columns } from '../boards/knx/project.mjs';
import { developerPanel } from './knx-developer.mjs';

const el = id => document.getElementById(id);
function tag(name,text) {
  const item = document.createElement(name);
  if (text !== undefined) item.textContent = text;
  return item;
}

const number = i => String(i+1).padStart(2,'0');
const state = pin => pin === 1 ? 'EIN' : pin === 0 ? 'AUS' : '…';

export function renderBus(station,host) {
  const debug = developerPanel(station);
  const rows = document.querySelector('tbody');
  let page = 0;
  const device = () => station.device;
  const profile = () => profiles[device().profile];

  function press(i) {
    if (profile().type === 'sensor' && !el('temperature').reportValidity()) return;
    try {
      el('notice').textContent = '';
      station.press(i,el('temperature').valueAsNumber);
    } catch (e) { error(e.message); }
  }

  function showPage(index) {
    page = index;
    const size = profile().page ?? profile().count;
    Array.from(el('channels').children).forEach((item,i) => {
      item.hidden = Math.floor(i/size) !== page;
    });
    Array.from(el('levels').children).forEach((button,i) =>
      button.setAttribute('aria-pressed',String(i === page)));
  }

  function controls() {
    const {type,title,page:size,count} = profile();
    el('identity').textContent = (host ? 'Gastgeber' : 'Mein Gerät')+' · '+device().address;
    el('profile').textContent = title;
    el('panel').className = type;
    el('sample').hidden = type !== 'sensor';
    el('pin').hidden = type !== 'actuator';
    el('send').hidden = type === 'actuator';
    el('send').textContent = type === 'sensor' ? 'Senden' : 'Drücken';
    el('hint').textContent = type === 'actuator' ? 'Ausgänge der AVR-Firmware · PC0 pro Kanal' :
      type === 'sensor' ? 'DPT 9.001 · Temperaturwert senden' : 'Tasten zeigen den letzten Gruppenwert. Mehrere Tasten sind gleichzeitig bedienbar.';
    el('channels').replaceChildren();
    el('levels').replaceChildren();
    el('channel').replaceChildren();
    device().channels.forEach(({label,group},i) => {
      el('channel').add(new Option(number(i)+' · '+label,i));
      const key = tag(type === 'actuator' ? 'div' : 'button');
      key.dataset.index = i;
      key.append(tag('small',number(i)),tag('b',label),tag('span',group),tag('strong'));
      if (type !== 'actuator') {
        // Each releasing finger produces one pulse. Ignore its synthetic click.
        let touch = false;
        key.onpointerdown = e => { touch = e.pointerType === 'touch'; };
        key.onpointerup = e => { if (e.pointerType === 'touch') press(i); };
        key.onclick = e => {
          if (!touch || e.detail === 0) press(i);
        };
      }
      el('channels').append(key);
    });
    if (size) {
      for (let i=0;i<count/size;i++) {
        const tab = tag('button','Ebene '+(i+1));
        tab.onclick = () => showPage(i);
        el('levels').append(tab);
      }
    }
    showPage(0);
    el('display').textContent = type === 'sensor' ? 'Messwert senden' :
      type === 'actuator' ? 'Schaltausgänge' : 'Tastenfeld';
  }

  function refresh() {
    debug.refresh();
    station.nodes.forEach((node,i) => {
      const item = el('channels').children[i];
      const {type} = node.node.config;
      const pin = type === 'actuator' ? node.feedback : node.value;
      item.classList.toggle('on',type !== 'sensor' && pin === 1);
      const text = type === 'sensor' ? 'Senden' : node.pending ? '…' : state(pin);
      if (item.lastChild.textContent !== text) item.lastChild.textContent = text;
      if (type !== 'actuator') item.disabled = station.editing || node.pending || !!node.fault;
    });
  }

  function pins() {
    for (const d of station.members) {
      const item = el('member-'+d.id);
      if (!item || profiles[d.profile].type !== 'actuator') continue;
      const leds = item.querySelector('.leds');
      d.channels.forEach((channel,i) => {
        const pin = d.online ? d.pins[i] : null;
        const led = leds.children[i];
        led.className = pin === 1 ? 'lit' : pin === 0 ? 'off' : 'pending';
        led.title = channel.label+' · '+channel.group+' · '+state(pin);
      });
      item.querySelector('em').textContent = d.online ?
        d.pins.filter(x => x === 1).length+' / '+d.channels.length+' EIN' : 'Offline';
    }
  }

  function roster() {
    const devices = station.members;
    el('count').textContent = devices.filter(d => d.online).length+' online';
    el('invite').disabled = devices.length >= limit;
    el('topology').replaceChildren(...devices.map(d => {
      const item = tag('div');
      item.className = 'member';
      item.id = 'member-'+d.id;
      const description = tag('div');
      const badge = d.id === device().id ? ' · Du' : '';
      description.append(tag('small',d.address+badge),tag('b',profiles[d.profile].title));
      const side = tag('em',d.online ? (d.id === 0 ? 'Host' : 'Direkt') : 'Offline');
      item.append(description,side);
      if (profiles[d.profile].type === 'actuator') {
        const leds = tag('div');
        leds.className = 'leds';
        leds.append(...d.channels.map(() => tag('i')));
        item.append(leds);
      }
      return item;
    }));
    pins();
  }

  function animate(frame) {
    const source = station.members.find(d => d.address === frame.source);
    if (!source || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = el('member-'+source.id);
    start.animate([{background:'#ffda81'},{background:'#eff6f3'}],550);
    for (const d of station.members) {
      if (!d.online || profiles[d.profile].type !== 'actuator' ||
          !d.channels.some(c => c.group === frame.group)) continue;
      const dest = el('member-'+d.id);
      dest.animate([{background:'#8ae8c5'},{background:'#eff6f3'}],{duration:500,delay:350});
      const dot = tag('i');
      dot.className = 'pulse';
      start.append(dot);
      const distance = dest.offsetTop-start.offsetTop;
      dot.animate([{transform:'translate(18px,0)'},{transform:'translate(0,0)',offset:0.15},
        {transform:'translate(0,'+distance+'px)',offset:0.85},
        {transform:'translate(18px,'+distance+'px)'}],450).onfinish = () => dot.remove();
    }
  }

  function append(packet,frame) {
    const values = columns({...frame,...packet,cycle:0});
    const row = rows.insertRow(0);
    for (const field of [packet.seq,values[1],packet.index+1,values[2],...values.slice(4)]) {
      row.insertCell().textContent = field;
    }
    if (rows.rows.length > 100) rows.deleteRow(-1);
    el('history').textContent = rows.rows.length+' / 100';
    el('route').textContent = frame.source+' → '+frame.group+' · '+values[5];
  }

  function error(message) {
    el(el('editor').open ? 'error' : 'notice').textContent = message;
    el('apply').disabled = false;
  }

  el('send').onclick = () => press(station.selected);
  el('channel').onchange = () => station.select(el('channel').selectedIndex);
  return {
    stop:debug.stop,refresh,pins,roster,error,
    processor(node) { debug.processor(node); refresh(); },
    ready(changed) {
      el('connected').hidden = false;
      el('invite').hidden = !host;
      el('connection').textContent = host ? 'Gastgeber · WebRTC · bis zu '+limit+' Geräte' :
        'Verbunden · WebRTC direkt zum Gastgeber';
      if (el('editor').open) el('editor').close();
      if (changed) controls();
      rows.replaceChildren();
      el('history').textContent = '0 / 100';
      for (const packet of station.log) append(packet,decode(packet.bytes));
      roster();
    },
    frame(packet,frame) {
      append(packet,frame);
      animate(frame);
      const channel = device().channels.find(c => c.group === frame.group);
      if (channel) {
        const value = frame.dpt === '9.001' ? frame.value+' °C' : state(frame.value);
        el('display').textContent = channel.label+' · '+value;
      }
    },
  };
}
