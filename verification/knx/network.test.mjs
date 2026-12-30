import { createServer } from 'node:http';
import { connect as connectTcp } from 'node:net';
import { Session } from '../../boards/knx/session.mjs';
import { start } from './relay.mjs';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHex } from '../../src/hex.mjs';
import { NetworkNode } from '../../boards/knx/network.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
const images = ['button','actuator','sensor'].map(name =>
  parseHex(readFileSync(root+'examples/knx/'+name+'.hex','utf8')));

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
