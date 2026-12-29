import { start } from './relay.mjs';
import { once } from 'node:events';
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
      if (packet.kind !== 'members') throw Error(JSON.stringify(packet));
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
  for (const path of ['/','/web/knx-network.mjs','/boards/knx/network.mjs','/examples/knx/sensor.hex']) {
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
