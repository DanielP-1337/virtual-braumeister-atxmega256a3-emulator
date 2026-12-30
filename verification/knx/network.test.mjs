import { MultiBus, preset } from '../../boards/knx/multibus.mjs';
import { Station } from '../../boards/knx/station.mjs';
import { Pair } from '../../boards/knx/pair.mjs';
import { invitation } from '../../web/knx-rtc.mjs';
import { encode, randomKey } from '../../web/knx-signal.mjs';
import { DeveloperNode, readFirmware } from '../../boards/knx/developer.mjs';
import { createServer } from 'node:http';
import { connect as connectTcp } from 'node:net';
import { Session } from '../../boards/knx/session.mjs';
import { start } from './relay.mjs';
import { EventEmitter, once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHex } from '../../src/hex.mjs';
import { NetworkNode } from '../../boards/knx/network.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
const images = ['button','actuator','sensor'].map(name =>
  parseHex(readFileSync(root+'examples/knx/'+name+'.hex','utf8')));

test('launcher reads the local LAN version without starting the server', t => {
  const page = readFileSync(root+'knx-network.html','utf8');
  const version = page.match(/<span id="knx-version">([^<]+)<\/span>/)?.[1];
  assert.ok(version);
  const shell = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';
  const args = ['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned',
    '-File',root+'scripts/knx/Start-KNX-Lab.ps1','-ShowVersion'];
  function title(...options) {
    const result = spawnSync(shell, [...args,...options], {encoding:'utf8',timeout:15000});
    if (result.error?.code === 'ENOENT') return t.skip('PowerShell unavailable');
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split(/\r?\n/).at(-1);
  }
  const current = title();
  if (current === undefined) return;
  assert.equal(current, 'KNX Virtual Lab '+version);
  const folder = mkdtempSync(join(tmpdir(), 'knx version '));
  t.after(() => rmSync(folder,{recursive:true,force:true}));
  for (const [html,expected] of [
    [page.replace('>'+version+'<','>v12.3.4-beta.1<'), 'KNX Virtual Lab v12.3.4-beta.1'],
    ['<span>LAN · v0.3</span>', 'KNX Virtual Lab v0.3'],
    ['<span id="knx-version">unbekannt</span>', 'KNX Virtual Lab'],
    [page+page, 'KNX Virtual Lab'],
  ]) {
    writeFileSync(join(folder,'knx-network.html'),html);
    assert.equal(title('-RepoPath',folder),expected);
  }
});

async function connect(t, server, type, address, group='1/0/1', token=server.token) {
  const config = {type,address,group,temperature:21.5};
  const node = new NetworkNode(images,config);
  const ws = new WebSocket(server.url.replace('http:', 'ws:')+'/bus',{headers:{Origin:server.url}});
  t.after(() => { if (ws.readyState === WebSocket.OPEN) ws.close(); });
  const queue = [];
  let wake;
  ws.onmessage = event => {
    queue.push(JSON.parse(event.data));
    wake?.();
  };
  const send = packet => ws.send(JSON.stringify(packet));
  async function next(kind) {
    for (;;) {
      if (!queue.length) await new Promise((resolve,reject) => {
        const timer = setTimeout(() => reject(Error('Missing '+kind+' on '+address)),3000);
        wake = () => {clearTimeout(timer);resolve();};
      });
      const packet = queue.shift();
      if (packet.kind === kind) return packet;
      if (!['members','pc0'].includes(packet.kind)) throw Error(JSON.stringify(packet));
    }
  }
  await new Promise((resolve,reject) => {
    ws.onopen = resolve;
    ws.onerror = e => reject(e.error);
  });
  send({...config,token});
  return {node,ws,send,next,async ready() {
    const data = await next('ready');
    if (data.frame) node.receive(data.frame);
  },async read() {
    return node.receive(await next('frame'));
  }};
}

