import { readFileSync } from 'node:fs';
import { parseHex } from '../../src/hex.mjs';
import { BlueFoxBoard } from '../../boards/bluefox/board.mjs';

const image = parseHex(readFileSync(new URL('./inspect.hex', import.meta.url), 'utf8'));
const board = new BlueFoxBoard(image);
const tests = [
  ['Bohrung mittig', {}],
  ['Bohrung versetzt', { offset: 96 }],
  ['Kamera getrennt', { connected: false }],
  ['Wieder verbunden', { connected: true, offset: 0, color: true }],
];
for (const [name, settings] of tests) {
  board.camera.configure(settings);
  const previous = board.reports, stop = board.cpu.cycles + 400_000;
  while (board.reports === previous && board.cpu.cycles < stop) board.runDemoBatch(stop, previous + 1);
  if (board.reports === previous) throw new Error('Kein Ergebnis an PD2');
  const { mean, elapsedUs, pass, timeout } = board.report;
  const result = timeout ? 'Zeitüberschreitung' : pass ? 'Freigabe' : 'Gesperrt';
  console.log([name, 'PA = ' + (mean ?? '–'), 'PD0 = ' + pass, 'PD1 = ' + timeout,
    elapsedUs / 1000 + ' ms', result].join(' · '));
}
