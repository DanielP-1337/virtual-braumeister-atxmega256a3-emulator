import { ThermalPlot } from './thermal-plot.mjs';
import { renderWifi, saveWifiEeprom, setupWifi, wifiSettings } from './wifi-panel.mjs';
import { createCameraPanel } from './camera-panel.mjs';
const byId = id => document.getElementById(id);
const volume = byId('volume'), speed = byId('speed');
const thermalPlot = new ThermalPlot(byId('thermal-plot'), byId('heat-start'), byId('heat-end'));
const decimal = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const runButton = byId('run');
const stepButton = byId('step');
const resetButton = byId('reset');
const status = byId('status');
const notice = byId('notice');
const fileInput = byId('file');
const canvas = byId('scope');
const modelSelect = byId('board-model');
const lcd = byId('lcd');
const lcdContext = lcd.getContext('2d');
const softkeys = [...byId('softkeys').querySelectorAll('button')];
const watchKeys = [...document.querySelectorAll('[data-watch-pin]')];
const watchLcd = byId('watch-lcd');
const formatInt = new Intl.NumberFormat('de-DE');
const seconds = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const hex = (value, digits) => '0x' + value.toString(16).toUpperCase().padStart(digits, '0');
const maxFileSize = 4 * 1024 * 1024;
let worker = null, request = 0, demoText, watchFirmware, cameraFirmware;
let current = null, frame = null, loading = false, loadError = '', workerError = '';
let shownProfile = 'timer', havePanelPixels = false;
const cameraPanel = createCameraPanel((data, transfer) => worker?.postMessage(data, transfer));

function showProfile(profile) {
  if (shownProfile === profile) return;
  if (shownProfile === 'bluefox') cameraPanel.leave();
  shownProfile = profile;
  const brew = profile === 'braumeister';
  const watch = profile === 'xproto-watch';
  const camera = profile === 'bluefox';
  document.querySelector('h1').textContent = watch ? 'ATxmega256A3U' : 'ATxmega256A3';
  byId('watch-stage').hidden = byId('watch-info').hidden = !watch;
  byId('camera-stage').hidden = byId('camera-tools').hidden = byId('camera-info').hidden = !camera;
  fileInput.multiple = watch;
  fileInput.accept = watch ? '.hex,.ihex,.ihx,.eep' : '.hex,.ihex,.ihx';
  byId('open').textContent = watch ? 'HEX und EEPROM öffnen' : 'HEX-Datei öffnen';
  byId('timer-stage').hidden = byId('timer-scope').hidden = byId('timer-info').hidden = profile !== 'timer';
  byId('brew-stage').hidden = byId('brew-info').hidden = byId('panel-notes').hidden = !brew;
  byId('brew-controls').hidden = byId('speed-row').hidden = !brew;
  byId('board-title').textContent = brew ? 'Braumeister 20 L' : 'Referenzplatine';
  byId('description').textContent = brew ? 'Steuerungsfirmware mit Display und vier Bedientasten ausführen.' : 'Firmware ausführen und den Ausgang PC0 im Browser beobachten.';
  byId('board-port').textContent = brew ? 'LCD · 320 × 240' : 'GPIO · PORTC.0';
  byId('machine-title').textContent = brew ? 'Prozessor & Display' : 'Prozessor & Timer';
  byId('counter-label').textContent = brew ? 'Gezählte AVR-Instruktionen' : 'TCC0.CNT / PER';
  byId('divider-label').textContent = brew ? 'SPI-Bytes (SPIC)' : 'Vorteiler';
  byId('irq-label').textContent = brew ? 'Geschriebene Pixel' : 'Overflow-Interrupts';
  if (camera) {
    byId('board-title').textContent = 'mvBlueFOX · Simulation';
    byId('description').textContent = 'Die AVR-Firmware löst die Kamera aus und prüft den Grauwert im Messfeld.';
    byId('machine-title').textContent = 'Prozessor & Kamera';
    byId('counter-label').textContent = 'Trigger an PC0';
    byId('divider-label').textContent = 'Bilder bereit';
    byId('irq-label').textContent = 'Zeitüberschreitungen';
  }
  if (watch) {
    byId('board-title').textContent = 'Xproto Watch';
    byId('description').textContent = 'Oszilloskop-Uhr von Gabotronics mit der Originalfirmware bedienen.';
    byId('board-port').textContent = 'Sharp Memory LCD · 128 × 128';
    byId('machine-title').textContent = 'Prozessor & Display';
    byId('counter-label').textContent = 'Gezählte AVR-Instruktionen';
    byId('divider-label').textContent = 'LCD-Übertragungen';
    byId('irq-label').textContent = 'Geschriebene Pixel';
  }
}

