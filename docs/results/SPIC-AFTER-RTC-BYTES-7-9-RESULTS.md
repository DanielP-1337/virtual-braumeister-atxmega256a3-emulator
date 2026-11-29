# SPIC replies seven through nine after the second RTC read

BrewControl 1.1.27 received three more SPIC replies on all 32 ADC and GPIO paths. Frame 246,639 sent the third byte of the outgoing buffer `00 45 00 01`. After frame 246,640 the firmware prepared `00 46 01 3E` and restarted the receive buffer at `0x4870`. The next open input is the reply to `0x46` on frame **246,642** at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-BYTES-4-6-RESULTS.md) · [Path timings and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | SRAM destination | Next MOSI | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | ---: | ---: | ---: |
| 246,639 | `0x00` | `0x4872` | `0x01` | 78 | 53,769,039 | 53,769,077 |
| 246,640 | `0x01` | `0x4873` | `0x00` | 260 | 53,769,299 | 53,769,337 |
| 246,641 | `0x00` | `0x4870` | `0x46` | 78 | 53,769,377 | 53,769,415 |

The two stop-clock columns use ADC phase 0 with earlier PF6 and PF7 low. Each step swept all 256 wire values on all 32 paths, totaling 8,192 cases per step. The paths cover four ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both levels of the fresh PF4 sample. The four phase-79 controls stopped at `0x0132B2` with the identifier STOP pending.

## Change of transmit buffer

In every case the firmware read `SPIC.DATA` at data address `0x08C3` and stored the unmodified byte at word PC `0x00FD27`. All 256 values on a given path produced the same instruction sequence and stop clock at the next open DATA read. At that stop the SRAM images differed only at the address shown in the table. The last stop across all paths ranged from 53,769,279 to 53,769,607 emulator clocks. [SPIC implementation](../../src/peripherals/spic.mjs)

After the eighth reply at `0x4873`, the firmware wrote `00 46 01 3E` to `0x476B` through `0x476E`. On the low-PF4 reference path it stored the reply at clock 53,769,044, wrote the four outgoing bytes between clocks 53,769,135 and 53,769,147, and started transmitting the first `0x00` at 53,769,265. The ninth reply overwrote `0x4870`. The firmware then loaded `0x46` from `0x476C` at word PC `0x00FD1A` and sent it on frame 246,642. At the final stop the transfer had completed and the firmware was waiting to read the reply.

## Reference inputs and verification

The sweeps and the additional cold starts used calibration `5A 03`, PE2 high, PA1 at `0x000`, eight zero bytes on the first RTC read, identifier `A5 5A C3 3C 96 69 87 78`, and second RTC read `85 34 12 2B 17 09 26 00`. The sweeps fixed the first six post-RTC replies at `A5 5A 3C C3 96 69`. The eighth-byte sweep fixed the seventh at `0x87`. The ninth-byte sweep fixed the seventh and eighth at `87 78`. The final reference runs used `0x4B` for the ninth reply. To reproduce the three stops, append the first one, two, or three bytes from `0x87,0x78,0x4B` to the preceding profile’s `--synthetic-spic-next-rx` sequence. All three values are synthetic. [SPI wire input](../../scripts/spic-input.mjs)

Each step passed all 584 Node tests, four Python firmware comparisons, and the synthetic export test. Eleven historical traces matched and 16 input files passed the integrity checks. The strict, erased, and timed reset scenarios each ran twice per step, for 18 standard runs, and stopped at 61,988, 4,705,639, and 4,706,500 clocks respectively. The separate peripheral LDS timing probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step reproduced the full run from reset with fresh PF4 low and high. CPU registers, SRAM, RTC events, instruction and clock counts, and SPI transfer history matched the corresponding matrix cases. Both final cold starts counted 246,642 completed SPIC frames and contained `4B 69 87 78` at `0x4870` through `0x4873`. At each step three values per path were also checked on freshly reconstructed machines, for 96 comparisons per step. [Recorded results](reset-runs.json)
