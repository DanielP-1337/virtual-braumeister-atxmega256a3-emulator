# SPIC replies after the second RTC read

After the MCP79412 completed its second eight-byte RTC read, BrewControl 1.1.27 transmitted `0x00`, `0x44`, and `0x20` on SPIC. The firmware copied all three replies to consecutive SRAM addresses. The next open input is the MISO reply to `0x1D` on frame 246,636. Across the 32 ADC and GPIO paths, the CPU stopped at word PC `0x00FD24` between 53,768,433 and 53,768,761 emulator clocks. [Preceding RTC and PF4 results](TWIE-RTC-COMPLETION-RESULTS.md) · [Per-path clocks and reset evidence](reset-runs.json)

| SPIC frame | MOSI | Earlier post-RTC MISO values held fixed | SRAM destination | Next MOSI | Next stop, PF4 low | Next stop, PF4 high |
| ---: | --- | --- | --- | --- | ---: | ---: |
| 246,633 | `0x00` | None | `0x4870` | `0x44` | 53,768,361 | 53,768,399 |
| 246,634 | `0x44` | `0xA5` | `0x4871` | `0x20` | 53,768,453 | 53,768,491 |
| 246,635 | `0x20` | `0xA5`, `0x5A` | `0x4872` | `0x1D` | 53,768,531 | 53,768,569 |

The last two columns use ADC phase 0 with earlier PF6 and PF7 low. Each row swept the current MISO byte from `0x00` through `0xFF` on all 32 branches, giving 8,192 executions per byte and 24,576 in total. The branch set covers ADC phases 0, 11, 87, and 131, both earlier PF6 and PF7 levels, and both fresh PF4 levels. The two fresh PORTF representatives are `0x08` and `0x18`. The earlier RTC study checked all 64 legal PORTF values at that sample.

The native SPI peer supplied each byte at transfer start. At word PC `0x00FD1E` the firmware wrote `SPIC.DATA` at `0x08C3`. Each mode-3 transfer used eight MSB-first bits and took 32 emulator clocks. The firmware polled STATUS, read DATA at `0x00FD24`, and stored the received byte unchanged at `0x00FD27`. For a given incoming branch all 256 replies gave the same instruction sequence and stop clock. At that stop, the 256 SRAM images differed only at the tested byte’s destination. Each case left the following MISO byte open and stopped before the next DATA read retired. [SPIC model](../../src/peripherals/spic.mjs) · [Wire input handling](../../scripts/spic-input.mjs)

The successive DATA reads were 78, 92 and 78 emulator clocks apart. On all 32 reference paths the firmware also wrote `0x08` to `PORTC.OUTSET` at `0x00FD5A` after storing the second reply and before sending `0x20`. [GPIO register map](../../src/peripherals/gpio.mjs)

The synthetic profile used calibration `5A 03`, PE2 high, PA1 at `0x000`, eight zero bytes on the opening RTC read, identifier `A5 5A C3 3C 96 69 87 78` at `0x57`, and `85 34 12 2B 17 09 26 00` on the second read at `0x6F`. To replay the three steps, append `0xA5`, then `0x5A`, then `0x3C` to the comma-separated list passed to `--synthetic-spic-next-rx` after frame 246,632. Keep the earlier inputs in order. Each prefix reproduces its corresponding next open read. These post-RTC MISO values are synthetic reference inputs. The physical board replies remain unknown.

## Regression and reset evidence

Each step passed all 584 Node tests, four Python firmware comparisons, the synthetic export test, 11 historical trace comparisons, and integrity checks for 16 original inputs. The strict, erased, and timed reset scenarios each ran twice per step (18 standard resets). Their stop clocks were 61,988, 4,705,639, and 4,706,500. The separate direct-peripheral LDS timing probe still measures one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

Two further cold starts per step (six total) replayed the complete firmware from the reset vector with fresh PF4 low and high. They matched the instruction counts, clocks, registers, SRAM, RTC events, and individual SPIC transfers. At the final stop they independently counted 246,636 completed SPIC frames on both paths. For each step an additional three byte values on every branch were also replayed from the earlier ADC checkpoint. All four ADC phase-79 controls retained their pending identifier STOP at word PC `0x0132B2`. [Per-step and per-path evidence hashes](reset-runs.json)