test('loopback relay drives two separate AVR instances and replays after reconnect', {timeout:20000}, async t => {
  const server = await start(t);
  for (const path of ['/','/web/knx-network.mjs','/boards/knx/network.mjs','/boards/knx/session.mjs','/examples/knx/sensor.hex']) {
    assert.equal((await fetch(server.url+path)).status,200);
  }
  for (const path of ['/scripts/knx/server.py','/README.md','/web/app.mjs']) {
    assert.equal((await fetch(server.url+path)).status,404);
  }
  const rejected = await connect(t,server,'button','1.1.1','1/0/1','wrong');
  assert.match((await rejected.next('error')).message,/Sitzungscode/);
  const key = await connect(t,server,'button','1.1.1');
  await key.ready();
  const lamp = await connect(t,server,'actuator','1.1.2');
  await lamp.ready();
  const duplicate = await connect(t,server,'button','1.1.1');
  assert.match((await duplicate.next('error')).message,/belegt/);
  const other = await connect(t,server,'actuator','1.1.3','1/0/2');
  await other.ready();
  key.send(key.node.send());
  await Promise.all([key.read(),lamp.read(),other.read()]);
  assert.equal(lamp.node.node.board.pin,1);
  assert.equal(other.node.node.board.pin,0);
  lamp.ws.close();
  await once(lamp.ws,'close');
  const back = await connect(t,server,'actuator','1.1.2');
  await back.ready();
  assert.equal(back.node.node.board.pin,1);
  const key2 = await connect(t,server,'button','1.1.4');
  await key2.ready();
  const simultaneous = key2.node.send();
  key.send(key.node.send());
  await Promise.all([key.read(),back.read(),key2.read()]);
  assert.equal(back.node.node.board.pin,0);
  key2.send(simultaneous);
  const result = key2.node.receive(await key2.next('retry'));
  key2.send(result.retry);
  await Promise.all([key.read(),back.read(),key2.read()]);
  assert.equal(back.node.node.board.pin,1);
  const sensor = await connect(t,server,'sensor','1.1.5','2/0/1');
  await sensor.ready();
  sensor.send(sensor.node.send(-10));
  assert.equal((await back.read()).value,-10);
  await key.read();
  assert.equal(back.node.node.board.pin,1);
  const bad = key.node.send();
  bad.bytes[8] ^= 1;
  key.send(bad);
  assert.match((await key.next('error')).message,/abgelehnt/);
});

