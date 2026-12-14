import { parseHex } from '../src/hex.mjs';
import { RESET_CLOCK_HZ, TimerBoard } from '../src/timer-board.mjs';
import { PinTrace } from './scope.mjs';
import { BraumeisterBoard, hasVerifiedWaitLoops } from '../boards/braumeister/board.mjs';
import { TIME_TICKS_PER_SECOND } from '../src/peripherals/system-clock.mjs';
import { BridgeLink } from './bridge-link.mjs';
import { WatchBoard } from '../boards/xproto-watch/board.mjs';
import { BlueFoxBoard } from '../boards/bluefox/board.mjs';

let entry, localEntry, board, trace, fault;
let profile = 'timer', latestRequest = 0;
let running = false, hidden = false, timer;
let startTime, startCycles, lastReport;
let litres = 20, speed = 4;
let wifiMode = 'off', relayPort = 4173, eui, savedEeprom, link;
let activeWifiMode = 'off', activePort = 0;
let watchProbes = 'lissajous';
let stopAfterTrigger = null;
let startTicks = 0, rateTime, rateTicks, actualSpeed = null;
const wake = new MessageChannel();
let generation = 0, wakePending = false;
wake.port1.onmessage = ({ data }) => {
  if (data !== generation) return;
  wakePending = false;
  if (running) tick();
};

function wakeWorker() {
  if (!running || wakePending) return;
  clearTimeout(timer);
  wakePending = true;
  wake.port2.postMessage(generation);
}

function reset(nextEntry, nextProfile) {
  saveEeprom();
  const nextLink = nextProfile === 'braumeister' && wifiMode === 'bridge' ? new BridgeLink(relayPort) : null;
  const wifi = wifiMode === 'off' ? null : { eui, eeprom: savedEeprom };
  if (nextLink) wifi.onRequest = async ({ id, body }) => {
    const reply = await nextLink.exchange(body);
    if (link !== nextLink) return;
    nextBoard.wifi.respond(id, reply, nextBoard.cpu.cycles);
    wakeWorker();
  };
  const nextTrace = nextProfile === 'timer' ? new PinTrace() : null;
  const nextBoard = nextTrace
    ? new TimerBoard(nextEntry.image, { onPinChange: (cycle, drive) => nextTrace.record(cycle, drive) })
    : nextProfile === 'bluefox' ? new BlueFoxBoard(nextEntry.image, { camera: board?.camera })
    : nextProfile === 'xproto-watch' ? new WatchBoard(nextEntry.image, { eeprom: nextEntry.eeprom })
    : new BraumeisterBoard(nextEntry.image, { verifiedWaitLoops: nextEntry.verifiedWaitLoops, litres, operatorPlayback: true, wifi });
  stop();
  link?.close();
  link = nextLink;
  activeWifiMode = nextProfile === 'braumeister' ? wifiMode : 'off';
  activePort = relayPort;
  entry = nextEntry;
  profile = nextProfile;
  trace = nextTrace;
  board = nextBoard;
  if (nextProfile === 'xproto-watch') board.scope.probes = watchProbes;
  fault = null;
  actualSpeed = null;
}

function saveEeprom() {
  if (!board?.wifi) return;
  const bytes = board.machine.storage.bytes;
  if (savedEeprom && bytes.every((value, i) => value === savedEeprom[i])) return;
  savedEeprom = bytes.slice();
  self.postMessage({ type: 'wifi-eeprom', bytes: savedEeprom });
}

function stop() {
  clearTimeout(timer);
  link?.stopClock();
  generation++;
  wakePending = false;
  running = false;
  stopAfterTrigger = null;
}

