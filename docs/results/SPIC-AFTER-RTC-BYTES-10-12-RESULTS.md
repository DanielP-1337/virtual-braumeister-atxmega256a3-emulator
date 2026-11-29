# SPIC replies ten through twelve after the second RTC read

BrewControl 1.1.27 sent the last three bytes of `00 46 01 3E` on SPIC frames 246,642 through 246,644 and stored their replies in three consecutive SRAM locations. It then prepared `00 4E 00 01`. The next open input is the reply to `0x00`, the first byte of that buffer, on frame **246,645** at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-7-9-RESULTS.md) · [Path timings and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | SRAM destination | Next MOSI | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | ---: | ---: | ---: |
| 246,642 | `0x46` | `0x4871` | `0x01` | 92 | 53,769,469 | 53,769,507 |
| 246,643 | `0x01` | `0x4872` | `0x3E` | 78 | 53,769,547 | 53,769,585 |
| 246,644 | `0x3E` | `0x4873` | `0x00` | 260 | 53,769,807 | 53,769,845 |

The two stop-clock columns use ADC phase 0 with earlier PF6 and PF7 low. Each step swept all 256 wire values on all 32 paths, totaling 8,192 cases per step. The paths cover four ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both levels of the fresh PF4 sample. The four phase-79 controls stopped at `0x0132B2` with the identifier STOP pending.

## Change of transmit buffer

In every case the firmware read `SPIC.DATA` at data address `0x08C3` and stored the unmodified byte at word PC `0x00FD27`. All 256 values on a given path produced the same instruction sequence and stop clock at the next open DATA read. At that stop the SRAM images differed only at the address shown in the table. The last stop across all paths ranged from 53,769,709 to 53,770,037 emulator clocks. [SPIC implementation](../../src/peripherals/spic.mjs)

On the low-PF4 reference path the firmware stored the twelfth reply at `0x4873` at clock 53,769,552. It wrote `00 4E 00 01` to `0x476B` through `0x476E` between clocks 53,769,643 and 53,769,655. Word PC `0x00FD1A` loaded the first byte from `0x476B`, and SPIC started transmitting it at clock 53,769,773. At the final stop frame 246,645 had completed on the wire. The firmware was waiting to read its reply.

The 32 reference traces also recorded writes to the PORTC output latch. Between the tenth and eleventh reads, word PC `0x00FD5A` set the PC3 bit. Between the eleventh and twelfth reads there were no PORTC writes. After the twelfth read the firmware set PC4, cleared PC3, and wrote the PC4 clear mask twice. The per-path clock counts and the four instruction addresses for that final interval are in the snapshot. [GPIO register map](../../src/peripherals/gpio.mjs) · [Per-path results](reset-runs.json)

## Reference inputs and verification

The sweeps and reference cold starts used calibration `5A 03`, PE2 high, PA1 at `0x000`, eight zero bytes on the first RTC read, identifier `A5 5A C3 3C 96 69 87 78`, and second RTC read `85 34 12 2B 17 09 26 00`. Each sweep began with the same first nine post-RTC replies, `A5 5A 3C C3 96 69 87 78 4B`. The eleventh-byte sweep fixed the tenth reply at `0xB4`. The twelfth-byte sweep fixed the tenth and eleventh at `B4 D2`. The final reference runs used `0x2D` for the twelfth reply. To reproduce the three stops, append the first one, two, or three bytes from `0xB4,0xD2,0x2D` to the preceding profile’s `--synthetic-spic-next-rx` sequence. These three reference bytes are synthetic. [SPI wire input](../../scripts/spic-input.mjs)

Each step passed all 584 Node tests, four Python firmware comparisons, and the synthetic export test. Eleven historical traces matched and 16 input files passed the integrity checks. The strict, erased, and timed reset scenarios each ran twice per step, for 18 standard runs, and stopped at 61,988, 4,705,639, and 4,706,500 clocks respectively. The separate peripheral LDS timing probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step reproduced the full run from reset with fresh PF4 low and high. CPU registers, SRAM, RTC events, instruction and clock counts, and SPI transfer history matched the corresponding matrix cases. Both final cold starts counted 246,645 completed SPIC frames and contained `4B B4 D2 2D` at `0x4870` through `0x4873`. At each step three values per path were also checked on freshly reconstructed machines, for 96 comparisons per step. [Recorded results](reset-runs.json)
