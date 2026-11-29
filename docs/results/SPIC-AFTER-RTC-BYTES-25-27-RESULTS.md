# SPIC replies twenty-five through twenty-seven after the second RTC read

BrewControl 1.1.27 received the reply to the third `0x02` on frame 246,657. It decremented the 16-bit counter at `0x497A` from `0x013D` to `0x013C` and started sending `02 02 02` again from the same SRAM buffer. The next open input is the reply to the third byte of this second pass, on frame **246,660** at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-22-24-RESULTS.md) · [Per-path clocks and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | TX source | RX destination | Next TX source | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 246,657 | `0x02` | `0x476D` | `0x4872` | `0x476B` | 100 | 53,771,491 | 53,771,529 |
| 246,658 | `0x02` | `0x476B` | `0x4870` | `0x476C` | 87 | 53,771,578 | 53,771,616 |
| 246,659 | `0x02` | `0x476C` | `0x4871` | `0x476D` | 101 | 53,771,679 | 53,771,717 |

The two reference columns use ADC phase 0 with earlier PF6 and PF7 low. Across all 32 paths the final stop ranged from 53,771,581 to 53,771,909 emulator clocks. The four separate controls at ADC phase 79 stopped at `0x0132B2` with the preceding identifier STOP pending.

## Transmit buffer and receive slots

The firmware read `SPIC.DATA` at data address `0x08C3` and stored each MISO byte unchanged at word PC `0x00FD27`. Within each of the three intervals, all 256 values on a given path produced the same instruction sequence, next MOSI, and stop clock. Only the receive slot shown in the table differed in the terminal SRAM image. The next DATA read stopped before retirement with `SPI_UNKNOWN_RX`. [SPIC implementation](../../src/peripherals/spic.mjs)

On the PF4-low reference path, the third reply to the first pass reached `0x4872` at clock 53,771,396. Word PCs `0x00FD3C` and `0x00FD3D` wrote `3C 01` at clocks 53,771,427 and 53,771,429. The firmware then loaded `0x476B` at 53,771,448 and began frame 246,658 at 53,771,457. The length at `0x4975` stayed three. The following two steps both read `0x013C` from the counter. The only PORTC output write in the three intervals was at word PC `0x00FD5A` after frame 246,659, setting PC3 in the output latch.

## Coverage and reference runs

Each byte was swept independently across all four active ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both fresh PF4 levels. Each sweep ran 8,192 byte cases. Earlier replies were fixed to the reference sequence. To reproduce these runs, append successively `B6 49 D5` to the preceding profile’s `--synthetic-spic-next-rx` sequence. The profile uses calibration `5A 03`, PE2 high, PA1 at `0x000`, eight opening RTC zero bytes, identifier `A5 5A C3 3C 96 69 87 78`, and a second RTC read of `85 34 12 2B 17 09 26 00`. These reference inputs are synthetic. [Reference prefix](SPIC-AFTER-RTC-BYTES-22-24-RESULTS.md) · [SPI wire input](../../scripts/spic-input.mjs)

After each step all 584 Node tests, four Python firmware comparisons, and the synthetic export test passed. Eleven historical traces matched and 16 input files passed their integrity checks. The strict, erased, and timed resets ran twice per step. Their stop clocks were 61,988, 4,705,639, and 4,706,500. The separate peripheral LDS probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [Peripheral LDS timing](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step matched the reference PF4-low and PF4-high endpoints, including CPU state, SRAM, clock and instruction counts, RTC events, and SPI history. At the last stop both recorded 246,660 completed frames and `49 D5 B6 2C` at `0x4870` through `0x4873`. Three separate replays per path and step also checked `0x00`, `0xFF`, and the selected reference value, for 288 comparisons. [Recorded results](reset-runs.json)