function snapshot(type = 'state', details = {}) {
  const state = board.snapshot();
  if (state.wifi) {
    saveEeprom();
    Object.assign(state.wifi, { mode: activeWifiMode, port: activePort, error: link?.error, device: link?.device });
  }
  let pixels;
  if (board.camera) {
    pixels = board.camera.takeFrame();
  } else if (board.verifiedWaitLoops && running) {
    pixels = board.completeFrame;
    board.completeFrame = null;
  } else {
    pixels = board.display?.takeFrame() ?? board.completeFrame;
    board.completeFrame = null;
  }
  self.postMessage({ type, ...details, profile, state, trace: trace?.window(state.cycles), pixels, running, fault, actualSpeed,
    bytes: entry.image.count, clockHz: state.clockHz ?? RESET_CLOCK_HZ }, pixels ? [pixels.buffer] : []);
  lastReport = performance.now();
}

function anchor(now) {
  startTime = rateTime = now;
  startCycles = board.cpu.cycles;
  startTicks = rateTicks = board.machine?.systemClock.timeAt(startCycles) ?? board.ticks?.() ?? 0;
  actualSpeed = null;
}

function halt(error) {
  stop();
  fault = { message: error.message, pcWord: error.pcWord ?? board.cpu.pc,
    opcode: error.opcode ?? null, addressByte: error.addressByte ?? null };
}

function tick() {
  if (!running) return;
  const now = performance.now();
  const brewing = profile === 'braumeister';
  const clock = board.machine?.systemClock;
  const due = brewing
    ? clock.cycleAt(startTicks + Math.floor((now - startTime) * speed * TIME_TICKS_PER_SECOND / 1000))
    : profile === 'xproto-watch' ? board.cycleAt(startTicks + Math.floor((now - startTime) * 32_000))
    : startCycles + Math.floor((now - startTime) * RESET_CLOCK_HZ / 1000);
  const target = brewing ? due : Math.min(due, board.cpu.cycles + RESET_CLOCK_HZ / 20);
  try {
    while (!link?.pending && board.cpu.cycles < target && performance.now() - now < 12) {
      if (brewing) board.runBatch(target);
      else if (profile === 'bluefox' && entry.source.demo) {
        board.runDemoBatch(target, stopAfterTrigger);
        if (stopAfterTrigger !== null && board.report?.trigger >= stopAfterTrigger) { stop(); break; }
      } else for (let i = 0; i < 256 && board.cpu.cycles < target; i++) board.step();
    }
  } catch (error) {
    halt(error);
  }
  const done = performance.now();
  if (brewing && done - rateTime >= 750) {
    const ticks = clock.timeAt(board.cpu.cycles);
    actualSpeed = (ticks - rateTicks) * 1000 / ((done - rateTime) * TIME_TICKS_PER_SECOND);
    rateTime = done; rateTicks = ticks;
    // Allow ordinary drawing and network delays to catch up, but cap the
    // backlog after prolonged suspension or when the host cannot keep pace.
    const lag = done - startTime - (ticks - startTicks) * 1000 / (speed * TIME_TICKS_PER_SECOND);
    if (lag > 1000) startTime += lag - 1000;
  }
  if (!running || done - lastReport >= (hidden ? 250 : board.completeFrame ? 25 : 75)) snapshot();
  // The pending fetch wakes the worker when the UART reply is ready. A hidden
  // tab's next timeout can arrive long after the HTTP response.
  if (!running) return;
  if (hidden && link && !link.clock && done >= link.clockRetryAt) link.startClock(wakeWorker);
  if (link?.pending) return;
  if (brewing && board.cpu.cycles < due) wakeWorker();
  else if (!link?.clockConnected) timer = setTimeout(tick, brewing ? 4 : board.cpu.cycles < due ? 0 : 8);
}

