# Completing the second RTC read and sampling PF4

BrewControl 1.1.27 received all eight bytes of the second MCP79412 read at `0x6F` and ended it with a master NACK and STOP. The next open input on all 32 timing and GPIO branches is the SPIC reply at word PC `0x00FD24`. The firmware has transmitted `0x00` and reads `SPIC.DATA` at `0x08C3`. On the phase-0 reference path with earlier PF6/PF7 low, the halt occurs at **53,768,283 emulator clocks** with fresh PF4 low and **53,768,321** with fresh PF4 high. [Preceding RTC weekday, date, and month](TWIE-RTC-READ-BYTES-4-6-RESULTS.md) · [Per-path timings and reset evidence](reset-runs.json)

| Input | Word PC | Values per incoming path | Firmware cases | Next input |
| --- | --- | ---: | ---: | --- |
| RTC year at offset `0x06` | `0x01334D` | 256 | 4,096 | RTC control byte at `0x01334D` |
| RTC control at offset `0x07` | `0x01334D` | 256 | 4,096 | Fresh PORTF sample at `0x0079C5` |
| PORTF input | `0x0079C5` | 64 | 1,024 | SPIC reply at `0x00FD24` |

Each row ran on the four available ADC phase representatives (0, 11, 87, 131), both earlier PF6 levels, and both earlier PF7 levels. The first six RTC bytes were `85 34 12 2B 17 09`. The year sweep included the full raw range, including invalid BCD values. The control sweep held the year at `0x26`. The GPIO sweep held the year and control bytes at `26 00`. These reference values are synthetic. The profile retained calibration `0x5A/0x03`, PE2 high, PA1 at `0x000`, eight zero bytes on the opening RTC read, and the identifier `A5 5A C3 3C 96 69 87 78`. [MCP79412 year register](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=20) · [MCP79412 control register](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=27)

## PORTF timing during the final RTC byte

All 256 year values on each path produced the same instruction sequence and stop clock at the request for byte eight. Across each set of SRAM images, the year byte at `0x41DC` was the only byte that differed. The low/low phase-0 reference stored the year at clock 53,764,744 and requested the control byte at 53,764,752.

All 256 control values on each path reached the same `PORTF.IN` instruction, with identical SRAM and seven received bytes counted at `0x4219`. At that boundary the control byte had already reached the bus on one path (phase 87, earlier PF6 and PF7 low). It was still pending on the other 15. On every path `0x41DD` still held `0x78` from the earlier identifier read. The final RTC byte reached SRAM after the port sample.

The GPIO instruction stops at CPU clock 53,767,516 or 53,767,517. It samples `PORTF.IN` one clock later, at 53,767,517 or 53,767,518. PF0 is driven low and PF3 high, giving 64 legal raw values per path. The firmware reads `0x10` from SRAM `0x475C` and masks the port value at word PC `0x0079C9`. The 32 raw port values at each fresh PF4 level produced the same instruction sequence and endpoint on each incoming path. [GPIO input model](../../src/peripherals/gpio.mjs)

## Reference trace

| Event on phase 0 with earlier PF6/PF7 low | Fresh PF4 low | Fresh PF4 high |
| --- | ---: | ---: |
| PORTF bus sample | 53,767,518 | 53,767,518 |
| RTC control byte on wire | 53,767,633 | 53,767,633 |
| RTC control byte stored at `0x41DD` | 53,767,711 | 53,767,712 |
| Master NACK and STOP on wire | 53,768,039 | 53,768,040 |
| SPIC writes `0x00` | 53,768,249 | 53,768,287 |
| Unknown SPIC reply, CPU stop | 53,768,283 | 53,768,321 |
| Retired instructions at SPIC stop | 37,322,901 | 37,322,925 |

All GPIO cases stored the eight RTC bytes at `0x41D6`–`0x41DD`. The receive count at `0x4219` reached the requested length of eight from `0x4217`. The firmware issued `TWIE.MASTER.CTRLC = 0x07` at word PC `0x013331` to NACK the last byte and send STOP. Across all paths the following SPIC read stopped between 53,768,185 and 53,768,513 clocks. The two reference cold starts independently counted 246,633 completed SPIC frames at that read. [TWIE master](../../src/peripherals/twie.mjs) · [SPIC receive handling](../../src/peripherals/spic.mjs)

## Regression and reset evidence

Each of the three steps passed all 584 Node tests, four Python firmware comparison tests, and the synthetic export test. Eleven historical traces matched and all 16 original input files passed their integrity checks. The strict, erased, and timed reset scenarios each ran twice per step, for 18 standard reset runs. Their respective stop clocks were 61,988, 4,705,639, and 4,706,500. Four additional runs from the reset vector reproduced the eighth-byte request, the unsupplied GPIO read, and both fresh PF4 branches at the SPIC read. Four phase-79 cases per step retained the earlier stop at `0x0132B2` while the identifier STOP was pending. The separate direct-peripheral LDS timing probe still measures one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

To replay the RTC inputs, add `--synthetic-twie-after-eui-rtc-read-bytes 0x85,0x34,0x12,0x2B,0x17,0x09,0x26,0x00` to the existing acknowledged post-identifier profile. For the phase-0 low/low reference append `53767518:0x08` (fresh PF4 low) or `53767518:0x18` (high) to the existing chronological `--synthetic-portf-in` sample list. Omitting this last port sample reproduces the GPIO stop. [RTC input handling](../../scripts/twie-input.mjs) · [Cycle-specific port samples](../../scripts/portf-input.mjs)