// Abort a real TCP stream without a WebSocket close handshake. Only the
// connection under test passes through this loopback forwarding socket.
async function interruptible(t,server) {
  const target = new URL(server.url);
  const proxy = createServer();
  const links = new Set();
  t.after(() => {
    for (const socket of links) socket.destroy();
    proxy.close();
  });
  let current, downstream;
  proxy.on('upgrade',(request,socket,head) => {
    current = socket;
    const upstream = downstream = connectTcp(Number(target.port),target.hostname);
    for (const stream of [socket,upstream]) {
      links.add(stream);
      stream.on('error', () => stream.destroy());
      stream.on('close', () => {
        links.delete(stream);
        (stream === socket ? upstream : socket).destroy();
      });
    }
    const headers = {...request.headers,host:target.host};
    upstream.write('GET /bus HTTP/1.1\r\n' +
      Object.entries(headers).map(([k,v]) => k+': '+v+'\r\n').join('')+'\r\n');
    if (head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  proxy.listen(0,'127.0.0.1');
  await once(proxy,'listening');
  return {
    open: () => new WebSocket('ws://127.0.0.1:'+proxy.address().port+'/bus',
      {headers:{Origin:server.url}}),
    drop: () => current.resetAndDestroy(),
    pauseReplies: () => downstream.pause(),
    resumeReplies: () => downstream.resume(),
  };
}

function observe(t,open) {
  const events = new EventEmitter();
  const view = Object.fromEntries(['waiting','closed','ready','frame','members','outputs','syncing'].map(kind =>
    [kind,(...args) => events.emit(kind,...args)]));
  const session = new Session(images,open,view);
  t.after(() => session.leave());
  const next = kind => once(events,kind,{signal:AbortSignal.timeout(6000)});
  return {session,next,events};
}

test('button shows only current AVR feedback, scoped to each connected actuator', {timeout:12000}, async t => {
  const server = await start(t);
  const open = () => new WebSocket(server.url.replace('http:', 'ws:')+'/bus',{headers:{Origin:server.url}});
  const lamp = observe(t,open);
  const ready = lamp.next('ready');
  lamp.session.join({type:'actuator', address:'1.1.2',group:'1/0/1'},server.token);
  await ready;
  const other = await connect(t,server,'actuator','1.1.3','1/0/2');
  await other.ready();
  const slow = await connect(t,server,'actuator','1.1.4');
  await slow.ready();
  const key = observe(t,open);
  const seen = [];
  key.events.on('frame', packet => seen.push(packet.seq));
  const outputs = [];
  key.events.on('outputs', states => outputs.push(states.map(d => [d.address,d.pin])));
  const initial = new Promise(resolve => key.events.on('outputs', states => {
    if (states[0]?.pin === 0) resolve();
  }));
  key.session.join({type:'button',address:'1.1.1',group:'1/0/1'},server.token);
  await initial;
  assert.deepEqual(outputs.at(-1),[['1.1.2',0],['1.1.4',null]]);
  for (const pin of [1,0]) {
    const confirmed = new Promise(resolve => key.events.on('outputs', states => {
      if (states[0]?.pin === pin) resolve();
    }));
    key.session.send();
    await slow.read();
    await confirmed;
    assert.deepEqual(outputs.at(-2),[['1.1.2',null],['1.1.4',null]]);
    assert.deepEqual(outputs.at(-1),[['1.1.2',pin],['1.1.4',null]]);
  }
  const updated = key.next('outputs');
  slow.send({kind:'pc0',seq:1,pin:1}); // delayed reply to the previous switch
  slow.send({kind:'pc0',seq:2,pin:slow.node.node.board.pin});
  await updated;
  assert.deepEqual(outputs.at(-1),[['1.1.2',0],['1.1.4',0]]);
  const left = key.next('outputs');
  slow.ws.close();
  await left;
  assert.deepEqual(outputs.at(-1),[['1.1.2',0]]);
  const synced = key.next('outputs');
  key.session.check();
  await synced;
  assert.deepEqual(outputs.at(-1),[['1.1.2',0]]);
  assert.deepEqual(seen,[1,2]);
});

test('only an actuator can report its own matching output', async t => {
  const server = await start(t);
  const key = await connect(t,server,'button','1.1.1');
  await key.ready();
  key.send({kind:'pc0',seq:0,pin:0});
  assert.match((await key.next('error')).message,/PC0/);
  for (const [seq,pin] of [[1,1],[0,1],[0,false]]) {
    const lamp = await connect(t,server,'actuator','1.1.2');
    await lamp.ready();
    lamp.send({kind:'pc0',seq,pin});
    assert.match((await lamp.next('error')).message,/PC0/);
  }
});

test('an abrupt TCP loss restores the latest group value through the actuator firmware', {timeout:15000}, async t => {
  const server = await start(t);
  const key = await connect(t,server,'button','1.1.1');
  await key.ready();
  const link = await interruptible(t,server);
  const {session,next} = observe(t,link.open);
  const ready = next('ready');
  session.join({type:'actuator',address:'1.1.2',group:'1/0/1'},server.token);
  await ready;
  const previous = session.node;
  assert.equal(previous.node.board.pin,0);
  const waiting = next('waiting');
  link.drop();
  await waiting;
  const restored = next('frame');
  key.send(key.node.send());
  await key.read();
  const [packet,frame,pin] = await restored;
  assert.equal(packet.seq,1);
  assert.equal(frame.value,1);
  assert.equal(pin,1);
  assert.deepEqual(await key.next('pc0'),{kind:'pc0',address:'1.1.2',seq:1,pin:1});
  assert.notEqual(previous,session.node);
  assert.equal(previous.node.board.pin,0);
  const nextFrame = next('frame');
  key.send(key.node.send());
  await key.read();
  assert.equal((await nextFrame)[2],0);
  assert.equal(session.node.sequence,2);
});

test('manual cancellation stops reconnect and initial address conflicts stay manual', async t => {
  const server = await start(t);
  const key = await connect(t,server,'button','1.1.1');
  await key.ready();
  const link = await interruptible(t,server);
  let attempts = 0;
  const {session,next} = observe(t,() => { attempts++; return link.open(); });
  const denied = next('closed');
  session.join({type:'actuator',address:'1.1.1',group:'1/0/1'},server.token);
  assert.match((await denied)[0],/belegt/);
  const ready = next('ready');
  session.join({type:'actuator',address:'1.1.2',group:'1/0/1'},server.token);
  await ready;
  const waiting = next('waiting');
  link.drop();
  await waiting;
  session.leave();
  await new Promise(resolve => setTimeout(resolve,1200));
  assert.equal(attempts,2);
  assert.equal(session.node,null);
});

test('a lost confirmation never repeats a switch press after reconnect', {timeout:15000}, async t => {
  const server = await start(t);
  const lamp = await connect(t,server,'actuator','1.1.2');
  await lamp.ready();
  const link = await interruptible(t,server);
  const {session,next} = observe(t,link.open);
  const ready = next('ready');
  session.join({type:'button',address:'1.1.1',group:'1/0/1'},server.token);
  await ready;
  link.pauseReplies();
  session.send();
  await lamp.read();
  assert.equal(lamp.node.node.board.pin,1);
  assert.equal(session.node.pending,true);
  const waiting = next('waiting');
  link.drop();
  await waiting;
  const [snapshot] = await next('frame');
  assert.equal(snapshot.seq,1);
  assert.equal(session.node.pending,false);
  const confirmed = next('frame');
  session.send();
  await lamp.read();
  assert.equal((await confirmed)[0].seq,2);
  assert.equal(lamp.node.node.board.pin,0);
});

test('simultaneous AVR presses toggle once each on both actuators', {timeout:20000}, async t => {
  const server = await start(t);
  const keys = [];
  const count = 30;
  const settled = [];
  for (let i=1; i<=count; i++) {
    const {session,next,events} = observe(t, () => new WebSocket(server.url.replace('http:', 'ws:')+'/bus',
      {headers:{Origin:server.url}}));
    const ready = next('ready');
    session.join({type:'button',address:'1.1.'+i,group:'1/0/1'},server.token);
    await ready;
    keys.push(session);
    settled.push(new Promise(resolve => {
      events.on('outputs', states => {
        if (session.node.sequence === count && states.length === 2 && states.every(d => d.pin === 0)) resolve();
      });
    }));
  }
  const lamps = await Promise.all(['1.1.31','1.1.32'].map(address => connect(t,server,'actuator',address)));
  await Promise.all(lamps.map(lamp => lamp.ready()));

  // Launch without yielding to the event loop: every sender sees the same sequence.
  for (const key of keys) key.send();
  const histories = await Promise.all(lamps.map(async lamp => {
    const sources = [];
    for (let i=1; i<=count; i++) {
      const frame = await lamp.read();
      assert.equal(lamp.node.sequence,i);
      assert.equal(lamp.node.node.board.pin,i % 2);
      lamp.send({kind:'pc0',seq:i,pin:lamp.node.node.board.pin});
      sources.push(frame.source);
    }
    return sources;
  }));
  await Promise.all(settled);
  assert.deepEqual(histories[0],histories[1]);
  assert.deepEqual(new Set(histories[0]),new Set(keys.map(key => key.config.address)));
  for (const key of keys) {
    assert.ok(key.node.retries <= 1);
    assert.equal(key.node.pending,false);
    assert.equal(key.node.sequence,count);
  }
});

test('an unresponsive toggle blocks only its own group and loses its turn on timeout', {timeout:15000}, async t => {
  const server = await start(t);
  const clients = await Promise.all([
    connect(t,server,'button','1.1.1'), connect(t,server,'button','1.1.2'),
    connect(t,server,'actuator','1.1.3'), connect(t,server,'button','1.1.4','1/0/2'),
    connect(t,server,'actuator','1.1.5','1/0/2'),
  ]);
  const [key,stalled,light,otherKey,otherLight] = clients;
  await Promise.all(clients.map(client => client.ready()));
  const stale = stalled.node.send();
  key.send(key.node.send());
  await Promise.all(clients.map(client => client.read()));
  stalled.send(stale);
  await stalled.next('retry'); // Simulate a suspended tab, no response.
  key.send(key.node.send());
  otherKey.send(otherKey.node.send());
  const first = await otherLight.read();
  assert.equal(first.group,'1/0/2');
  assert.equal(otherLight.node.node.board.pin,1);
  await light.read();
  assert.equal(light.node.node.board.pin,1);
  await stalled.read(); // Monitor traffic from the unrelated group.
  assert.match((await stalled.next('error')).message,/Zustandsabgleich/);
  const released = await light.read();
  assert.equal(released.source,'1.1.1');
  assert.equal(light.node.node.board.pin,0);
});

test('a waking phone cannot switch on stale feedback or queue a tap for later', {timeout:12000}, async t => {
  const server = await start(t);
  const lamp = await connect(t,server,'actuator','1.1.2');
  await lamp.ready();
  const other = await connect(t,server,'button','1.1.3');
  await other.ready();
  const link = await interruptible(t,server);
  const {session,next,events} = observe(t,link.open);
  const ready = next('members');
  session.join({type:'button',address:'1.1.1',group:'1/0/1'},server.token);
  await ready;
  const states = [];
  events.on('syncing', busy => states.push(busy));
  link.pauseReplies();
  session.check(); // An earlier heartbeat may still be in flight when the phone wakes.
  other.send(other.node.send());
  await Promise.all([other.read(),lamp.read()]);
  assert.equal(lamp.node.node.board.pin,1);
  assert.equal(session.node.sequence,0);
  session.check({wake:true});
  session.send();
  assert.equal(session.node.pending,false);
  assert.deepEqual(states,[true]);
  const updated = next('syncing');
  link.resumeReplies();
  await updated;
  assert.deepEqual(states,[true,false]);
  assert.equal(session.node.sequence,1);
  const confirmed = next('frame');
  session.send();
  await lamp.read();
  assert.equal((await confirmed)[0].seq,2);
  assert.equal(lamp.node.node.board.pin,0);
});

test('wake during a pending switch waits for confirmation and refreshes once', {timeout:12000}, async t => {
  const server = await start(t);
  const lamp = await connect(t,server,'actuator','1.1.2');
  await lamp.ready();
  const link = await interruptible(t,server);
  const {session,next,events} = observe(t,link.open);
  const ready = next('members');
  session.join({type:'button',address:'1.1.1',group:'1/0/1'},server.token);
  await ready;
  const received = [];
  events.on('frame', (packet,frame,pin,disabled) => received.push([packet.seq,disabled]));
  link.pauseReplies();
  session.send();
  await lamp.read();
  assert.equal(session.node.pending,true);
  session.check({wake:true});
  session.check({wake:true});
  const updated = next('syncing');
  link.resumeReplies();
  assert.equal((await updated)[0],false);
  assert.equal(session.node.pending,false);
  assert.deepEqual(received,[[1,true]]);
  const confirmed = next('frame');
  session.send();
  await lamp.read();
  await confirmed;
  assert.deepEqual(received,[[1,true],[2,false]]);
  assert.equal(lamp.node.node.board.pin,0);
});

test('a silent receive outage is detected on wake and restores the current output', {timeout:18000}, async t => {
  const server = await start(t);
  const key = await connect(t,server,'button','1.1.1');
  await key.ready();
  const link = await interruptible(t,server);
  const {session,next} = observe(t,link.open);
  const ready = next('ready');
  session.join({type:'actuator',address:'1.1.2',group:'1/0/1'},server.token);
  await ready;
  const previous = session.node;
  link.pauseReplies(); // No WebSocket close event, TCP is still open.
  key.send(key.node.send());
  await key.read();
  assert.equal(session.socket.readyState,WebSocket.OPEN);
  assert.equal(previous.node.board.pin,0);
  const waiting = next('waiting');
  session.check({wake:true});
  await waiting;
  const [snapshot,,pin] = await next('frame');
  assert.equal(snapshot.seq,1);
  assert.equal(pin,1);
  assert.notEqual(session.node,previous);
  assert.equal(previous.node.board.pin,0);
});

test('a group snapshot repairs a missed frame once without broadcasting a second switch', {timeout:12000}, async t => {
  const server = await start(t);
  const key = await connect(t,server,'button','1.1.1');
  await key.ready();
  const {session,next,events} = observe(t, () => {
    const socket = new WebSocket(server.url.replace('http:', 'ws:')+'/bus',{headers:{Origin:server.url}});
    socket.addEventListener('message', event => {
      const packet = JSON.parse(event.data);
      if (packet.kind === 'frame' && packet.seq === 1) {
        event.stopImmediatePropagation();
        events.emit('missed');
      }
    });
    return socket;
  });
  const ready = next('ready');
  session.join({type:'actuator',address:'1.1.2',group:'1/0/1'},server.token);
  await ready;
  const node = session.node;
  const missed = next('missed');
  key.send(key.node.send());
  await Promise.all([missed,key.read()]);
  assert.equal(node.node.board.pin,0);
  const recovered = next('frame');
  session.check();
  const [snapshot,,pin] = await recovered;
  assert.equal(snapshot.seq,1);
  assert.equal(pin,1);
  assert.equal(session.node,node);
  const cycles = node.lab.cycle;
  const seen = [];
  events.on('frame', packet => seen.push(packet.seq));
  const synced = new Promise(resolve => {
    session.socket.addEventListener('message',event => {
      if (JSON.parse(event.data).kind === 'sync') resolve();
    });
  });
  session.check();
  await synced;
  assert.equal(node.lab.cycle,cycles);
  const changed = next('frame');
  key.send(key.node.send());
  await key.read();
  assert.equal((await changed)[2],0);
  assert.deepEqual(seen,[2]);
  assert.equal(key.node.sequence,2);
});

test('relay restart rejects the old code on both tabs and starts with an empty group', {timeout:20000}, async t => {
  const server = await start(t);
  const open = () => new WebSocket(server.url.replace('http:', 'ws:')+'/bus',{headers:{Origin:server.url}});
  const key = observe(t,open);
  const lamp = observe(t,open);
  async function join(token) {
    const ready = Promise.all([key.next('ready'),lamp.next('ready')]);
    key.session.join({type:'button',address:'1.1.1',group:'1/0/1'},token);
    lamp.session.join({type:'actuator',address:'1.1.2',group:'1/0/1'},token);
    await ready;
  }
  async function switchOn() {
    const frames = Promise.all([key.next('frame'),lamp.next('frame')]);
    key.session.send();
    const [echo,output] = await frames;
    assert.equal(echo[0].seq,1);
    assert.equal(output[2],1);
  }
  await join(server.token);
  await switchOn();
  const [fresh,keyError,lampError] = await Promise.all([
    server.restart(),key.next('closed'),lamp.next('closed')
  ]);
  assert.notEqual(fresh.token,server.token);
  for (const [message] of [keyError,lampError]) assert.match(message,/Sitzungscode/);
  await join(fresh.token);
  assert.equal(key.session.node.sequence,0);
  assert.equal(lamp.session.node.sequence,0);
  assert.equal(lamp.session.node.node.board.pin,0);
  await switchOn();
});

test('local HEX import, register stepping, pause and unsupported instruction diagnostics', async () => {
  const file = (text,name='local.hex') => new File([text],name);
  await assert.rejects(readFirmware(file(':02000000000000\n:00000001FF')),/checksum/);
  await assert.rejects(readFirmware(file(':020002000000FC\n:00000001FF')),/Resetvektor/);
  await assert.rejects(readFirmware({size:4194305}),/4 MiB/);
  // LDI r16, 0x2a / STS 0x2010, r16 / RJMP . (not a shipped demo).
  const data = await readFirmware(file(':080000000AE200931020FFCF7B\n:00000001FF'));
  const config = {type:'button',address:'1.1.1',group:'1/0/1'};
  const node = new DeveloperNode(images,config,data);
  assert.equal(node.cpu.pc,0);
  assert.equal(node.cpu.cycles,0);
  node.execute();
  assert.equal(node.cpu.steps,0);
  node.execute(true);
  assert.equal(node.cpu.steps,1);
  assert.equal(node.cpu.r[16],42);
  node.execute(true);
  assert.equal(node.cpu.pc,3);
  assert.equal(node.cpu.sram[16],42);
  node.running = true;
  node.execute();
  const stopped = node.cpu.cycles;
  assert.ok(stopped>100);
  node.running = false;
  node.execute();
  assert.equal(node.cpu.cycles,stopped);

  const invalid = await readFirmware(file(':02000000FFFF00\n:00000001FF'));
  const broken = new DeveloperNode(images,config,invalid);
  broken.running = true;
  broken.execute();
  assert.match(broken.fault,/PC 0x0/);
  assert.equal(broken.running,false);
  assert.equal(node.cpu.cycles,stopped);
});

function clockUntil(session,done) {
  session.node.running = true;
  for (let i=0;i<200 && !done();i++) session.execute();
  session.node.running = false;
  assert.ok(done(),session.node.fault || 'CPU did not reach expected state');
}

test('two developer CPUs load local HEX, buffer RX while paused and reset without an extra write', async t => {
  const server = await start(t);
  const open = () => new WebSocket(server.url.replace('http:', 'ws:')+'/bus',{headers:{Origin:server.url}});
  const key = observe(t,open), lamp = observe(t,open);
  for (const [client,type,address] of [[key,'button','1.1.1'],[lamp,'actuator','1.1.2']]) {
    const ready = client.next('ready');
    client.session.join({type,address,group:'1/0/1'},server.token);
    await ready;
    const firmware = await readFirmware(new File([readFileSync(root+'examples/knx/'+type+'.hex')],'own.hex'));
    client.session.useFirmware(firmware);
    assert.equal(client.session.node.cpu.cycles,0);
  }
  const toggle = async value => {
    const delivered = lamp.next('frame'), echo = key.next('frame');
    const before = lamp.session.node.cpu.cycles;
    key.session.send();
    clockUntil(key.session,()=>key.session.node.pending);
    await Promise.all([delivered,echo]);
    assert.ok(key.session.node.inputBusy);
    clockUntil(key.session,()=>!key.session.node.inputBusy);
    assert.equal(lamp.session.node.cpu.cycles,before);
    assert.equal(lamp.session.node.feedback,null);
    assert.equal(lamp.session.node.node.port.queue.length,9);
    clockUntil(lamp.session,()=>lamp.session.node.feedback===value);
    assert.deepEqual(lamp.session.node.trace.slice(-9).map(e=>e.byte),key.session.node.lastFrame.bytes);
  };
  await toggle(1);
  assert.equal(key.session.node.trace.filter(e=>e.direction==='TX').length,18);
  assert.equal(lamp.session.node.trace.filter(e=>e.direction==='RX').length,9);
  const reset = lamp.session.firmware;
  lamp.session.useFirmware(reset);
  assert.equal(lamp.session.node.cpu.pc,0);
  assert.equal(lamp.session.node.feedback,null);
  assert.equal(lamp.session.node.sequence,1);
  clockUntil(lamp.session,()=>lamp.session.node.feedback===1);
  await toggle(0);
  assert.equal(key.session.node.sequence,2);
  key.session.useFirmware(null);
  lamp.session.useFirmware(null);
  const again = lamp.next('frame');
  key.session.send();
  await again;
  assert.equal(lamp.session.node.feedback,1);
  assert.equal(lamp.session.node.sequence,3);
});

test('debugger limits RX backlog and does not pulse arbitrary firmware a second time on conflict', async t => {
  const config = {type:'actuator',address:'1.1.2',group:'1/0/1'};
  const lamp = new DeveloperNode(images,config,{});
  const bytes = [188,17,1,8,1,225,0,129,58];
  for (let seq=1;seq<=100;seq++) lamp.receive({seq,bytes});
  assert.equal(lamp.cpu.cycles,0);
  assert.equal(lamp.node.port.queue.length,32*9);
  assert.match(lamp.fault,/Empfangspuffer/);

  const server = await start(t);
  const key = await connect(t,server,'button','1.1.1');
  await key.ready();
  const first = key.node.send();
  key.send(first);
  await key.read();
  key.send({...first,retry:false});
  assert.equal((await key.next('conflict')).frame.seq,1);
  key.send(key.node.send());
  await key.read();
  assert.equal(key.node.sequence,2);
});

test('developer reconnect retains the image, pauses at zero and buffers the latest group only', {timeout:12000}, async t => {
  const server = await start(t);
  const key = await connect(t,server,'button','1.1.1');
  await key.ready();
  const link = await interruptible(t,server);
  const {session,next} = observe(t,link.open);
  const ready = next('ready');
  session.join({type:'actuator',address:'1.1.2',group:'1/0/1'},server.token);
  await ready;
  const firmware = {image:images[1],name:'actuator-test.hex'};
  session.useFirmware(firmware);
  session.node.running = true;
  session.execute();
  const waiting = next('waiting');
  link.drop();
  await waiting;
  const restored = next('frame');
  key.send(key.node.send());
  await key.read();
  await restored;
  assert.equal(session.node.firmware,firmware);
  assert.equal(session.node.running,false);
  assert.equal(session.node.cpu.steps,0);
  assert.equal(session.node.node.port.queue.length,9);
  clockUntil(session,()=>session.node.feedback===1);
  assert.equal(session.node.sequence,1);
});

test('developer sensor uses signed samples, preserves the step boundary and bounds the UART monitor', () => {
  const sensor = new DeveloperNode(images,{type:'sensor',address:'1.1.3',group:'2/0/1',temperature:21.5},{});
  for (let seq=1;seq<=7;seq++) {
    sensor.send(-10);
    sensor.running = true;
    let packet;
    for (let i=0;i<100 && !packet;i++) packet = sensor.execute();
    assert.equal(sensor.receive({...packet,seq}).value,-10);
    for (let i=0;i<100 && sensor.inputBusy;i++) sensor.execute();
  }
  assert.equal(sensor.trace.length,128);
  assert.ok(sensor.trace.some(e=>e.direction==='RX'));
  assert.ok(sensor.trace.some(e=>e.direction==='TX'));
  assert.equal(sensor.fault,'');
});

test('QR invitations reject expired, malformed and future timestamps', () => {
  const {secret,until} = invitation('#start');
  const code = encode(secret);
  assert.deepEqual(invitation('#join='+until+'.'+code).secret,secret);
  for (const hash of ['', '#join=1234.'+code, '#join='+until+'.bad',
    '#join='+(Date.now()-1)+'.'+code,'#offer='+(until+600000)+'.'+code]) {
    assert.throws(() => invitation(hash),/abgelaufen/);
  }
});

test('direct AVR pair restores one missed receipt without replay, even across a firmware reset', () => {
  const writes = [], reports = [], log = [];
  const view = {processor(){},refresh(){},stop(){},output(){},frame(packet){ log.push(packet.seq); }};
  const host = new Pair(images,true,view,p => reports.push(p));
  const guest = new Pair(images,false,view,p => writes.push(p));
  host.resume();
  guest.receive(reports.shift());
  guest.resume();
  guest.send();
  host.receive(writes[0]);
  assert.equal(host.node.feedback,1);
  assert.equal(guest.busy,true);
  reports.length = 0;
  guest.suspend();
  host.suspend();
  guest.send();
  host.resume();
  guest.receive(reports.shift());
  guest.resume();
  host.receive(writes[0]);
  guest.receive(reports.shift());
  assert.deepEqual(log,[1,1]);
  assert.equal(writes.length,1);
  assert.equal(guest.node.value,1);
  host.useFirmware({name:'actuator.hex'});
  assert.equal(reports.shift().pin,null);
  assert.equal(host.node.cpu.steps,0);
  host.node.running = true;
  for (let i=0; i<100 && !reports.length; i++) host.execute();
  assert.equal(reports.shift().pin,1);
  assert.deepEqual(log,[1,1]);
  guest.send();
  host.receive(writes[1]);
  for (let i=0; i<100 && host.node.feedback !== 0; i++) host.execute();
  assert.equal(host.node.feedback,0);
  assert.deepEqual(log,[1,1,2]);
  assert.throws(() => host.receive({kind:'write',after:2,bytes:[1]}),/Schalttelegramm/);
  assert.throws(() => guest.receive({kind:'state',seq:2,pin:1,bytes:writes[1].bytes}),/Rückmeldung/);
});

function multiplayer() {
  const members = new Map(), queue = [], errors = [];
  const bus = new MultiBus((id,message) => {
    const packet = structuredClone(message);
    queue.push(() => members.get(id).receive(packet));
  });
  function flush() {
    for (let n=0;queue.length;n++) {
      assert.ok(n < 500,'unbounded bus traffic');
      queue.shift()();
    }
  }
  function add(id,profile,first='1/0/1') {
    const station = new Station(images,p => queue.push(() => bus.handle(id,p)),{
      stop(){},ready(){},processor(){},roster(){},refresh(){},frame(){},pins(){},
      error(message){ errors.push(message); },
    });
    members.set(id,station);
    bus.configure(id,preset(profile,'1.1.'+id,first));
    flush();
    return station;
  }
  return {bus,add,flush,errors};
}

test('multiplayer AVR channels 1 and 24, fan-out, sensor and late join', () => {
  const {bus,add,flush} = multiplayer();
  const host = add(2,'bank'), phone = add(1,'pad'), tablet = add(3,'pad4','1/0/13');
  phone.press(0);
  tablet.press(11);
  flush();
  assert.deepEqual(host.nodes.map(n => n.feedback),[1,...Array(22).fill(0),1]);
  const relay = add(4,'relay','1/0/24');
  assert.equal(relay.node.feedback,1);
  assert.deepEqual(relay.log,phone.log);
  const config = preset('bank','1.1.2','1/0/1');
  config.channels[1].group = '1/0/24';
  host.post({kind:'configure',config});
  flush();
  assert.equal(host.nodes[1].feedback,1);
  tablet.press(11);
  flush();
  assert.equal(bus.log.at(-1).recipients,3);
  assert.equal(relay.node.feedback,0);
  assert.equal(phone.members.find(d => d.id === 2).pins[1],0);
  const sensor = add(5,'sensor','2/0/1');
  sensor.press(0,-10);
  flush();
  assert.equal(host.log.at(-1).bytes.length,11);
  assert.equal(host.log.at(-1).recipients,0);
  assert.deepEqual(host.log,sensor.log);
  assert.equal(host.nodes[0].feedback,1);
});

test('multiplayer concurrent toggle, reconnect, removal and address reuse', () => {
  const {bus,add,flush} = multiplayer();
  const a = add(1,'button'), b = add(3,'button'), relay = add(2,'relay');
  a.press(0);
  b.press(0);
  flush();
  assert.deepEqual(relay.log.map(p => p.seq),[1,2]);
  assert.equal(relay.node.feedback,0);
  assert.equal(b.node.retries,1);
  assert.equal(b.node.pending,false);
  relay.pause();
  bus.offline(2);
  a.press(0);
  flush();
  assert.equal(a.members.find(d => d.id === 2).online,false);
  assert.equal(relay.node.feedback,0);
  bus.resume(2);
  flush();
  assert.equal(relay.node.feedback,1);
  assert.deepEqual(a.log,relay.log);
  for (const id of [1,2,3]) bus.remove(id);
  assert.equal(bus.latest.size,0);
  assert.equal(add(2,'relay').node.feedback,0);
});

test('multiplayer paused AVR receives its own group only and never retries a custom pulse', () => {
  const {add,flush,errors} = multiplayer();
  const relay = add(2,'relay'), a = add(1,'button'), b = add(3,'button');
  relay.useFirmware({name:'actor.hex',image:images[1]});
  b.useFirmware({name:'custom.hex',image:images[0]});
  b.node.running = true;
  for (let i=0;i<10;i++) b.execute();
  a.press(0);
  b.press(0);
  for (let i=0;i<100 && !b.node.pending;i++) b.execute();
  assert.equal(b.node.pending,true);
  flush();
  assert.match(errors[0],/erneut betätigen/);
  assert.equal(b.node.running,false);
  assert.equal(b.node.pending,false);
  assert.equal(relay.log.length,1);
  assert.equal(relay.node.feedback,null);
  assert.equal(relay.node.cpu.cycles,0);
  relay.node.running = true;
  for (let i=0;i<100 && relay.node.feedback !== 1;i++) relay.execute();
  flush();
  assert.equal(a.members.find(d => d.id === 2).pins[0],1);
});

test('multiplayer validates device ownership, DPT, channel, revision and room limit', () => {
  const bus = new MultiBus(()=>{});
  bus.configure(1,preset('pad','1.1.1','1/0/1'));
  assert.throws(() => bus.configure(2,preset('relay','1.1.1','1/0/1')),/belegt/);
  assert.throws(() => bus.configure(2,preset('sensor','1.1.2','1/0/12')),/getrennte/);
  assert.throws(() => preset('bank','1.1.3','31/7/254'),/Zu wenig/);
  const wrong = preset('relay','1.1.3','1/0/1');
  wrong.channels[0].label = '  ';
  assert.throws(() => bus.configure(3,wrong),/Kanalnamen/);
  const button = new NetworkNode(images,{type:'button',address:'1.1.1',group:'1/0/1'});
  const write = {kind:'write',index:0,revision:1,...button.send()};
  assert.throws(() => bus.handle(1,{...write,index:1}),/Kanal/);
  for (let i=2;i<=8;i++) bus.configure(i,preset('button','1.1.'+i,'1/0/1'));
  assert.throws(() => bus.handle(2,write),/Kanal/);
  assert.throws(() => bus.configure(9,preset('relay','1.1.9','1/0/1')),/voll/);
  bus.configure(1,preset('relay','1.1.1','1/0/1'));
  bus.handle(1,write);
  assert.equal(bus.log.length,0);
});