function drawScope() {
  const width = Math.round(canvas.clientWidth), height = Math.round(canvas.clientHeight);
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.round(width * ratio), h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const high = 15, low = height - high;
  const y = level => level === 1 ? high : level === 0 ? low : height / 2;
  ctx.strokeStyle = '#d6e0d5';
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) { const x = width * i / 8; ctx.moveTo(x, 0); ctx.lineTo(x, height); }
  for (const level of [0, null, 1]) { ctx.moveTo(0, y(level)); ctx.lineTo(width, y(level)); }
  ctx.stroke();
  if (!frame?.trace) return;
  const end = frame.state.cycles, windowSize = 2 * frame.clockHz;
  const x = cycle => width * Math.max(0, Math.min(1, (cycle - end + windowSize) / windowSize));
  ctx.lineWidth = 2.5;
  for (const [i, point] of frame.trace.entries()) {
    const next = frame.trace[i + 1];
    ctx.strokeStyle = point.level === null ? '#7a8579' : '#0a7159';
    ctx.setLineDash(point.level === null ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(x(point.cycle), y(point.level));
    ctx.lineTo(x(next?.cycle ?? end), y(point.level));
    if (next) ctx.lineTo(x(next.cycle), y(next.level));
    ctx.stroke();
  }
}

function render() {
  const profile = modelSelect.value;
  const brew = profile === 'braumeister';
  showProfile(profile);
  const state = frame?.profile === profile ? frame.state : null;
  if (brew) {
    renderWifi(state);
    byId('water').textContent = decimal.format(state?.temperature ?? 12) + ' °C';
    byId('fill').textContent = (state?.litres ?? volume.value) + ' L · 2.000 W';
    byId('heat-status').textContent = state?.heating ? 'Heizung ein' : 'Heizung aus';
    byId('heat-status').dataset.on = Boolean(state?.heating);
    byId('actual-speed').textContent = frame?.running && Number.isFinite(frame.actualSpeed) ? decimal.format(frame.actualSpeed) + '×' : '–';
    if (state) thermalPlot.record(state.elapsedSeconds, state.temperature);
  }
  const phase = workerError || frame?.fault ? 'fault' : frame?.running ? 'running' : frame ? 'paused' : 'empty';
  const busy = loading || !state || !!workerError;
  if (profile === 'bluefox') cameraPanel.render(state ? frame : null, busy, current?.demo === true && !workerError);
  status.dataset.state = phase;
  const labels = { fault: 'Angehalten', running: 'Läuft', paused: 'Pausiert', empty: 'Keine Firmware' };
  const newLabel = loading ? 'Lädt …' : labels[phase];
  if (status.textContent !== newLabel) status.textContent = newLabel;
  runButton.disabled = busy || phase === 'fault';
  runButton.classList.toggle('running', phase === 'running');
  runButton.lastElementChild.textContent = phase === 'running' ? 'Pause' : 'Starten';
  stepButton.disabled = busy || phase !== 'paused';
  resetButton.disabled = busy;
  byId('demo').hidden = profile !== 'timer' || (current?.demo === true && !workerError);
  for (const key of watchKeys) key.disabled = busy || profile !== 'xproto-watch' || phase !== 'running';
  for (const key of softkeys) key.disabled = busy || !brew || phase !== 'running';
  byId('lcd-empty').hidden = !brew || havePanelPixels;
  byId('lcd-empty').textContent = state ? (state.cycles ? 'Display wird initialisiert …' : 'Mit Starten einschalten') : 'Lokale Steuerungs-HEX öffnen';
  const details = [];
  if (loadError) details.push(loadError);
  if (workerError) details.push(workerError);
  if (frame?.fault) {
    const fault = frame.fault;
    const where = ['PC (Wort) ' + hex(fault.pcWord, 5)];
    if (fault.opcode !== null) where.push('Opcode ' + hex(fault.opcode, 4));
    if (fault.addressByte !== null) where.push('Byteadresse ' + hex(fault.addressByte, 6));
    details.push('Ausführung angehalten. ' + fault.message + ' · ' + where.join(' · '));
  }
  const message = details.join(' ');
  if (notice.textContent !== message) notice.textContent = message;
  notice.hidden = !message;
  if (!state) {
    byId('filename').textContent = '–';
    byId('file-info').textContent = loading ? 'Firmware wird geladen …' : 'Eigene HEX-Datei auswählen';
    if (profile !== 'bluefox') byId('pin-label').textContent = brew ? 'Softkeys · PF4–PF7' : 'PC0 hochohmig';
    for (const id of ['elapsed','pc','counter','divider','interrupts','frequency']) byId(id).textContent = '–';
    return;
  }
  byId('filename').textContent = current.name;
  byId('file-info').textContent = (current.demo ? (profile === 'xproto-watch' ? 'Originalfirmware · GPLv3' : 'Freie Demo · MIT') : 'Lokale Datei') + ' · ' + formatInt.format(frame.bytes) + ' Byte';
  byId('frequency').textContent = formatInt.format(frame.clockHz / 1e6) + ' MHz';
  byId('elapsed').textContent = seconds.format(state.elapsedSeconds ?? state.cycles / frame.clockHz) + ' s';
  byId('pc').textContent = hex(state.pcWord, 5);
  if (profile === 'bluefox') {
    byId('counter').textContent = formatInt.format(state.camera.triggers);
    byId('divider').textContent = formatInt.format(state.camera.frames);
    byId('interrupts').textContent = formatInt.format(state.timeouts);
    return;
  }
  if (brew || profile === 'xproto-watch') {
    byId('pin-label').textContent = brew ? 'Softkeys · PF4–PF7' : '8 Tasten · PF0–PF7';
    byId('counter').textContent = formatInt.format(state.steps);
    byId('divider').textContent = formatInt.format(state.frames);
    byId('interrupts').textContent = formatInt.format(state.pixelWrites);
    return;
  }
  byId('lamp').dataset.drive = state.pin === 1 ? 'high' : state.pin === 0 ? 'low' : 'z';
  byId('pin-label').textContent = state.pin === 1 ? 'High · LED ein' : state.pin === 0 ? 'Low · LED aus' : 'PC0 hochohmig';
  byId('counter').textContent = formatInt.format(state.counter) + ' / ' + formatInt.format(state.period);
  byId('divider').textContent = state.divider ? '÷ ' + state.divider : 'Aus';
  byId('interrupts').textContent = formatInt.format(state.overflows);
  drawScope();
}

