import { FIELD, HEIGHT, MAX_IMAGES, WIDTH } from '../boards/bluefox/sensor.mjs';

const byId = name => document.getElementById('camera-' + name);
const duration = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ranges = [['offset', 'offset', ' px'], ['threshold', 'threshold', ''], ['exposure', 'exposureMs', ' ms']];
const grey = value => value === null ? '–' : String(value);
const level = value => value === null ? 'Z' : String(value);

// Draw a file into a black, full-sensor frame without changing its aspect
// ratio. Only the pixel buffer crosses the worker boundary, never the file.
async function decode(file, context) {
  if (file.size > 12 * 1024 * 1024) throw new RangeError('Höchstens 12 MiB je Bild.');
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => head[i] === v);
  const jpeg = head[0] === 255 && head[1] === 216 && head[2] === 255;
  if (!png && !jpeg) throw new Error('Bitte nur PNG- oder JPEG-Bilder auswählen.');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(WIDTH / bitmap.width, HEIGHT / bitmap.height);
    const width = Math.max(1, Math.round(scale * bitmap.width));
    const height = Math.max(1, Math.round(scale * bitmap.height));
    context.fillStyle = '#000';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.drawImage(bitmap, Math.floor((WIDTH - width) / 2), Math.floor((HEIGHT - height) / 2), width, height);
    return context.getImageData(0, 0, WIDTH, HEIGHT).data;
  } finally { bitmap.close(); }
}

