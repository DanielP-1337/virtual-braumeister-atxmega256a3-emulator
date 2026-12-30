// MQTT 3.1.1 over WSS, clean sessions, one subscription, QoS 0, no retained data.
// Only encrypted, short-lived SDP negotiation goes through this transport.
const endpoint = 'wss://broker.emqx.io:8084/mqtt';
const utf8 = new TextEncoder();
const decode = new TextDecoder();
export const randomKey = () => crypto.getRandomValues(new Uint8Array(32));
export const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export const unpack = text => Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));

function field(text) {
  const bytes = utf8.encode(text);
  return [bytes.length >> 8, bytes.length & 255, ...bytes];
}

function packet(type, body) {
  let n = body.length;
  const header = [type];
  do {
    header.push((n & 127) | (n > 127 ? 128 : 0));
    n >>>= 7;
  } while (n);
  return new Uint8Array([...header,...body]);
}

export async function mailbox(secret, host, {ready, receive, failed, signal}) {
  if (secret.length !== 32) throw Error('Ungültiger Sitzungsschlüssel.');
  const key = await crypto.subtle.importKey('raw',secret,'AES-GCM',false,['encrypt','decrypt']);
  const room = 'knx-lab/6/'+encode(new Uint8Array(await crypto.subtle.digest('SHA-256',secret)));
  if (signal.aborted) return;
  const inbox = room + (host ? '/host' : '/guest');
  const outbox = room + (host ? '/guest' : '/host');
  const ws = new WebSocket(endpoint,'mqtt');
  ws.binaryType = 'arraybuffer';
  let buffer = new Uint8Array(), subscribed = false, heartbeat;

  function close() {
    clearInterval(heartbeat);
    ws.onclose = ws.onmessage = ws.onopen = null;
    ws.close();
  }
  signal.addEventListener('abort',close,{once:true});
  function fail() {
    if (signal.aborted) return;
    close();
    failed('Vermittlung nicht erreichbar. Probiere den zweiten QR-Code oder den LAN-Modus.');
  }
  ws.onclose = fail;
  ws.onopen = () => {
    const id = 'knx'+encode(randomKey()).slice(0,19);
    ws.send(packet(0x10,[...field('MQTT'),4,2,0,45,...field(id)]));
    heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(packet(0xc0,[]));
    },20000);
  };

  async function publish(message) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(outbox)},
      key,utf8.encode(JSON.stringify(message)));
    if (!signal.aborted && ws.readyState === WebSocket.OPEN) {
      ws.send(packet(0x30,[...field(outbox),...iv,...new Uint8Array(data)]));
    }
  }

  async function open(bytes) {
    let value;
    try {
      const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),
        additionalData:utf8.encode(inbox)},key,bytes.slice(12));
      value = JSON.parse(decode.decode(plain));
    } catch { return; } // Ignore unauthenticated traffic on a public topic.
    if (!signal.aborted) receive(value);
  }

  function handle(type, body) {
    if (type === 0x20) {
      if (body.length !== 2 || body[1] !== 0) return fail();
      ws.send(packet(0x82,[0,1,...field(inbox),0]));
    } else if (type === 0x90 && !subscribed) {
      if (body.length !== 3 || body[2] !== 0) return fail();
      subscribed = true;
      ready(publish);
    } else if (type === 0x30 && subscribed) {
      const end = 2 + body[0]*256 + body[1];
      if (end + 28 <= body.length && decode.decode(body.subarray(2,end)) === inbox) open(body.slice(end));
    }
  }

  // A WebSocket message may hold several MQTT packets or only a fragment.
  ws.onmessage = ({data}) => {
    if (!(data instanceof ArrayBuffer) || data.byteLength + buffer.length > 65536) return fail();
    buffer = new Uint8Array([...buffer,...new Uint8Array(data)]);
    while (buffer.length && !signal.aborted) {
      let size = 0, i = 1, byte;
      do {
        if (i > 3) return fail();
        if (i === buffer.length) return;
        byte = buffer[i++];
        size += (byte & 127) * 128**(i-2);
      } while (byte & 128);
      if (size > 24576) return fail();
      if (buffer.length < i+size) return;
      handle(buffer[0],buffer.slice(i,i+size));
      buffer = buffer.slice(i+size);
    }
  };
}
