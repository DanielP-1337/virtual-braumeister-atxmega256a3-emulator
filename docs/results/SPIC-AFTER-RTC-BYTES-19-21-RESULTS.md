# SPIC replies nineteen through twenty-one after the second RTC read

BrewControl 1.1.27 received the replies to the last two bytes of `00 4F 00 1D` on frames 246,651 and 246,652. It then set the transfer length to two, sent the sequence `00 22`, and read the first reply on frame 246,653. The next open input is the reply to `0x22` on frame **246,654** at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-16-18-RESULTS.md) · [Path timings and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | TX source | RX destination | Next MOSI | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 246,651 | `0x00` | `0x476D` | `0x4872` | `0x1D` | 78 | 53,770,567 | 53,770,605 |
| 246,652 | `0x1D` | `0x476E` | `0x4873` | `0x00` | 243 | 53,770,810 | 53,770,848 |
| 246,653 | `0x00` | `0x476B` | `0x4870` | `0x22` | 78 | 53,770,888 | 53,770,926 |

The two stop-clock columns use ADC phase 0 with earlier PF6 and PF7 low. Each step swept all 256 wire values on all 32 paths, totaling 8,192 cases per step. The paths cover four ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both levels of the fresh PF4 sample. The four phase-79 controls stopped at `0x0132B2` with the identifier STOP pending.

## Transmit buffer and PORTC

In every case the firmware read `SPIC.DATA` at data address `0x08C3` and stored the unmodified byte at word PC `0x00FD27`. All 256 values on a given path produced the same instruction sequence and stop clock at the next open DATA read. At that stop the SRAM images differed only at the address shown in the table. The last stop across all paths ranged from 53,770,790 to 53,771,118 emulator clocks. [SPIC implementation](../../src/peripherals/spic.mjs)

The outgoing zero on frame 246,651 came from `0x476D`. After the reply to `0x1D` reached `0x4873` at clock 53,770,572 on the low-PF4 reference path, word PCs `0x00806C` and `0x00806D` wrote `00 22` at `0x476B` and `0x476C`. Word PCs `0x008070` and `0x008072` set the little-endian transfer length at `0x4975` to two. The four SRAM slots now held `00 22 00 1D`. The two trailing bytes came from the preceding buffer. Word PC `0x00FD1A` loaded the new leading zero at 53,770,767, and frame 246,653 started at 53,770,776. Its reply went to `0x4870`.

Both reference cold starts for frame 246,652 recorded the transfer loop reading the old length of four, the caller storing two, and the loop reading back two at word PCs `0x00FD11` and `0x00FD12`. The four PORTC output writes occurred in this same interval. In order, the firmware set PC4, cleared PC3, and issued two PC4 clears in the output latch. The corresponding word PCs were `0x00FD49`, `0x00807C`, `0x008080`, `0x00FD07`. Neither of the other two intervals contained a PORTC output write. [GPIO register map](../../src/peripherals/gpio.mjs) · [Per-path results](reset-runs.json)

## Reference inputs and verification

The sweeps and reference cold starts used calibration `5A 03`, PE2 high, PA1 at `0x000`, eight zero bytes on the first RTC read, identifier `A5 5A C3 3C 96 69 87 78`, and second RTC read `85 34 12 2B 17 09 26 00`. The first eighteen post-RTC replies were `A5 5A 3C C3 96 69 87 78 4B B4 D2 2D 1E E1 6A 95 C9 36`. The sweep of reply twenty fixed reply nineteen at `0xD3`. The sweep of reply twenty-one fixed the two preceding replies at `D3 2C`. The final reference runs used `0xB1` for reply twenty-one. To reproduce the three stops, append the first one, two, or three bytes from `0xD3,0x2C,0xB1` to the preceding profile’s `--synthetic-spic-next-rx` sequence. Each sweep varied its current byte. All reference bytes are synthetic. [SPI wire input](../../scripts/spic-input.mjs)

Each step passed all 584 Node tests, four Python firmware comparisons, and the synthetic export test. Eleven historical traces matched and 16 input files passed the integrity checks. Each verified step includes two runs of the strict, erased, and timed reset scenarios, for 18 standard runs at 61,988, 4,705,639, and 4,706,500 clocks respectively. On the first attempt for frame 246,651, Windows reported a file-open error while saving the erased-EEPROM result. The full regression suite and reset controls were repeated with one worker and the same SPI matrix. The separate peripheral LDS timing probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step reproduced the full run from reset with fresh PF4 low and high. CPU registers, SRAM, RTC events, instruction and clock counts, and SPI transfer history matched the corresponding matrix cases. Both final cold starts counted 246,654 completed SPIC frames and contained `B1 36 D3 2C` at `0x4870` through `0x4873`. At each step three values per path were also checked on freshly reconstructed machines, for 96 comparisons per step. [Recorded results](reset-runs.json)
