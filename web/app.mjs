const byId = id => document.getElementById(id);
const runButton = byId('run');
const stepButton = byId('step');
const resetButton = byId('reset');
const status = byId('status');
const notice = byId('notice');
const fileInput = byId('file');
const canvas = byId('scope');
const formatInt = new Intl.NumberFormat('de-DE');
const seconds = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const hex = (value, digits) => '0x' + value.toString(16).toUpperCase().padStart(digits, '0');
const maxFileSize = 4 * 1024 * 1024;
let worker = null, request = 0, demoText;
let current = null, frame = null, loading = false, loadError = '', workerError = '';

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
  if (!frame) return;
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
  const state = frame?.state;
  const phase = workerError || frame?.fault ? 'fault' : frame?.running ? 'running' : frame ? 'paused' : 'empty';
  const busy = loading || !frame || !!workerError;
  status.dataset.state = phase;
  const labels = { fault: 'Angehalten', running: 'Läuft', paused: 'Pausiert', empty: 'Keine Firmware' };
  const newLabel = loading ? 'Lädt …' : labels[phase];
  if (status.textContent !== newLabel) status.textContent = newLabel;
  runButton.disabled = busy || phase === 'fault';
  runButton.classList.toggle('running', phase === 'running');
  runButton.lastElementChild.textContent = phase === 'running' ? 'Pause' : 'Starten';
  stepButton.disabled = busy || phase !== 'paused';
  resetButton.disabled = busy;
  byId('demo').hidden = current?.demo === true && !workerError;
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
  if (!state) return;
  byId('filename').textContent = current.name;
  byId('file-info').textContent = (current.demo ? 'Freie Demo · MIT' : 'Lokale Datei') + ' · ' + formatInt.format(frame.bytes) + ' Byte';
  byId('lamp').dataset.drive = state.pin === 1 ? 'high' : state.pin === 0 ? 'low' : 'z';
  byId('pin-label').textContent = state.pin === 1 ? 'High · LED ein' : state.pin === 0 ? 'Low · LED aus' : 'PC0 hochohmig';
  byId('elapsed').textContent = seconds.format(state.cycles / frame.clockHz) + ' s';
  byId('pc').textContent = hex(state.pcWord, 5);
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
    if (data.type === 'load-error') {
      if (data.id === request) showLoadError(data.message);
      return;
    }
    if (data.type === 'ready') {
      current = data.source;
      if (data.id === request) loading = false;
      workerError = '';
    }
    frame = data;
    render();
    if (data.type === 'ready' && data.id === request && current.demo && !document.hidden) {
      next.postMessage({ type: 'run' });
    }
  };
  worker = next;
  return next;
}

// Keep the worker and its modules in memory. Selecting a file still works
// after the browser goes offline. Invalid imports preserve the active board.
async function loadFirmware(source, readText) {
  const id = ++request;
  loading = true;
  loadError = '';
  render();
  try {
    const text = await readText();
    if (id !== request) return;
    getWorker().postMessage({ type: 'load', id, source, text });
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

byId('open').onclick = () => fileInput.click();
fileInput.onchange = () => {
  const file = fileInput.files[0];
  fileInput.value = '';
  if (file) loadFirmware({ name: file.name, demo: false }, () => {
    if (file.size > maxFileSize) throw new Error('Die maximale Dateigröße beträgt 4 MiB.');
    return file.text();
  });
};
byId('demo').onclick = loadDemo;
runButton.onclick = () => worker?.postMessage({ type: frame?.running ? 'pause' : 'run' });
stepButton.onclick = () => worker?.postMessage({ type: 'step' });
resetButton.onclick = () => worker?.postMessage({ type: 'reset' });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) worker?.postMessage({ type: 'pause' });
});
new ResizeObserver(drawScope).observe(canvas);
loadDemo();
