import { parseHex } from '../src/hex.mjs';
import { RESET_CLOCK_HZ, TimerBoard } from '../src/timer-board.mjs';
import { PinTrace } from './scope.mjs';

let image, board, trace, fault;
let running = false, timer;
let startTime, startCycles, lastReport;

function reset(nextImage) {
  const nextTrace = new PinTrace();
  const nextBoard = new TimerBoard(nextImage, { onPinChange: (cycle, drive) => nextTrace.record(cycle, drive) });
  stop();
  image = nextImage;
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
  self.postMessage({ type, ...details, state, trace: trace.window(state.cycles), running, fault,
    bytes: image.count, clockHz: RESET_CLOCK_HZ });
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
  const target = Math.min(due, board.cpu.cycles + RESET_CLOCK_HZ / 20);
  try {
    while (board.cpu.cycles < target && performance.now() - now < 12) {
      for (let i = 0; i < 256 && board.cpu.cycles < target; i++) board.step();
    }
  } catch (error) {
    halt(error);
  }
  if (!running || performance.now() - lastReport >= 60) snapshot();
  if (running) timer = setTimeout(tick, board.cpu.cycles < due ? 0 : 8);
}

self.onmessage = ({ data }) => {
  if (data.type === 'load') {
    try {
      const candidate = parseHex(data.text);
      if (!candidate.present[0] || !candidate.present[1]) throw new Error('Das erste Befehlswort am Resetvektor fehlt (Byte 0x000000).');
      reset(candidate);
      snapshot('ready', { id: data.id, source: data.source });
    } catch (error) {
      self.postMessage({ type: 'load-error', id: data.id, message: error.message });
    }
    return;
  }
  if (!board) return;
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
    reset(image);
    snapshot();
  } else if (data.type === 'step' && !running && !fault) {
    try { board.step(); } catch (error) { halt(error); }
    snapshot();
  }
};
