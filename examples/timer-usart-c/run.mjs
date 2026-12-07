// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs';
import { parseHex } from '../../src/hex.mjs';
import { RESET_CLOCK_HZ, TimerBoard } from '../../src/timer-board.mjs';

const image = parseHex(readFileSync(new URL('./tick.hex', import.meta.url), 'utf8'));
const board = new TimerBoard(image, {
  onTransmit: (_cycle, byte) => process.stdout.write(Buffer.from([byte])),
});

// 1.6 simulated seconds includes the last stop bit of the third line.
while (board.cpu.cycles < 1.6 * RESET_CLOCK_HZ) board.step();
