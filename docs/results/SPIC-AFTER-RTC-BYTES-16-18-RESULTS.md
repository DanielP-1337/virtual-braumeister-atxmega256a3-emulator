# SPIC replies sixteen through eighteen after the second RTC read

BrewControl 1.1.27 received the reply to the last byte of `00 4E 00 01` on frame 246,648. It then prepared `00 4F 00 1D` and received the replies to its first two bytes on frames 246,649 and 246,650. Frame **246,651** sent the third byte, `0x00` from `0x476D`. Its reply is the next open input at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-13-15-RESULTS.md) · [Path timings and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | TX source | RX destination | Next MOSI | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 246,648 | `0x01` | `0x476E` | `0x4873` | `0x00` | 264 | 53,770,319 | 53,770,357 |
| 246,649 | `0x00` | `0x476B` | `0x4870` | `0x4F` | 78 | 53,770,397 | 53,770,435 |
| 246,650 | `0x4F` | `0x476C` | `0x4871` | `0x00` | 92 | 53,770,489 | 53,770,527 |

The two stop-clock columns use ADC phase 0 with earlier PF6 and PF7 low. Each step swept all 256 wire values on all 32 paths, totaling 8,192 cases per step. The paths cover four ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both levels of the fresh PF4 sample. The four phase-79 controls stopped at `0x0132B2` with the identifier STOP pending.

## Transmit buffer and PORTC

In every case the firmware read `SPIC.DATA` at data address `0x08C3` and stored the unmodified byte at word PC `0x00FD27`. All 256 values on a given path produced the same instruction sequence and stop clock at the next open DATA read. At that stop the SRAM images differed only at the address shown in the table. The last stop across all paths ranged from 53,770,391 to 53,770,719 emulator clocks. [SPIC implementation](../../src/peripherals/spic.mjs)

On the low-PF4 reference path the firmware stored the sixteenth reply at clock 53,770,060. Word PCs `0x008098`, `0x008099`, `0x00809B`, `0x00809D` then wrote the fifth transmit buffer `00 4F 00 1D` to `0x476B` through `0x476E`, at clocks 53,770,155, 53,770,157, 53,770,162, 53,770,167, respectively. Word PC `0x00FD1A` loaded its first byte at 53,770,276, and frame 246,649 started at 53,770,285. The receive buffer also wrapped from `0x4873` to `0x4870` on that frame.

After the reply to `0x01`, the firmware set PC4 in the output latch, cleared PC3, then issued two PC4 clears. The instructions were `0x00FD49`, `0x0080AE`, `0x0080B4`, `0x00FD07`, in that order. The reply to `0x00` produced no PORTC output writes. After the reply to `0x4F`, word PC `0x00FD5A` wrote `0x08` to `PORTC.OUTSET` to set the PC3 output latch. All 8,192 cases per step reproduced the sequence of register writes. [GPIO register map](../../src/peripherals/gpio.mjs) · [Per-path results](reset-runs.json)

## Reference inputs and verification

The sweeps and reference cold starts used calibration `5A 03`, PE2 high, PA1 at `0x000`, eight zero bytes on the first RTC read, identifier `A5 5A C3 3C 96 69 87 78`, and second RTC read `85 34 12 2B 17 09 26 00`. The first fifteen post-RTC replies were `A5 5A 3C C3 96 69 87 78 4B B4 D2 2D 1E E1 6A`. The seventeenth-byte sweep fixed reply sixteen at `0x95`. The eighteenth-byte sweep fixed replies sixteen and seventeen at `95 C9`. The final reference runs used `0x36` for reply eighteen. To reproduce the three stops, append the first one, two, or three bytes from `0x95,0xC9,0x36` to the preceding profile’s `--synthetic-spic-next-rx` sequence. Each sweep varied only its current byte. All reference bytes are synthetic. [SPI wire input](../../scripts/spic-input.mjs)

Each step passed all 584 Node tests, four Python firmware comparisons, and the synthetic export test. Eleven historical traces matched and 16 input files passed the integrity checks. The strict, erased, and timed reset scenarios each ran twice per step, for 18 standard runs, and stopped at 61,988, 4,705,639, and 4,706,500 clocks respectively. The separate peripheral LDS timing probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step reproduced the full run from reset with fresh PF4 low and high. CPU registers, SRAM, RTC events, instruction and clock counts, and SPI transfer history matched the corresponding matrix cases. Both final cold starts counted 246,651 completed SPIC frames and contained `C9 36 6A 95` at `0x4870` through `0x4873`. At each step three values per path were also checked on freshly reconstructed machines, for 96 comparisons per step. [Recorded results](reset-runs.json)
