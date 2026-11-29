# SPIC replies forty-six through forty-eight after the second RTC read

BrewControl 1.1.27 finished its eighth pass through `02 02 02` on frame 246,678. The repeat counter at `0x497A` fell from `0x0136` to `0x0135`. The firmware returned to the start of the buffer and received replies to the first two bytes of the ninth pass. Its next open input is the reply to the third `0x02` on frame **246,681** at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-43-45-RESULTS.md) · [Per-path clocks and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | Synthetic reference RX | TX source | RX destination | Next TX source | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | --- | --- | ---: | ---: | ---: |
| 246,678 | `0x02` | `0xB3` | `0x476D` | `0x4872` | `0x476B` | 100 | 53,773,507 | 53,773,545 |
| 246,679 | `0x02` | `0x4C` | `0x476B` | `0x4870` | `0x476C` | 87 | 53,773,594 | 53,773,632 |
| 246,680 | `0x02` | `0xE7` | `0x476C` | `0x4871` | `0x476D` | 101 | 53,773,695 | 53,773,733 |

The two reference columns use ADC phase 0 with earlier PF6 and PF7 low. Across all 32 paths the final stop ranged from 53,773,597 to 53,773,925 emulator clocks. The four separate controls at ADC phase 79 stopped at `0x0132B2` with the preceding identifier STOP pending.

From the DATA read for the third byte on frame 246,678 to the same read on frame 246,681, every path advanced 288 emulator clocks and retired 175 instructions.

## Loop branch and receive slots

The firmware read `SPIC.DATA` at data address `0x08C3` and stored each MISO byte unchanged at word PC `0x00FD27`. Within each of the three intervals, all 256 values on a given path produced the same instruction sequence, next MOSI, and stop clock. Only the receive slot shown in the table differed in the terminal SRAM image. The next DATA read stopped before retirement with `SPI_UNKNOWN_RX`. [SPIC implementation](../../src/peripherals/spic.mjs)

On all 32 paths, `SBIW` at word PC `0x00FD3B` decremented the counter after frame 246,678. On the PF4-low reference path the two stores wrote `35 01` at clocks 53,773,443 and 53,773,445. The branch at `0x00FD45` returned to `0x00FD16`. The sender then loaded the first byte at `0x476B` at clock 53,773,464 and started frame 246,679 at 53,773,473. All three steps read a transfer length of three. The following two replies left the counter at `0x0135`. Word PC `0x00FD5A` set PC3 in the PORTC output latch after frame 246,680.

## Coverage and reference runs

Each byte was swept independently across all four active ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both fresh PF4 levels. Each sweep ran 8,192 byte cases, totaling 24,576 across the three transfers. Earlier replies were fixed to the reference sequence. To reproduce these runs, append successively `B3 4C E7` to the preceding profile’s `--synthetic-spic-next-rx` sequence. The profile uses calibration `5A 03`, PE2 high, PA1 at `0x000`, eight opening RTC zero bytes, identifier `A5 5A C3 3C 96 69 87 78`, and a second RTC read of `85 34 12 2B 17 09 26 00`. These reference inputs are synthetic. [Reference prefix](SPIC-AFTER-RTC-BYTES-43-45-RESULTS.md) · [SPI wire input](../../scripts/spic-input.mjs)

After each step all 584 Node tests, four Python firmware comparisons, and the synthetic export test passed. Eleven historical traces matched and 16 input files passed their integrity checks. The strict, erased, and timed resets ran twice per step. Their stop clocks were 61,988, 4,705,639, and 4,706,500. The separate peripheral LDS probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [Peripheral LDS timing](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step matched the reference PF4-low and PF4-high endpoints, including CPU state, SRAM, clock and instruction counts, RTC events, and SPI history. At the last stop both recorded 246,681 completed frames and `4C E7 B3 2C` at `0x4870` through `0x4873`. Three separate replays per path and step also checked `0x00`, `0xFF`, and the selected reference value, for 288 comparisons. [Recorded results](reset-runs.json)
