import { negotiate } from './knx-rtc.mjs';
import { encode, unpack, randomKey } from './knx-signal.mjs';

// Each guest has its own invitation, connection and private reconnect key.
// No guest can send on another guest's channel or select a sender ID.
export class BusLink {
  constructor(settings,events) {
    this.settings = settings;
    this.events = events;
    this.attempt = 0;
  }

  detach() {
    clearInterval(this.watchdog);
    clearTimeout(this.timer);
    this.abort?.abort();
    const pc = this.pc;
    this.pc = this.channel = null;
    pc?.close();
  }

  close(reason) {
    if (this.closed) return;
    this.closed = true;
    if (this.channel?.readyState === 'open') {
      try { this.channel.send('{"kind":"bye"}'); } catch { /* already closed */ }
    }
    this.detach();
    this.events.end(reason);
  }

  lost(reason) {
    if (!this.pc) return;
    this.detach();
    if (this.settings.manual || !this.key || ++this.attempt > 3) return this.close(reason);
    this.events.offline(this.attempt);
    this.timer = setTimeout(() => this.connect(),1000*this.attempt);
  }

  send(message) {
    try {
      if (this.channel?.readyState !== 'open' || this.channel.bufferedAmount > 262144) throw Error();
      this.channel.send(JSON.stringify(message));
      return true;
    } catch {
      queueMicrotask(() => this.lost('Datenkanal unterbrochen.'));
      return false;
    }
  }

  connect() {
    if (this.closed) return;
    const {host,manual} = this.settings;
    const until = this.attempt ? Date.now()+25000 : this.settings.until;
    const pc = this.pc = new RTCPeerConnection({iceServers:[]});
    const channel = this.channel = pc.createDataChannel('knx-bus-7',{negotiated:true,id:0,ordered:true});
    const abort = this.abort = new AbortController();
    const lost = reason => { if (this.pc === pc) this.lost(reason); };
    const expired = () => lost('Zeit abgelaufen. Bitte eine neue Einladung erstellen.');
    this.timer = setTimeout(expired,Math.max(0,until-Date.now()));
    let ready = false, lastSeen, windowStart = 0, count = 0;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') lost('Keine direkte Verbindung. Prüfe das WLAN.');
    };
    channel.onclose = channel.onerror = () => lost('Datenkanal getrennt.');
    channel.onopen = () => {
      if (this.pc !== pc) return;
      if (Date.now() > until) return expired();
      abort.abort();
      clearTimeout(this.timer);
      this.timer = setTimeout(expired,10000);
      lastSeen = Date.now();
      this.watchdog = setInterval(() => {
        if (Date.now()-lastSeen > 18000) return lost('Keine Antwort.');
        this.send({kind:'ping'});
      },5000);
      if (!host) this.send({kind:'hello'});
    };
    channel.onmessage = ({data}) => {
      if (this.pc !== pc) return;
      try {
        lastSeen = Date.now();
        if (typeof data !== 'string' || data.length > (host ? 5000 : 65536)) throw Error();
        if (lastSeen-windowStart > 1000) { count = 0; windowStart = lastSeen; }
        if (host && ++count > 64) throw Error();
        const p = JSON.parse(data);
        if (p.kind === 'bye') return this.close('Sitzung beendet.');
        if (p.kind === 'ping') return void this.send({kind:'pong'});
        if (p.kind === 'pong') return;
        if (!ready) {
          if (host && p.kind === 'hello') {
            if (!manual) this.key ??= randomKey();
            if (!this.send({kind:'welcome',resume:manual ? null : encode(this.key)})) return;
          } else if (!host && p.kind === 'welcome') {
            if (!manual) {
              if (!/^[\w-]{43}$/.test(p.resume)) throw Error();
              this.key = unpack(p.resume);
            }
          } else throw Error();
          clearTimeout(this.timer);
          ready = true;
          this.attempt = 0;
          this.events.ready();
          return;
        }
        this.events.receive(p);
      } catch { this.close('Ungültige Busdaten. Bitte neu verbinden.'); }
    };
    negotiate(pc,{...this.settings,until,retry:this.attempt,secret:this.key ?? this.settings.secret},
      this.events,abort.signal,lost).catch(() => {
        if (!abort.signal.aborted) lost('Kopplung fehlgeschlagen. Prüfe Browser und WLAN.');
      });
  }
}
