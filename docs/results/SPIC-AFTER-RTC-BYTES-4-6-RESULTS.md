# SPIC replies four through six after the second RTC read

BrewControl 1.1.27 received the SPIC replies to `0x1D`, `0x00`, and `0x45` on all 32 ADC and GPIO paths. The reply to `0x1D` filled the fourth receive slot. The next transfer reused the buffer from its first address, `0x4870`. The next open input is the reply to `0x00` on SPIC frame **246,639** at word PC `0x00FD24`. [Preceding three SPIC replies](SPIC-AFTER-RTC-RESULTS.md) · [Path timings and evidence hashes](reset-runs.json)

| SPIC frame | MOSI | SRAM destination | Next MOSI | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | ---: | ---: | ---: |
| 246,636 | `0x1D` | `0x4873` | `0x00` | 260 | 53,768,791 | 53,768,829 |
| 246,637 | `0x00` | `0x4870` | `0x45` | 78 | 53,768,869 | 53,768,907 |
| 246,638 | `0x45` | `0x4871` | `0x00` | 92 | 53,768,961 | 53,768,999 |

The two stop-clock columns use ADC phase 0 with earlier PF6 and PF7 low. Each step swept all 256 wire values on all 32 paths, totaling 8,192 cases per step. The paths cover four ADC clock groups (0, 11, 87, 131), both earlier PF6 and PF7 levels, and both levels of the fresh PF4 sample. The four phase-79 controls stopped at `0x0132B2` with the identifier STOP pending.

## Receive buffer reuse

In every case the firmware read `SPIC.DATA` at data address `0x08C3` and stored the unmodified byte at word PC `0x00FD27`. All 256 values on a given path produced the same instruction sequence and stop clock at the next open DATA read. At that stop the SRAM images differed only at the address shown in the table. The last stop across all paths ranged from 53,768,863 to 53,769,191 emulator clocks. [SPIC implementation](../../src/peripherals/spic.mjs)

After the fourth reply, the firmware wrote `00 45 00 01` at `0x476B` through `0x476E`. On the low-PF4 reference path it stored the received byte at clock 53,768,536, prepared the four outgoing bytes from clocks 53,768,627 through 53,768,639, and wrote the first `0x00` to SPIC at 53,768,757. Word PC `0x00FD1A` loaded the bytes for transmission. The fifth and sixth replies overwrote `0x4870` and `0x4871`. At the final stop the third byte of the new transmit buffer, `0x00` from `0x476D`, had completed on the wire.

## Reference inputs and verification

All runs retained calibration `5A 03`, PE2 high, PA1 at `0x000`, eight zero bytes on the first RTC read, identifier `A5 5A C3 3C 96 69 87 78`, and second RTC read `85 34 12 2B 17 09 26 00`. Post-RTC replies one through three were fixed at `A5 5A 3C`. The fifth-byte sweep fixed the fourth at `0xC3`. The sixth-byte sweep fixed the fourth and fifth at `C3 96`. The cold starts used `0x69` for the sixth reply. To reproduce the successive stops, append one, two, or all three values from `0xC3,0x96,0x69` to the preceding profile’s `--synthetic-spic-next-rx` sequence. These are synthetic inputs. [SPI wire input](../../scripts/spic-input.mjs)

Each step passed all 584 Node tests, four Python firmware comparisons, and the synthetic export test. Eleven historical traces matched and 16 input files passed the integrity checks. The strict, erased, and timed reset scenarios each ran twice per step, for 18 standard runs, and stopped at 61,988, 4,705,639, and 4,706,500 clocks respectively. The separate peripheral LDS timing probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

Two additional cold starts per step reproduced the full run from reset with fresh PF4 low and high. CPU registers, SRAM, RTC events, instruction and clock counts, and SPI transfer history matched the corresponding matrix cases. Both final cold starts counted 246,639 completed SPIC frames and contained `96 69 3C C3` at `0x4870` through `0x4873`. At each step three values per path were also checked on freshly reconstructed machines, for 96 comparisons per step. [Recorded results](reset-runs.json)