function showLoadError(message) {
  loading = false;
  loadError = 'Firmware konnte nicht geladen werden. ' + message;
  render();
}

function getWorker() {
  if (worker) return worker;
  const next = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
  next.onerror = event => {
    if (worker !== next) return;
    next.terminate();
    worker = null;
    loading = false;
    workerError = event.message || 'Der Emulator-Worker wurde unterbrochen. Bitte lade die Firmware erneut.';
    render();
  };
  next.onmessage = ({ data }) => {
    if (worker !== next) return;
    if (data.type === 'wifi-eeprom') { saveWifiEeprom(data.bytes); return; }
    if (data.type === 'camera-error') { cameraPanel.receive(data); return; }
    if (data.type === 'load-error') {
      if (data.id === request) showLoadError(data.message);
      return;
    }
    if (data.type === 'empty') {
      frame = current = null;
      havePanelPixels = false;
      thermalPlot.clear();
      lcdContext.clearRect(0, 0, lcd.width, lcd.height);
      if (data.id === request) loading = false;
      render();
      return;
    }
    if (data.type === 'ready') {
      thermalPlot.clear();
      current = data.source;
      if (data.id === request) loading = false;
      workerError = '';
    }
    frame = data;
    if (data.profile === 'bluefox') {
      if (modelSelect.value === 'bluefox') cameraPanel.receive(data);
    } else if (data.pixels && data.profile === 'xproto-watch') {
      watchLcd.getContext('2d').putImageData(new ImageData(data.pixels, 128, 128), 0, 0);
    } else if (data.pixels) {
      lcdContext.putImageData(new ImageData(data.pixels, lcd.width, lcd.height), 0, 0);
      havePanelPixels = Boolean(data.state.pixelWrites);
    }
    render();
    if (data.type === 'ready' && data.id === request && current.demo && !document.hidden) {
      next.postMessage({ type: 'run' });
    }
  };
  worker = next;
  next.postMessage({ type: 'visibility', hidden: document.hidden });
  next.postMessage(wifiSettings());
  next.postMessage({ type: 'configure', litres: Number(volume.value), speed: Number(speed.value) });
  return next;
}

// Keep the worker and its modules in memory. Selecting a file still works
// after the browser goes offline. Invalid imports preserve the active board.
async function loadFirmware(source, readText, readEeprom = () => null) {
  const id = ++request;
  const profile = modelSelect.value;
  loading = true;
  loadError = '';
  render();
  try {
    const [text, eepromText] = await Promise.all([readText(), readEeprom()]);
    if (id !== request) return;
    getWorker().postMessage({ type: 'load', id, source, text, eepromText, profile });
  } catch (error) {
    if (id === request) showLoadError(error.message);
  }
}

