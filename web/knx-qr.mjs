import qrcode from './vendor/knx-encode.mjs';

const el = id => document.getElementById(id);
let stream, scanTimer, countdown, active = false, generation = 0;
function stopCamera() {
  clearTimeout(scanTimer);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  el('camera').srcObject = null;
  el('camera').hidden = true;
  el('scan').textContent = 'Antwort scannen';
}

export function clearQR() {
  active = false;
  generation++;
  stopCamera();
  clearInterval(countdown);
  el('qr').width = 1;
  el('scan').disabled = el('accept').disabled = false;
  el('scan-note').textContent = el('copy-note').textContent = '';
  el('return-code').hidden = el('code').hidden = true;
  el('code').value = el('response').value = '';
  el('copy').onclick = el('scan').onclick = el('accept').onclick = null;
  el('pairing').hidden = true;
}

export function qr(text,until) {
  const code = qrcode(0,text.length < 220 ? 'M' : 'L');
  code.addData(text,'Byte');
  code.make();
  const canvas = el('qr');
  const n = code.getModuleCount();
  const scale = 6;
  canvas.width = canvas.height = (n+8)*scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = '#000';
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    if (code.isDark(y,x)) ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
  }
  active = true;
  const response = text.startsWith('knx6.');
  el('instruction').textContent = response ? 'Diesen Code am Notebook scannen' : 'Mit dem Handy scannen';
  el('method').textContent = response ? 'Wähle am Notebook „Antwort scannen“ oder füge die Antwort dort ein.' :
    'Öffne den Link auf dem Handy im Browser. Es übernimmt den Taster 1.1.1.';
  el('copy').textContent = response ? 'Antwort kopieren' : 'Link kopieren';
  el('code').value = text;
  el('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      el('copy-note').textContent = 'Kopiert.';
    } catch {
      el('code').hidden = false;
      el('code').select();
      el('copy-note').textContent = 'Bitte markierten Text kopieren.';
    }
  };
  const update = () => {
    el('expires').textContent = 'Noch '+Math.max(0,Math.ceil((until-Date.now())/1000))+' s gültig';
  };
  update();
  countdown = setInterval(update,1000);
  el('pairing').hidden = false;
}

export function readAnswer(accept) {
  el('return-code').hidden = false;
  const note = el('scan-note'), owner = generation;
  let busy = false;
  async function submit(text) {
    if (!active || busy) return;
    busy = true;
    stopCamera();
    try {
      await accept(text.trim());
      if (owner !== generation) return;
      note.textContent = 'Antwort übernommen. Verbindung wird aufgebaut …';
      el('scan').disabled = el('accept').disabled = true;
    } catch {
      if (owner !== generation) return;
      note.textContent = 'Ungültige Antwort. Bitte erneut scannen oder einfügen.';
      busy = false;
    }
  }
  el('accept').onclick = () => submit(el('response').value);
  el('scan').onclick = async () => {
    if (stream) return stopCamera();
    el('scan').disabled = true;
    try {
      await import('./vendor/knx-decode.mjs');
      if (owner !== generation) return;
      const capture = await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280}},audio:false});
      if (owner !== generation || busy) return capture.getTracks().forEach(track => track.stop());
      stream = capture;
      const video = el('camera');
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (owner !== generation) return;
      el('scan').textContent = 'Kamera stoppen';
      note.textContent = 'Halte den Antwortcode gut sichtbar vor die Kamera.';
      const frame = document.createElement('canvas');
      const ctx = frame.getContext('2d',{willReadFrequently:true});
      function scan() {
        if (!stream) return;
        const w = frame.width = Math.min(1280,video.videoWidth);
        const h = frame.height = w ? Math.round(w*video.videoHeight/video.videoWidth) : 0;
        if (w && h) {
          ctx.drawImage(video,0,0,w,h);
          const hit = globalThis.jsQR(ctx.getImageData(0,0,w,h).data,w,h,{inversionAttempts:'dontInvert'});
          if (hit?.data.startsWith('knx6.')) return submit(hit.data);
        }
        scanTimer = setTimeout(scan,200);
      }
      scan();
    } catch {
      if (owner !== generation) return;
      stopCamera();
      note.textContent = 'Kamera nicht verfügbar. Kopiere die Antwort vom Handy und füge sie hier ein.';
    } finally { if (owner === generation) el('scan').disabled = busy; }
  };
}
