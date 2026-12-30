import { parseHex } from '../src/hex.mjs';
import { MultiBus, preset, profiles } from '../boards/knx/multibus.mjs';
import { Station } from '../boards/knx/station.mjs';
import { invitation } from './knx-rtc.mjs';
import { qr, readAnswer, clearQR } from './knx-qr.mjs';
import { BusLink } from './knx-bus-link.mjs';
import { renderBus } from './knx-bus-view.mjs';

const el = id => document.getElementById(id);
const hash = location.hash;
history.replaceState(null,'',location.pathname);
const host = hash === '#start' || hash === '#manuell';
const links = new Map();
let station,room,guest,pending,nextID = 1,closed = false;
const note = message => { el('notice').textContent = message; };

function hideInvite() {
  pending = null;
  clearQR();
  el('invitation').close();
}

function cancelInvite() {
  const link = pending;
  hideInvite();
  link?.close('Einladung abgebrochen.');
}

function end(message) {
  if (closed) return;
  closed = true;
  cancelInvite();
  guest?.close(message);
  for (const link of links.values()) link.close(message);
  station?.pause();
  el('editor').close();
  for (const id of ['connected','invite','leave']) el(id).hidden = true;
  el('connection').textContent = message;
}
el('leave').onclick = () => end('Sitzung beendet.');
window.addEventListener('pagehide',() => end('Sitzung beendet.'));

function invite(settings,config) {
  const id = nextID++;
  const link = new BusLink(settings,{
    qr(text,until) {
      qr(text,until);
      el('method').textContent = 'Auf dem nächsten Gerät öffnen · '+profiles[config.profile].title+' · '+config.address;
      el('invite-note').textContent = '';
    },
    readAnswer,
    ready() {
      if (pending === link) {
        hideInvite();
        links.set(id,link);
        room.configure(id,config);
        note(config.address+' verbunden.');
      } else room.resume(id);
    },
    receive(packet) { room.handle(id,packet); },
    offline() { room.offline(id); },
    end(reason) {
      if (closed) return;
      if (pending === link) {
        hideInvite();
        note(reason);
      }
      if (links.delete(id)) {
        const address = room.members.get(id)?.address ?? config.address;
        room.remove(id);
        note(address+' getrennt · '+reason);
      }
    },
  });
  pending = link;
  link.connect();
}

function join(settings) {
  el('connection').textContent = 'WebRTC-Verbindung wird aufgebaut …';
  guest = new BusLink(settings,{
    qr(text,until) {
      el('invite-form').hidden = true;
      el('invite-title').textContent = 'Antwort am Gastgeber scannen';
      el('invitation').showModal();
      qr(text,until);
    },
    ready() {
      hideInvite();
      el('connection').textContent = 'Gruppen werden abgeglichen …';
    },
    receive(packet) { station.receive(packet); },
    offline(attempt) {
      station.pause();
      el('editor').close();
      el('connected').hidden = true;
      el('connection').textContent = 'Verbindung unterbrochen · Neuer Versuch '+attempt+' von 3 …';
    },
    end,
  });
  guest.connect();
}

function createRoom() {
  room = new MultiBus((id,message) => {
    if (id !== 0) return links.get(id)?.send(message);
    // Keep the host on the same queued, serialized protocol as remote peers.
    const copy = structuredClone(message);
    queueMicrotask(() => { if (!closed) station.receive(copy); });
  });
  room.configure(0,preset('bank','1.1.2','1/0/1'));
}

function suggest() {
  const people = [...room.members.values()];
  const type = el('invite-profile').value;
  const second = profiles[type].page && people.some(d => profiles[d.profile].page && d.channels[0].group === '1/0/1');
  el('invite-group').value = type === 'sensor' ? '2/0/1' : second ? '1/0/13' : '1/0/1';
}

