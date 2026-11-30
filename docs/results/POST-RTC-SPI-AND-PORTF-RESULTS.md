# SPIC dataflow and PORTF samples after the second RTC read

The latest verified paths stopped at `0x00FD24` (`SPI_UNKNOWN_RX`, 64 paths) after 53,799,842–53,799,958 emulator clocks. Their last consumed SPIC frames were 246,949–246,952. The starting point is the pending reply on frame 246,681. The first span overlaps the individual sweeps beginning at that frame. [Individual byte sweeps](SPIC-AFTER-RTC-REPEAT-CONTINUATION.md) · [Reset results and evidence hashes](reset-runs.json)

| Step | Incoming paths | Verified outcomes | Inputs checked | Last SPIC frame read | Stop clock range |
| --- | ---: | ---: | --- | ---: | ---: |
| SPIC span 1 | 32 | 32 | 269–272 further independent replies per path | 246,949–246,952 | 53,799,772–53,799,773 |
| PORTF sample 1 | 32 | 64 | 2,048 legal PORTF samples | 246,949–246,952 | 53,799,842–53,799,958 |

## What the firmware reads

For SPI, the native AVR instruction stream was traced from frame 246,681. Each MISO read received its own symbolic identity. The verifier followed copies through registers and SRAM and checked that variable operands did not affect a control decision, pointer, or external write before each reported endpoint. Three native executions per incoming path also compared a varying byte sequence, all-zero new replies, and all-ones new replies. The tests used the earlier reference prefix on each path. [SPI register and SRAM dataflow verifier](../../verification/gpio/spic-register-dataflow.mjs)

At PORTF sample 1, the firmware read `PORTF.IN` at word PC `0x0079C5` and masked the result at `0x0079C9`. The SRAM mask was `0x20`. The model admitted 64 raw inputs per incoming path. Each raw value was executed through the next open input. Values in the same mask group matched in CPU state, SRAM, peripheral state, clocks, and subsequent bus traffic.

## Reset evidence

All Node regressions passed at each of the 2 steps (591 tests per step), together with four Python firmware comparisons and the synthetic export test. Eleven historical traces and 16 original inputs matched. Strict, erased, and timed resets each ran twice per step, for 12 standard reset runs. They reproduced stops at 61,988, 4,705,639, and 4,706,500 clocks. The separate peripheral LDS probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls)

Two additional cold starts per step independently checked the PF4-low and PF4-high reference paths from reset vector zero. Each matched the recorded machine state and all 49 archived SPIC boundaries through post-RTC reply 48. The four held ADC-phase-79 controls retained the pending identifier STOP at word PC `0x0132B2`. The firmware, the physical board inputs, and the per-case traces stay local. The evidence hashes refer to the compressed local matrices.