function loadDemo() {
  return loadFirmware({ name: 'blink.hex', demo: true }, async () => {
    if (demoText) return demoText;
    const response = await fetch(new URL('../examples/timer-blink/blink.hex', import.meta.url));
    if (!response.ok) throw new Error('Demo-HEX · HTTP ' + response.status);
    demoText = await response.text();
    return demoText;
  });
}

function loadWatch() {
  const files = watchFirmware ??= Promise.all(['watch.hex', 'watch.eep'].map(async name => {
    const response = await fetch(new URL('../examples/xproto-watch/' + name, import.meta.url));
    if (!response.ok) throw new Error(name + ' · HTTP ' + response.status);
    return response.text();
  })).catch(error => { watchFirmware = null; throw error; });
  return loadFirmware({ name: 'Xproto Watch · Build 4143', demo: true },
    async () => (await files)[0], async () => (await files)[1]);
}
function loadCamera() {
  return loadFirmware({ name: 'inspect.hex', demo: true }, async () => {
    if (cameraFirmware) return cameraFirmware;
    const response = await fetch(new URL('../examples/bluefox/inspect.hex', import.meta.url));
    if (!response.ok) throw new Error('Kamera-HEX · HTTP ' + response.status);
    cameraFirmware = await response.text();
    return cameraFirmware;
  });
}
byId('camera-demo').onclick = loadCamera;
byId('watch-demo').onclick = loadWatch;
byId('watch-probes').onchange = event => worker?.postMessage({ type: 'watch-probes', value: event.target.value });
byId('open').onclick = () => fileInput.click();
fileInput.onchange = () => {
  const files = [...fileInput.files];
  fileInput.value = '';
  if (!files.length) return;
  const flash = files.filter(f => !f.name.toLowerCase().endsWith('.eep'));
  const eeprom = files.filter(f => f.name.toLowerCase().endsWith('.eep'));
  if (flash.length !== 1 || eeprom.length > 1 || eeprom[0]?.size > maxFileSize) {
    showLoadError('Eine Flash-HEX und optional die zugehörige .eep-Datei auswählen.');
    return;
  }
  const file = flash[0];
  if (file) loadFirmware({ name: file.name, demo: false }, () => {
    if (file.size > maxFileSize) throw new Error('Die maximale Dateigröße beträgt 4 MiB.');
    return file.text();
  }, () => eeprom[0]?.text());
};
byId('demo').onclick = loadDemo;
function selectModel() {
  if (modelSelect.value === 'timer') { loadDemo(); return; }
  if (modelSelect.value === 'bluefox') { loadCamera(); return; }
  if (modelSelect.value === 'xproto-watch') { loadWatch(); return; }
  loading = true;
  loadError = '';
  render();
  getWorker().postMessage({ type: 'select-braumeister', id: ++request });
}
modelSelect.onchange = () => {
  const url = new URL(location.href);
  if (modelSelect.value === 'timer') url.searchParams.delete('board');
  else url.searchParams.set('board', modelSelect.value);
  history.replaceState(null, '', url);
  selectModel();
};
volume.onchange = speed.onchange = () => {
  worker?.postMessage({ type: 'configure', litres: Number(volume.value), speed: Number(speed.value) });
  render();
};
for (const key of softkeys) key.onclick = () => worker?.postMessage({ type: 'key', pin: Number(key.dataset.pin) });
for (const key of watchKeys) key.onclick = () => worker?.postMessage({ type: 'key', pin: Number(key.dataset.watchPin) });
document.addEventListener('keydown', event => {
  if (modelSelect.value !== 'braumeister' || !/^[1-4]$/.test(event.key) || event.repeat ||
      event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, select, textarea, [contenteditable=true]')) return;
  const key = softkeys[Number(event.key) - 1];
  if (!key.disabled) { event.preventDefault(); key.click(); }
});
runButton.onclick = () => worker?.postMessage({ type: frame?.running ? 'pause' : 'run' });
stepButton.onclick = () => worker?.postMessage({ type: 'step' });
resetButton.onclick = () => worker?.postMessage({ type: 'reset' });
document.addEventListener('visibilitychange', () => {
  worker?.postMessage({ type: 'visibility', hidden: document.hidden });
  if (document.hidden && ['timer', 'bluefox'].includes(modelSelect.value)) worker?.postMessage({ type: 'pause' });
});
new ResizeObserver(drawScope).observe(canvas);
new ResizeObserver(() => thermalPlot.draw()).observe(byId('thermal-plot'));
setupWifi(() => { worker?.postMessage(wifiSettings()); render(); });
const requestedModel = new URL(location.href).searchParams.get('board');
if (['braumeister', 'xproto-watch', 'bluefox'].includes(requestedModel)) modelSelect.value = requestedModel;
selectModel();
