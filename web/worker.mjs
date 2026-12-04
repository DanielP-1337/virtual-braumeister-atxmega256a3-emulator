import { parseHex } from '../src/hex.mjs';
import { RESET_CLOCK_HZ, TimerBoard } from '../src/timer-board.mjs';
import { PinTrace } from './scope.mjs';
import { BraumeisterBoard, hasVerifiedWaitLoops } from '../boards/braumeister/board.mjs';

let entry, localEntry, board, trace, fault;
let profile = 'timer', latestRequest = 0;
let running = false, timer;
let startTime, startCycles, lastReport;

function reset(nextEntry, nextProfile) {
  const nextTrace = nextProfile === 'timer' ? new PinTrace() : null;
  const nextBoard = nextTrace
    ? new TimerBoard(nextEntry.image, { onPinChange: (cycle, drive) => nextTrace.record(cycle, drive) })
    : new BraumeisterBoard(nextEntry.image, { verifiedWaitLoops: nextEntry.verifiedWaitLoops });
  stop();
  entry = nextEntry;
  profile = nextProfile;
  trace = nextTrace;
  board = nextBoard;
  fault = null;
}

function stop() {
  clearTimeout(timer);
  running = false;
}

function snapshot(type = 'state', details = {}) {
  const state = board.snapshot();
  const pixels = board.display?.takeFrame();
  self.postMessage({ type, ...details, profile, state, trace: trace?.window(state.cycles), pixels, running, fault,
    bytes: entry.image.count, clockHz: state.clockHz ?? RESET_CLOCK_HZ }, pixels ? [pixels.buffer] : []);
  lastReport = performance.now();
}

function halt(error) {
  stop();
  fault = { message: error.message, pcWord: error.pcWord ?? board.cpu.pc,
    opcode: error.opcode ?? null, addressByte: error.addressByte ?? null };
}

function tick() {
  if (!running) return;
  const now = performance.now();
  const due = startCycles + Math.floor((now - startTime) * RESET_CLOCK_HZ / 1000);
  // Yield between batches even when the host cannot sustain the reset clock.
  const brewing = profile === 'braumeister';
  const target = brewing ? board.cpu.cycles + 8_000_000 : Math.min(due, board.cpu.cycles + RESET_CLOCK_HZ / 20);
  try {
    while (board.cpu.cycles < target && performance.now() - now < 12) {
      if (brewing) board.runBatch(target);
      else for (let i = 0; i < 256 && board.cpu.cycles < target; i++) board.step();
    }
  } catch (error) {
    halt(error);
  }
  if (!running || performance.now() - lastReport >= 60) snapshot();
  if (running) timer = setTimeout(tick, brewing || board.cpu.cycles < due ? 0 : 8);
}

self.onmessage = async ({ data }) => {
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
      const verifiedWaitLoops = !data.source.demo && await hasVerifiedWaitLoops(candidate);
      if (data.id !== latestRequest) return;
      const loaded = { image: candidate, source: data.source, verifiedWaitLoops };
      reset(loaded, data.profile);
      if (!data.source.demo) localEntry = loaded;
      snapshot('ready', { id: data.id, source: data.source });
    } catch (error) {
      self.postMessage({ type: 'load-error', id: data.id, message: error.message });
    }
    return;
  }
  if (!board) return;
  if (data.type === 'key' && profile === 'braumeister' && running && !fault) {
    board.keys.press(data.pin);
    return;
  }
  if (data.type === 'run' && !running && !fault) {
    startCycles = board.cpu.cycles;
    startTime = performance.now();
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
