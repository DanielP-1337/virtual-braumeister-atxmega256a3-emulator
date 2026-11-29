# SPIC replies thirteen through fifteen after the second RTC read

BrewControl 1.1.27 received the replies to the first three bytes of `00 4E 00 01` on frames 246,645 through 246,647. It stored them at `0x4870` through `0x4872`. Frame **246,648** sent the fourth byte, `0x01` from `0x476E`. Its reply is the next open input at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-10-12-RESULTS.md) · [Path timings and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | TX source | RX destination | Next MOSI | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 246,645 | `0x00` | `0x476B` | `0x4870` | `0x4E` | 78 | 53,769,885 | 53,769,923 |
| 246,646 | `0x4E` | `0x476C` | `0x4871` | `0x00` | 92 | 53,769,977 | 53,770,015 |
| 246,647 | `0x00` | `0x476D` | `0x4872` | `0x01` | 78 | 53,770,055 | 53,770,093 |

The two stop-clock columns use ADC phase 0 with earlier PF6 and PF7 low. Each step swept all 256 wire values on all 32 paths, totaling 8,192 cases per step. The paths cover four ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both levels of the fresh PF4 sample. The four phase-79 controls stopped at `0x0132B2` with the identifier STOP pending.

## Transmit buffer and PORTC

In every case the firmware read `SPIC.DATA` at data address `0x08C3` and stored the unmodified byte at word PC `0x00FD27`. All 256 values on a given path produced the same instruction sequence and stop clock at the next open DATA read. At that stop the SRAM images differed only at the address shown in the table. The last stop across all paths ranged from 53,769,957 to 53,770,285 emulator clocks. [SPIC implementation](../../src/peripherals/spic.mjs)

The two outgoing zero bytes came from different SRAM addresses. Word PC `0x00FD1A` loaded the first from `0x476B` and the third from `0x476D`. On the low-PF4 reference path the firmware stored the fifteenth reply at clock 53,769,982, loaded `0x01` from `0x476E` at 53,770,012, and started frame 246,648 at 53,770,021. This transfer had completed on the wire by the final DATA read.

The only PORTC write in these three intervals followed the reply to `0x4E`. Word PC `0x00FD5A` wrote `0x08` to `PORTC.OUTSET`, setting the PC3 bit of the output latch. The sweep verified the register, mask, and instruction address for every byte value on every path. [GPIO register map](../../src/peripherals/gpio.mjs) · [Per-path results](reset-runs.json)

## Reference inputs and verification

The sweeps and reference cold starts used calibration `5A 03`, PE2 high, PA1 at `0x000`, eight zero bytes on the first RTC read, identifier `A5 5A C3 3C 96 69 87 78`, and second RTC read `85 34 12 2B 17 09 26 00`. Each sweep began with twelve fixed post-RTC replies, `A5 5A 3C C3 96 69 87 78 4B B4 D2 2D`. The fourteenth-byte sweep fixed reply thirteen at `0x1E`. The fifteenth-byte sweep fixed replies thirteen and fourteen at `1E E1`. The final reference runs used `0x6A` for reply fifteen. To reproduce the three stops, append the first one, two, or three bytes from `0x1E,0xE1,0x6A` to the preceding profile’s `--synthetic-spic-next-rx` sequence. These reference bytes are synthetic. [SPI wire input](../../scripts/spic-input.mjs)

Each step passed all 584 Node tests, four Python firmware comparisons, and the synthetic export test. Eleven historical traces matched and 16 input files passed the integrity checks. The strict, erased, and timed reset scenarios each ran twice per step, for 18 standard runs, and stopped at 61,988, 4,705,639, and 4,706,500 clocks respectively. The separate peripheral LDS timing probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step reproduced the full run from reset with fresh PF4 low and high. CPU registers, SRAM, RTC events, instruction and clock counts, and SPI transfer history matched the corresponding matrix cases. Both final cold starts counted 246,648 completed SPIC frames and contained `1E E1 6A 2D` at `0x4870` through `0x4873`. At each step three values per path were also checked on freshly reconstructed machines, for 96 comparisons per step. [Recorded results](reset-runs.json)
