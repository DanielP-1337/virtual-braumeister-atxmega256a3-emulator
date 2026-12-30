import { mailbox, encode, unpack, randomKey } from './knx-signal.mjs';

export const lifetime = 120000;
const expiry = () => Date.now()+lifetime;
const invalid = 'Einladung ungültig oder abgelaufen. Bitte einen neuen QR-Code erstellen.';

function validateSDP(sdp) {
  if (typeof sdp !== 'string' || sdp.length > 12000 || !sdp.startsWith('v=0') ||
      sdp.match(/^m=/gm)?.length !== 1 || !/^m=application .*DTLS\/SCTP/im.test(sdp)) {
    throw Error('Ungültige WebRTC-Daten.');
  }
}

// The manual route transfers complete descriptions in both directions. Bound
// decompression before feeding any QR input to the browser's SDP parser.
async function compact(sdp) {
  const stream = new Blob([sdp]).stream().pipeThrough(new CompressionStream('deflate'));
  return encode(new Uint8Array(await new Response(stream).arrayBuffer()));
}

async function expand(text) {
  if (!/^[\w-]{12,3000}$/.test(text)) throw Error(invalid);
  const stream = new Blob([unpack(text)]).stream().pipeThrough(new DecompressionStream('deflate'));
  const reader = stream.getReader();
  const data = new Uint8Array(12000);
  let length = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    if (length+value.length > data.length) {
      await reader.cancel();
      throw Error(invalid);
    }
    data.set(value,length);
    length += value.length;
  }
  const sdp = new TextDecoder().decode(data.subarray(0,length));
  validateSDP(sdp);
  return sdp;
}

export function invitation(hash) {
  if (hash === '#start' || hash === '#manuell') {
    return {host:true, manual:hash === '#manuell', secret:randomKey(), until:expiry()};
  }
  const parts = /^#(join|offer)=(\d{13})\.([\w-]{12,3000})$/.exec(hash);
  if (!parts || +parts[2] <= Date.now() || +parts[2] > expiry()+30000) throw Error(invalid);
  if (parts[1] === 'offer') return {host:false, manual:true, offer:parts[3], until:+parts[2]};
  if (parts[3].length !== 43) throw Error(invalid);
  return {host:false, manual:false, secret:unpack(parts[3]), until:+parts[2]};
}

async function description(pc, type, signal) {
  const desc = type === 'offer' ? await pc.createOffer() : await pc.createAnswer();
  await pc.setLocalDescription(desc);
  if (pc.iceGatheringState !== 'complete') {
    await new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange',check);
        resolve();
      };
      const check = () => { if (pc.iceGatheringState === 'complete') finish(); };
      const timer = setTimeout(finish,5000);
      pc.addEventListener('icegatheringstatechange',check);
      if (signal.aborted) finish();
      else signal.addEventListener('abort',finish,{once:true});
    });
  }
  if (signal.aborted || !pc.localDescription?.sdp.includes('a=candidate:')) {
    throw Error('Keine lokale WebRTC-Adresse. Prüfe WLAN und Browserfreigaben.');
  }
  return pc.localDescription.sdp;
}

async function answer(pc, offer, signal) {
  validateSDP(offer);
  await pc.setRemoteDescription({type:'offer',sdp:offer});
  return description(pc,'answer',signal);
}

// One peer connection per attempt. Only the guest sends a knock. Retries
// re-send the same description, never create extra channels or repeat writes.
export async function negotiate(pc, settings, ui, signal, failed) {
  const {host,manual,secret,until} = settings;
  const url = location.origin+location.pathname;
  if (manual) {
    if (host) {
      const offer = await compact(await description(pc,'offer',signal));
      if (signal.aborted) return;
      ui.qr(url+'#offer='+until+'.'+offer,until);
      ui.readAnswer(async text => {
        if (!text.startsWith('knx6.')) throw Error(invalid);
        const sdp = await expand(text.slice(5));
        if (!signal.aborted) await pc.setRemoteDescription({type:'answer',sdp});
      });
    } else {
      const sdp = await answer(pc,await expand(settings.offer),signal);
      const response = await compact(sdp);
      if (!signal.aborted) ui.qr('knx6.'+response,until);
    }
    return;
  }

  let publish, timer, remote, offer, reply, accepting = false;
  const id = encode(randomKey());
  const send = msg => publish(msg).catch(() => failed('Vermittlung unterbrochen.'));
  signal.addEventListener('abort',() => clearInterval(timer),{once:true});
  async function handle(message) {
    if (!message || Date.now() > until || signal.aborted) return;
    if (host) {
      if (message.kind === 'hello' && /^[\w-]{43}$/.test(message.id)) {
        if (remote && remote !== message.id) return;
        if (!remote) {
          remote = message.id;
          offer = await description(pc,'offer',signal);
        }
        if (offer && !accepting && !signal.aborted) send({kind:'offer',id:remote,sdp:offer});
      } else if (message.kind === 'answer' && remote && remote === message.id && offer && !accepting) {
        accepting = true;
        validateSDP(message.sdp);
        await pc.setRemoteDescription({type:'answer',sdp:message.sdp});
      }
    } else if (message.kind === 'offer' && message.id === id) {
      if (!accepting) {
        accepting = true;
        reply = await answer(pc,message.sdp,signal);
      }
      if (reply && !signal.aborted) send({kind:'answer',id,sdp:reply});
    }
  }
  await mailbox(secret,host,{
    signal,failed,
    ready(write) {
      publish = write;
      if (host) {
        if (!settings.retry) ui.qr(url+'#join='+until+'.'+encode(secret),until);
      } else {
        const knock = () => send({kind:'hello',id});
        timer = setInterval(knock,3000);
        knock();
      }
    },
    receive(message) {
      handle(message).catch(() => failed('WebRTC-Aushandlung fehlgeschlagen.'));
    },
  });
}
