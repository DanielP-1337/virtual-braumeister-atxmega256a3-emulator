import { parseHex } from '../src/hex.mjs';
import { columns } from '../boards/knx/project.mjs';
import { Pair } from '../boards/knx/pair.mjs';
import { developerPanel } from './knx-developer.mjs';
import { encode, unpack, randomKey } from './knx-signal.mjs';
import { invitation, negotiate } from './knx-rtc.mjs';
import { qr, readAnswer, clearQR } from './knx-qr.mjs';

const el = id => document.getElementById(id);
const hash = location.hash;
history.replaceState(null,'',location.pathname);
let settings, session, panel, current, reconnectKey, retryTimer, finished = false;
const status = message => { el('connection').textContent = message; };
const view = {
  processor(node) { panel.processor(node); },
  stop() { panel.stop(); },
  refresh() { panel.refresh(); },
  frame(packet,frame) {
    const fields = columns({...frame,bytes:packet.bytes,cycle:0});
    const rows = document.querySelector('tbody');
    const row = rows.insertRow(0);
    for (const field of [packet.seq,fields[1],fields[2],fields[4],fields[5],fields[7]]) {
      row.insertCell().textContent = field;
    }
    if (rows.rows.length > 100) rows.deleteRow(-1);
  },
  output(pin) {
    el('pin').textContent = pin === null ? 'Rückmeldung ausstehend' : '1.1.2 · PC0 '+(pin ? 'EIN' : 'AUS');
    el('pin').classList.toggle('on',pin === 1);
  },
};

function detach() {
  clearTimeout(retryTimer);
  const old = current;
  current = null;
  old?.close();
  clearQR();
  session?.suspend();
  el('connected').hidden = true;
}

function end(message) {
  finished = true;
  detach();
  settings = reconnectKey = null;
  status(message);
  el('leave').hidden = true;
  el('retry').hidden = false;
}

function leave() {
  if (current?.channel.readyState === 'open') current.channel.send('{"kind":"bye"}');
  end('Sitzung beendet.');
}
el('leave').onclick = leave;
window.addEventListener('pagehide',leave);

