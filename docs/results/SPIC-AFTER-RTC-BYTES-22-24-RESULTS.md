# SPIC replies twenty-two through twenty-four after the second RTC read

BrewControl 1.1.27 read the reply to `0x22`, the final byte of `00 22`, on frame 246,654. It prepared `02 02 02` and received the replies to its first two bytes. The next open input is the reply to the third `0x02`, sent from `0x476D` on frame **246,657**. The firmware waits at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-19-21-RESULTS.md) · [Path timings and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | TX source | RX destination | Next MOSI | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 246,654 | `0x22` | `0x476C` | `0x4871` | `0x02` | 315 | 53,771,203 | 53,771,241 |
| 246,655 | `0x02` | `0x476B` | `0x4870` | `0x02` | 87 | 53,771,290 | 53,771,328 |
| 246,656 | `0x02` | `0x476C` | `0x4871` | `0x02` | 101 | 53,771,391 | 53,771,429 |

The two stop-clock columns use ADC phase 0 with earlier PF6 and PF7 low. Each step swept all 256 wire values on all 32 paths, totaling 8,192 cases per step. The paths cover four ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both levels of the fresh PF4 sample. The four phase-79 controls stopped at `0x0132B2` with the identifier STOP pending.

## Transmit buffer and PORTC

In every case the firmware read `SPIC.DATA` at data address `0x08C3` and stored the unmodified byte at word PC `0x00FD27`. All 256 values on a given path produced the same instruction sequence and stop clock at the next open DATA read. At that stop the SRAM images differed only at the address shown in the table. The last stop across all paths ranged from 53,771,293 to 53,771,621 emulator clocks. [SPIC implementation](../../src/peripherals/spic.mjs)

On the low-PF4 reference path, the firmware stored the reply to `0x22` at clock 53,770,893. Word PCs `0x008101`, `0x008103`, `0x008105` each wrote `0x02`, in descending address order from `0x476D` to `0x476B`. Word PCs `0x008111` and `0x008113` then stored the new 16-bit transfer length of three at `0x4975`. The sender loaded the three bytes in ascending address order. It loaded the first at clock 53,771,160 and started frame 246,655 at 53,771,169. The replies on frames 246,654 and 246,656 used the same receive slot, `0x4871`.

All 32 paths and both reference cold starts recorded the length changing from two to three. After each of the first two replies to `02 02 02`, the firmware read three at both pairs of word PCs, `0x00FD33`/`0x00FD34` and `0x00FD11`/`0x00FD12`. The reply to `0x22` was followed by four PORTC output writes. The firmware set PC3, set PC4, then issued two PC4 clears. The first reply to `0x02` produced no PORTC output write. After the second reply, word PC `0x00FD5A` set PC3 in the output latch. [GPIO register map](../../src/peripherals/gpio.mjs) · [Per-path results](reset-runs.json)

## Reference inputs and verification

The sweeps and reference cold starts used calibration `5A 03`, PE2 high, PA1 at `0x000`, eight zero bytes on the first RTC read, identifier `A5 5A C3 3C 96 69 87 78`, and second RTC read `85 34 12 2B 17 09 26 00`. The first twenty-one post-RTC replies were `A5 5A 3C C3 96 69 87 78 4B B4 D2 2D 1E E1 6A 95 C9 36 D3 2C B1`. Each sweep varied its current byte. Frame 246,655 used `0x4E` for the preceding reply. Frame 246,656 used `4E 93` for the preceding two. The final reference runs used `0x6C` for reply twenty-four. To reproduce the three stops, append the first one, two, or three bytes from `0x4E,0x93,0x6C` to the preceding profile’s `--synthetic-spic-next-rx` sequence. All reference bytes are synthetic. [SPI wire input](../../scripts/spic-input.mjs)

Each step passed all 584 Node tests, four Python firmware comparisons, and the synthetic export test. Eleven historical traces matched and 16 input files passed the integrity checks. The strict, erased, and timed reset scenarios each ran twice per step, for 18 standard runs at 61,988, 4,705,639, and 4,706,500 clocks respectively. The separate peripheral LDS timing probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step reproduced the full run from reset with fresh PF4 low and high. CPU registers, SRAM, RTC events, instruction and clock counts, and SPI transfer history matched the corresponding matrix cases. Both final cold starts counted 246,657 completed SPIC frames and contained `93 6C D3 2C` at `0x4870` through `0x4873`. At each step three values per path were also checked on freshly reconstructed machines, for 96 comparisons per step. [Recorded results](reset-runs.json)