export function createCameraPanel(send) {
  const image = byId('image'), target = byId('target'), field = byId('field').getContext('2d');
  const files = byId('files'), hint = byId('file-hint'), source = byId('source');
  const defaultHint = hint.textContent;
  const position = byId('position'), note = byId('note'), decision = byId('decision');
  const configure = settings => send({ type: 'camera', settings });
  let generation = 0, reading = false, displayed = null;
  function showHint(message, error = false) {
    hint.textContent = message;
    hint.dataset.error = error;
    reading = false;
    byId('open').disabled = false;
  }
  function setRange(id, suffix) {
    const input = byId(id);
    byId(id + '-value').textContent = input.value + suffix;
    input.setAttribute('aria-valuetext', input.value + suffix);
  }
  function syncControls(camera) {
    const s = camera.settings;
    const option = source.querySelector('[value=sequence]');
    option.disabled = !camera.images;
    option.textContent = camera.images ? 'Bildfolge (' + camera.images + ')' : 'Eigene Bilder';
    source.value = s.source;
    byId('offset-row').hidden = s.source !== 'part';
    byId('connected').checked = s.connected;
    byId('mode').value = s.color ? 'bayer' : 'mono';
    byId('binning').value = String(s.binning);
    for (const [id, key, suffix] of ranges) {
      byId(id).value = String(s[key]);
      setRange(id, suffix);
    }
  }
  function mark(s) {
    field.clearRect(0, 0, WIDTH, HEIGHT);
    field.lineWidth = 5;
    field.strokeStyle = '#131e1a';
    field.strokeRect(s.x - FIELD / 2, s.y - FIELD / 2, FIELD, FIELD);
    field.lineWidth = 2.5;
    field.strokeStyle = '#e6ffac';
    field.strokeRect(s.x - FIELD / 2, s.y - FIELD / 2, FIELD, FIELD);
  }
  function move(x, y) {
    const center = (value, limit) => Math.min(limit - FIELD / 2, Math.max(FIELD / 2, 2 * Math.round(value / 2)));
    configure({ x: center(x, WIDTH), y: center(y, HEIGHT) });
  }
  function center() { move(WIDTH / 2, HEIGHT / 2); }
  target.onclick = event => {
    if (!event.detail) return center();
    const rect = target.getBoundingClientRect();
    move((event.clientX - rect.left) * WIDTH / rect.width, (event.clientY - rect.top) * HEIGHT / rect.height);
  };
  target.onkeydown = event => {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!delta || !displayed) return;
    event.preventDefault();
    const stride = event.shiftKey ? 16 : 2;
    move(displayed.x + delta[0] * stride, displayed.y + delta[1] * stride);
  };
  byId('center').onclick = center;
  byId('next').onclick = () => send({ type: 'camera-next' });
  byId('connected').onchange = e => configure({ connected: e.target.checked });
  byId('mode').onchange = e => configure({ color: e.target.value === 'bayer' });
  byId('binning').onchange = e => configure({ binning: Number(e.target.value) });
  for (const [id, key, suffix] of ranges) byId(id).oninput = e => {
    setRange(id, suffix);
    configure({ [key]: Number(e.target.value) });
  };
  source.onchange = () => {
    generation++;
    byId('offset-row').hidden = source.value !== 'part';
    showHint(defaultHint);
    configure({ source: source.value });
  };
  byId('open').onclick = () => files.click();
  files.onchange = async () => {
    const selected = [...files.files];
    files.value = '';
    if (!selected.length) return;
    const token = ++generation;
    try {
      if (selected.length > MAX_IMAGES) throw new Error('Bitte höchstens ' + MAX_IMAGES + ' Bilder auswählen.');
      const buffer = document.createElement('canvas');
      buffer.width = WIDTH; buffer.height = HEIGHT;
      const context = buffer.getContext('2d', { willReadFrequently: true });
      reading = true;
      byId('open').disabled = true;
      hint.dataset.error = false;
      const images = [];
      for (const file of selected) {
        hint.textContent = 'Lese Bild ' + (images.length + 1) + ' von ' + selected.length + ' …';
        images.push(await decode(file, context));
        if (token !== generation) return;
      }
      send({ type: 'camera', images }, images.map(pixels => pixels.buffer));
    } catch (error) {
      if (token === generation) showHint(error instanceof DOMException ? 'Bild konnte nicht gelesen werden.' : error.message, true);
    }
  };
  byId('save').onclick = () => {
    // The reticle is on a different canvas and is not part of the PNG.
    const link = document.createElement('a');
    link.download = 'bluefox-simulation.png';
    link.href = image.toDataURL('image/png');
    link.click();
  };

  function receive(data) {
    if (data.type === 'camera-error') { showHint(data.message, true); return; }
    const camera = data.state.camera;
    if (data.type === 'ready' || data.type === 'camera-loaded') syncControls(camera);
    if (data.type === 'camera-loaded') showHint('Die Bilder werden in der ausgewählten Reihenfolge wiederholt.');
    if (data.pixels) {
      image.width = camera.last.width; image.height = camera.last.height;
      image.getContext('2d').putImageData(new ImageData(data.pixels, image.width, image.height), 0, 0);
    }
  }

  function render(frame, busy, demo) {
    const state = frame?.state, camera = state?.camera, last = camera?.last;
    const s = camera?.settings;
    byId('inputs').disabled = byId('options').disabled = busy;
    byId('next').hidden = !demo;
    byId('next').disabled = busy || frame?.running || !!frame?.fault || reading;
    byId('demo').hidden = demo;
    target.disabled = byId('save').disabled = !last;
    byId('empty').hidden = Boolean(last);
    byId('empty').textContent = s?.connected === false ? 'Kamera getrennt' : 'Warte auf Trigger an PC0 …';
    if (!last) {
      image.getContext('2d').clearRect(0, 0, image.width, image.height);
      field.clearRect(0, 0, WIDTH, HEIGHT);
      displayed = null;
    } else if (displayed?.x !== s.x || displayed?.y !== s.y) {
      mark(s);
      displayed = s;
    }
    const report = state?.report;
    const outcome = !report ? 'waiting' : report.timeout === 1 ? 'timeout' :
      report.timeout === null || report.pass === null ? 'unknown' : report.pass ? 'pass' : 'reject';
    const text = { waiting: '–', unknown: 'Offen', timeout: 'Zeitüberschreitung', pass: 'Freigabe', reject: 'Gesperrt' }[outcome];
    if (decision.textContent !== text) decision.textContent = text;
    decision.dataset.outcome = outcome;
    byId('mean').textContent = report ? grey(report.mean) + ' / ' + report.threshold : '–';
    byId('time').textContent = report?.elapsedUs != null ? duration.format(report.elapsedUs / 1000) + ' ms' : '–';
    const factor = s?.binning ?? 2;
    byId('format').textContent = (last?.width ?? WIDTH / factor) + ' × ' + (last?.height ?? HEIGHT / factor) + ' px';
    position.textContent = s ? 'Mitte · ' + s.x + ' / ' + s.y : '–';
    const foot = document.getElementById('board-port');
    foot.textContent = last ? (last.settings.color ? 'GRBG → RGB' : 'Mono8') +
      (last.index === null ? '' : ' · Bild ' + (last.index + 1) + '/' + last.count) : 'Trigger · PC0';
    document.getElementById('pin-label').textContent = report ? 'PD0 = ' + level(report.pass) + ' · PD1 = ' + level(report.timeout) : 'Warte auf PD2';
    let message = '';
    const changed = last && (Object.keys(s).some(key => last.settings[key] !== s[key]) ||
      (s.source === 'sequence' && camera.playlist !== last.playlist));
    const late = demo && s?.exposureMs >= 35;
    if (s && !s.connected) message = 'Ohne Antwort setzt die Demo nach 50 ms PD1 auf High.';
    else if (late) message = 'Mit dieser Belichtung kommt das Bild nach der 50-ms-Frist der Demo.';
    else if (changed) message = 'Neue Einstellungen gelten ab dem nächsten Trigger.';
    else if (!frame?.running && demo) message = 'Einzelaufnahme führt die Demo bis zum nächsten Prüfergebnis aus.';
    note.dataset.warning = Boolean(late || changed || s?.connected === false);
    if (note.textContent !== message) note.textContent = message;
  }
  function leave() {
    generation++;
    showHint(defaultHint);
    displayed = null;
    image.getContext('2d').clearRect(0, 0, image.width, image.height);
    field.clearRect(0, 0, WIDTH, HEIGHT);
  }
  return { receive, render, leave };
}