self.onmessage = async ({ data }) => {
  if (data.type === 'watch-probes' && ['lissajous', 'square'].includes(data.value)) {
    watchProbes = data.value;
    if (profile === 'xproto-watch' && board) board.scope.probes = watchProbes;
    return;
  }
  if (data.type === 'visibility') {
    hidden = data.hidden;
    if (!hidden) link?.stopClock();
    wakeWorker();
    return;
  }
  if (data.type === 'wifi') {
    if (!['off', 'local', 'bridge'].includes(data.mode) || !Number.isInteger(data.port) ||
        data.port < 1 || data.port > 65535 || (data.mode !== 'off' &&
        (!(data.eui instanceof Uint8Array) || data.eui.length !== 8))) return;
    wifiMode = data.mode; relayPort = data.port; eui = data.eui;
    if (!savedEeprom && data.eeprom instanceof Uint8Array && data.eeprom.length === 4096) savedEeprom = data.eeprom;
    if (profile === 'braumeister' && board && !board.cpu.cycles && !running) {
      reset(entry, profile);
      snapshot('ready', { id: latestRequest, source: entry.source });
    }
    return;
  }
  if (data.type === 'configure') {
    if (![1, 2, 4, 8, 16].includes(data.speed) || ![10, 20].includes(data.litres)) return;
    const changedSpeed = data.speed !== speed;
    litres = data.litres; speed = data.speed;
    if (board && profile === 'braumeister') {
      if (board.kettle.litres !== litres) board.setVolume(litres);
      if (running && changedSpeed) anchor(performance.now());
      snapshot();
    }
    return;
  }
  if (data.type === 'select-braumeister') {
    latestRequest = data.id;
    if (localEntry) {
      reset(localEntry, 'braumeister');
      snapshot('ready', { id: data.id, source: entry.source });
    } else {
      stop();
      board = entry = trace = null;
      profile = 'braumeister';
      fault = null;
      self.postMessage({ type: 'empty', id: data.id, profile });
    }
    return;
  }
  if (data.type === 'load') {
    latestRequest = data.id;
    try {
      const candidate = parseHex(data.text);
      if (!candidate.present[0] || !candidate.present[1]) throw new Error('Das erste Befehlswort am Resetvektor fehlt (Byte 0x000000).');
      const sharedEntry = data.profile === 'timer' || data.profile === 'braumeister';
      const verifiedWaitLoops = sharedEntry && !data.source.demo && await hasVerifiedWaitLoops(candidate);
      if (data.id !== latestRequest) return;
      const eeprom = data.eepromText == null ? undefined : parseHex(data.eepromText, 4096).flash;
      const loaded = { image: candidate, source: data.source, verifiedWaitLoops, eeprom };
      reset(loaded, data.profile);
      if (!data.source.demo && sharedEntry) localEntry = loaded;
      snapshot('ready', { id: data.id, source: data.source });
    } catch (error) {
      self.postMessage({ type: 'load-error', id: data.id, message: error.message });
    }
    return;
  }
  if (!board) return;
  if (profile === 'bluefox' && data.type === 'camera') {
    try {
      if (data.images) board.camera.loadImages(data.images);
      else board.camera.configure(data.settings);
      snapshot(data.images ? 'camera-loaded' : 'state');
    } catch (error) {
      self.postMessage({ type: 'camera-error', message: error.message });
    }
    return;
  }
  if (profile === 'bluefox' && data.type === 'camera-next' && entry.source.demo && !running && !fault) {
    // Pausing mid-exposure must not return a result for the old settings.
    stopAfterTrigger = board.camera.triggers + 1;
    anchor(performance.now());
    running = true;
    snapshot();
    tick();
    return;
  }
  if (data.type === 'key' && profile === 'xproto-watch' && running && !fault) {
    board.press(data.pin);
    return;
  }
  if (data.type === 'key' && profile === 'braumeister' && running && !fault) {
    board.keys.press(data.pin);
    return;
  }
  if (data.type === 'run' && !running && !fault) {
    anchor(performance.now());
    running = true;
    snapshot();
    tick();
  } else if (data.type === 'pause' && running) {
    stop();
    snapshot();
  } else if (data.type === 'reset') {
    reset(entry, profile);
    snapshot();
  } else if (data.type === 'step' && !running && !fault) {
    try { board.step(); } catch (error) { halt(error); }
    snapshot();
  }
};
