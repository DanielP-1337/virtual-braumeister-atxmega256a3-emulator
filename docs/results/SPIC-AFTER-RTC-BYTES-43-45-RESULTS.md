# SPIC replies forty-three through forty-five after the second RTC read

BrewControl 1.1.27 finished its seventh pass through `02 02 02` on frame 246,675. The repeat counter at `0x497A` fell from `0x0137` to `0x0136`. The firmware returned to the start of the buffer and received replies to the first two bytes of the eighth pass. Its next open input is the reply to the third `0x02` on frame **246,678** at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-40-42-RESULTS.md) · [Per-path clocks and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | Synthetic reference RX | TX source | RX destination | Next TX source | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | --- | --- | ---: | ---: | ---: |
| 246,675 | `0x02` | `0xB9` | `0x476D` | `0x4872` | `0x476B` | 100 | 53,773,219 | 53,773,257 |
| 246,676 | `0x02` | `0x46` | `0x476B` | `0x4870` | `0x476C` | 87 | 53,773,306 | 53,773,344 |
| 246,677 | `0x02` | `0xD8` | `0x476C` | `0x4871` | `0x476D` | 101 | 53,773,407 | 53,773,445 |

The two reference columns use ADC phase 0 with earlier PF6 and PF7 low. Across all 32 paths the final stop ranged from 53,773,309 to 53,773,637 emulator clocks. The four separate controls at ADC phase 79 stopped at `0x0132B2` with the preceding identifier STOP pending.

From the DATA read for the third byte on frame 246,675 to the same read on frame 246,678, every path advanced 288 emulator clocks and retired 175 instructions.

## Loop branch and receive slots

The firmware read `SPIC.DATA` at data address `0x08C3` and stored each MISO byte unchanged at word PC `0x00FD27`. Within each of the three intervals, all 256 values on a given path produced the same instruction sequence, next MOSI, and stop clock. Only the receive slot shown in the table differed in the terminal SRAM image. The next DATA read stopped before retirement with `SPI_UNKNOWN_RX`. [SPIC implementation](../../src/peripherals/spic.mjs)

On all 32 paths, `SBIW` at word PC `0x00FD3B` decremented the counter after frame 246,675. On the PF4-low reference path the two stores wrote `36 01` at clocks 53,773,155 and 53,773,157. The branch at `0x00FD45` returned to `0x00FD16`. The sender then loaded the first byte at `0x476B` at clock 53,773,176 and started frame 246,676 at 53,773,185. All three steps read a transfer length of three. The following two replies left the counter at `0x0136`. Word PC `0x00FD5A` set PC3 in the PORTC output latch after frame 246,677.

## Coverage and reference runs

Each byte was swept independently across all four active ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both fresh PF4 levels. Each sweep ran 8,192 byte cases, totaling 24,576 across the three transfers. Earlier replies were fixed to the reference sequence. To reproduce these runs, append successively `B9 46 D8` to the preceding profile’s `--synthetic-spic-next-rx` sequence. The profile uses calibration `5A 03`, PE2 high, PA1 at `0x000`, eight opening RTC zero bytes, identifier `A5 5A C3 3C 96 69 87 78`, and a second RTC read of `85 34 12 2B 17 09 26 00`. These reference inputs are synthetic. [Reference prefix](SPIC-AFTER-RTC-BYTES-40-42-RESULTS.md) · [SPI wire input](../../scripts/spic-input.mjs)

After each step all 584 Node tests, four Python firmware comparisons, and the synthetic export test passed. Eleven historical traces matched and 16 input files passed their integrity checks. The strict, erased, and timed resets ran twice per step. Their stop clocks were 61,988, 4,705,639, and 4,706,500. The separate peripheral LDS probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [Peripheral LDS timing](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step matched the reference PF4-low and PF4-high endpoints, including CPU state, SRAM, clock and instruction counts, RTC events, and SPI history. At the last stop both recorded 246,678 completed frames and `46 D8 B9 2C` at `0x4870` through `0x4873`. Three separate replays per path and step also checked `0x00`, `0xFF`, and the selected reference value, for 288 comparisons. [Recorded results](reset-runs.json)