el('invite').onclick = () => {
  let n = 1;
  while (station.members.some(d => d.address === '1.1.'+n)) n++;
  el('invite-address').value = '1.1.'+n;
  el('invite-profile').value = 'pad';
  el('method-select').value = hash;
  suggest();
  el('invite-note').textContent = '';
  el('invite-form').hidden = false;
  el('invitation').showModal();
};
el('invite-profile').onchange = suggest;
el('invite-form').onsubmit = event => {
  event.preventDefault();
  if (!host || pending) return;
  try {
    const config = preset(el('invite-profile').value,el('invite-address').value.trim(),el('invite-group').value.trim());
    room.validate(nextID,config);
    el('invite-form').hidden = true;
    el('invite-note').textContent = 'Einladung wird vorbereitet …';
    invite(invitation(el('method-select').value),config);
  } catch (e) {
    pending = null;
    el('invite-form').hidden = false;
    el('invite-note').textContent = e.message;
  }
};
el('cancel-invite').onclick = () => host ? cancelInvite() : end('Abgebrochen.');
el('invitation').oncancel = event => { event.preventDefault(); el('cancel-invite').click(); };

for (const id of ['type','invite-profile']) {
  for (const [value,{title}] of Object.entries(profiles)) el(id).add(new Option(title,value));
}

function mapping(channels) {
  el('mapping').replaceChildren(...channels.map(({label,group},i) => {
    const row = document.createElement('div');
    const n = document.createElement('small');
    n.textContent = i+1;
    row.append(n);
    for (const [title,value,len] of [['Name',label,24],['Gruppe',group,8]]) {
      const field = document.createElement('input');
      field.setAttribute('aria-label',title+' Kanal '+(i+1));
      field.maxLength = len;
      field.required = true;
      field.value = value;
      row.append(field);
    }
    return row;
  }));
}

el('edit').onclick = () => {
  const d = station.device;
  el('error').textContent = '';
  el('address').value = d.address;
  el('type').value = d.profile;
  el('base').value = d.channels[0].group;
  el('apply').disabled = false;
  mapping(d.channels);
  el('editor').showModal();
};
el('series').onclick = () => {
  try {
    const d = preset(el('type').value,el('address').value,el('base').value.trim());
    d.channels.forEach((c,i) => { el('mapping').children[i].lastChild.value = c.group; });
    el('error').textContent = '';
  } catch (e) { el('error').textContent = e.message; }
};
el('type').onchange = () => {
  const profile = el('type').value;
  el('base').value = profile === 'sensor' ? '2/0/1' : '1/0/1';
  mapping(preset(profile,el('address').value,el('base').value).channels);
};
el('settings').onsubmit = event => {
  event.preventDefault();
  if (station.editing || station.nodes.some(n => n.pending || n.inputBusy || n.running)) {
    return station.view.error('Laufende Firmware pausieren und die Übertragung abwarten.');
  }
  const channels = [...el('mapping').children].map(row => ({
    label:row.children[1].value.trim(), group:row.children[2].value.trim(),
  }));
  station.editing = el('apply').disabled = true;
  station.post({kind:'configure',config:{profile:el('type').value,address:el('address').value.trim(),channels}});
};
el('cancel').onclick = () => el('editor').close();

try {
  if (!window.isSecureContext || !window.RTCPeerConnection || !crypto.subtle) throw Error('Bitte HTTPS und einen aktuellen WebRTC-Browser verwenden.');
  const settings = invitation(hash);
  const images = await Promise.all(['button','actuator','sensor'].map(async name => {
    const response = await fetch('./examples/knx/'+name+'.hex');
    if (!response.ok) throw Error('Demo-Firmware fehlt.');
    return parseHex(await response.text());
  }));
  if (!closed) {
    station = new Station(images,packet => host ? room.handle(0,packet) : guest.send(packet));
    station.view = renderBus(station,host);
    if (host) {
      el('leave').textContent = 'Bus beenden';
      createRoom();
    } else join(settings);
  }
} catch (e) { end(e.message); }