function connect(retry = 0) {
  if (finished) return;
  const {host,manual} = settings;
  const until = retry ? Date.now()+25000 : settings.until;
  const controller = new AbortController();
  // Host candidates only. No public STUN service and no TURN relay.
  const pc = new RTCPeerConnection({iceServers:[]});
  const channel = pc.createDataChannel('knx-v6',{negotiated:true,id:0,ordered:true});
  let timer, watchdog, lastSeen, awaiting, welcomed = false, recovering = false;
  const link = current = {channel,send,close() {
    clearInterval(watchdog);
    clearTimeout(timer);
    controller.abort();
    channel.close();
    pc.close();
  }};

  function lost(reason) {
    if (current !== link) return;
    if (manual || !reconnectKey || (!sessionWasReady && retry >= 3)) return end(reason);
    detach();
    const next = sessionWasReady ? 1 : retry+1;
    status('Verbindung unterbrochen · Neuer Versuch '+next+' von 3 …');
    retryTimer = setTimeout(() => connect(next),next*1000);
  }
  let sessionWasReady = false;
  function send(packet) {
    if (current !== link) return;
    try {
      if (channel.readyState !== 'open' || channel.bufferedAmount > 65536) throw Error();
      channel.send(JSON.stringify(packet));
      if (packet.kind === 'write') awaiting = Date.now();
    } catch { lost('Datenkanal unterbrochen. Bitte neu koppeln.'); }
  }

  function ready() {
    clearTimeout(timer);
    sessionWasReady = true;
    el('connected').hidden = false;
    el('leave').textContent = 'Sitzung beenden';
    status('Verbunden · WebRTC direkt · '+session.config.address+' → 1/0/1');
    session.resume();
  }

  const expired = () => lost('Zeit abgelaufen. Prüfe das gemeinsame WLAN und erstelle einen neuen QR-Code.');
  timer = setTimeout(expired,Math.max(0,until-Date.now()));
  channel.onclose = () => lost('Direktverbindung beendet.');
  channel.onerror = () => lost('WebRTC-Datenkanal unterbrochen.');
  pc.onconnectionstatechange = () => {
    if (current !== link) return;
    if (pc.connectionState === 'failed') return lost('Keine direkte Verbindung. Prüfe WLAN und Geräteisolation.');
    if (!sessionWasReady) return;
    if (pc.connectionState === 'disconnected') {
      recovering = true;
      status('WLAN unterbrochen · Warte auf WebRTC …');
      session.suspend();
      el('connected').hidden = true;
    } else if (pc.connectionState === 'connected' && recovering) {
      recovering = false;
      lastSeen = Date.now();
      if (host) ready();
      else send({kind:'sync'});
    }
  };

  channel.onopen = () => {
    if (current !== link) return;
    if (Date.now() > until) return expired();
    controller.abort();
    clearQR();
    clearTimeout(timer);
    timer = setTimeout(expired,10000);
    status('Direktverbindung steht · Gruppenwert wird abgeglichen …');
    lastSeen = Date.now();
    watchdog = setInterval(() => {
      if (Date.now()-lastSeen > 18000 || (awaiting && Date.now()-awaiting > 10000)) {
        return lost('Gegenstelle antwortet nicht mehr.');
      }
      send({kind:'ping'});
    },5000);
    if (!host) send({kind:'hello'});
  };

  channel.onmessage = ({data}) => {
    if (current !== link) return;
    try {
      if (typeof data !== 'string' || data.length > 512) throw Error();
      const p = JSON.parse(data);
      lastSeen = Date.now();
      if (p.kind === 'bye') return end('Die Gegenstelle hat die Sitzung beendet.');
      if (p.kind === 'ping') return send({kind:'pong'});
      if (p.kind === 'pong') return;
      if (!welcomed) {
        if (host && p.kind === 'hello') {
          // A copied invitation cannot join a later reconnect.
          if (!manual) reconnectKey ??= randomKey();
          send({kind:'welcome',resume:manual ? null : encode(reconnectKey)});
          welcomed = true;
          return ready();
        }
        if (!host && p.kind === 'welcome') {
          if (!manual) {
            if (!/^[\w-]{43}$/.test(p.resume)) throw Error();
            reconnectKey = unpack(p.resume);
          }
          welcomed = true;
          return;
        }
        throw Error();
      }
      if (host && p.kind === 'sync') return session.report(true);
      session.receive(p);
      if (!host) {
        if (!session.node.pending) awaiting = 0;
        if (!session.established && !recovering) ready();
      }
    } catch (error) {
      console.error('KNX · Verarbeitung fehlgeschlagen',error.name);
      end('Busdaten konnten nicht verarbeitet werden. Sitzung beendet.');
    }
  };

  if (!retry) status(host ? 'Sitzung wird vorbereitet …' : 'Verbindung mit dem Notebook wird aufgebaut …');
  negotiate(pc,{...settings,until,retry,secret:reconnectKey ?? settings.secret},{
    qr(text,deadline) {
      qr(text,deadline);
      status(host ? 'Warte auf das Handy …' : 'Warte auf die Bestätigung am Notebook …');
    },
    readAnswer,
  },controller.signal,lost).catch(() => {
    if (!controller.signal.aborted) lost('Kopplung fehlgeschlagen. Prüfe WLAN und Browser oder nutze den LAN-Modus.');
  });
}

try {
  settings = invitation(hash);
  if (!window.isSecureContext || !window.RTCPeerConnection || !crypto.subtle) throw Error('Bitte HTTPS und einen aktuellen WebRTC-Browser verwenden.');
  el('role').textContent = settings.host ? 'Schaltaktor · 1.1.2' : 'Taster · 1.1.1';
  el('send').hidden = settings.host;
  el('privacy').textContent = settings.manual ? 'Lokale Kopplung über zwei QR-Codes. Kamerabilder bleiben im Browser.' :
    'Nur zur Kopplung und Wiederverbindung sieht der öffentliche EMQX-Broker IP-Adressen und verschlüsselte Verbindungsdaten. Die Telegramme laufen direkt über WebRTC.';
  const images = await Promise.all(['button','actuator','sensor'].map(async name => {
    const response = await fetch('./examples/knx/'+name+'.hex');
    if (!response.ok) throw Error('Demo-Firmware fehlt.');
    return parseHex(await response.text());
  }));
  if (!finished) {
    session = new Pair(images,settings.host,view,packet => current?.send(packet));
    panel = developerPanel(session);
    el('send').onclick = () => {
      try { session.send(); } catch { end('Tasterfehler. Bitte neu koppeln.'); }
    };
    connect();
  }
} catch (error) { end(error.message); }
