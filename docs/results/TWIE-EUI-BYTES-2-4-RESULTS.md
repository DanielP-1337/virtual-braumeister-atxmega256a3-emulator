# MCP79412 identifier bytes two through four

BrewControl 1.1.27 reaches the **fifth identifier byte** from I²C address `0x57` at word PC `0x01334D`. A run from the reset vector using the synthetic identifier prefix `A5 5A C3 3C` stopped there after **37,292,874 instructions and 53,723,169 emulator clocks**. The physical identifier bytes are unknown. [Previous firmware stop](TWIE-EUI-READ-RESULTS.md) · [Board and capture guide](../hardware/README.md#capturing-the-power-on-read-at-0x57)

| Byte tested | EEPROM offset | Earlier synthetic bytes | SRAM destination | Clock at next request, phase 0 / PF6 low | Next byte |
| ---: | --- | --- | --- | ---: | ---: |
| 2 | `0xF1` | `0xA5` | `0x41D7` | 53,717,235 | 3 |
| 3 | `0xF2` | `0xA5 0x5A` | `0x41D8` | 53,720,202 | 4 |
| 4 | `0xF3` | `0xA5 0x5A 0xC3` | `0x41D9` | 53,723,169 | 5 |

Each step executed all 256 possible values at the indicated offset, on both PF6 branches and in all five ADC polling groups. That gives **2,560 firmware executions per byte, 7,680 total**. Each run kept calibration `0x5A/0x03`, PE2 high, the eight zero replies from the earlier RTC transaction, and the PA1 sample `0x000`. Earlier identifier bytes were fixed to the prefix shown in each row.

The firmware writes `0x02` to `TWIE.MASTER.CTRLC` at `0x01334D` for each continuation. The master ACKs the preceding byte and receives the new one. The firmware reads it at `0x013324`, writes it to the next receive-buffer cell at `0x01332A`, and advances the counter at SRAM `0x4219`. With byte five open the counter is 4, the requested index is 4 (offset `0xF4`), and the emulator stops before committing the next master ACK. [TWIE input tests](../../tests/twie-eui-continuation.test.mjs)

## Timing by branch

For a given phase and PF6 level, all 256 current-byte values followed the same instruction sequence and reached the same clock. Only the newly written buffer cell varied across the resulting 16 KiB SRAM images. The code did not read any of the earlier identifier bytes from that buffer during those intervals.

| ADC phase representative | PORTF sample | Clock before byte 3 | Clock before byte 4 | Clock before byte 5 |
| ---: | --- | ---: | ---: | ---: |
| 0 | 0x08 | 53,717,235 | 53,720,202 | 53,723,169 |
| 0 | 0x48 | 53,717,234 | 53,720,201 | 53,723,168 |
| 11 | 0x08 | 53,717,303 | 53,720,270 | 53,723,237 |
| 11 | 0x48 | 53,717,302 | 53,720,269 | 53,723,236 |
| 79 | 0x08 | 53,717,530 | 53,720,497 | 53,723,464 |
| 79 | 0x48 | 53,717,568 | 53,720,535 | 53,723,502 |
| 87 | 0x08 | 53,717,099 | 53,720,066 | 53,723,033 |
| 87 | 0x48 | 53,717,098 | 53,720,065 | 53,723,032 |
| 131 | 0x08 | 53,717,167 | 53,720,134 | 53,723,101 |
| 131 | 0x48 | 53,717,166 | 53,720,133 | 53,723,100 |

## Verification

Every matrix run matched the preceding verified stop for its phase and port, including CPU, SRAM, TWIE state, bus events and instruction path. The additional run from reset matched the earlier single-byte trace hash and the CPU, SRAM and TWIE state after each of the four supplied bytes. The last stop lies between 53,723,032 and 53,723,502 emulator clocks across the ten paths. [Reset and branch results](reset-runs.json)

After each of the three steps, all **569 Node regressions**, four Python comparison tests and the synthetic export test passed. All 11 historical trace comparisons and 16 original-file checks passed. The strict, erased and timed reset controls each ran twice per step, for **18 standard reset runs**. The separate direct-peripheral `LDS` probe still measured one emulator clock against two documented clocks. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

To replay the four-byte example, add `--synthetic-twie-eui-read ack,ack,ack,0xA5 --synthetic-twie-eui-next-bytes 0x5A,0xC3,0x3C` to the existing RTC and startup input profile. The continuation accepts a finite list of up to seven bytes after the first. The next unprovided byte produces `TWI_UNKNOWN_DATA`. [Runner input](../../scripts/twie-input.mjs)
