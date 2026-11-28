# MCP79412 identifier bytes five through seven

BrewControl 1.1.27 requests the **eighth identifier byte** from I²C address `0x57` at offset `0xF7`, word PC `0x01334D`. From the reset vector, the synthetic prefix `A5 5A C3 3C 96 69 87` reaches this instruction after **37,298,802 instructions and 53,732,071 emulator clocks** with ADC phase 0 and PF6 low. The physical identifier bytes are unknown. [Previous firmware stop](TWIE-EUI-BYTES-2-4-RESULTS.md) · [Board and capture guide](../hardware/README.md#capturing-the-power-on-read-at-0x57)

| Byte tested | EEPROM offset | Earlier synthetic bytes | SRAM destination | Clock at next request, phase 0 / PF6 low | Next byte |
| ---: | --- | --- | --- | ---: | ---: |
| 5 | `0xF4` | `0xA5 0x5A 0xC3 0x3C` | `0x41DA` | 53,726,137 | 6 |
| 6 | `0xF5` | `0xA5 0x5A 0xC3 0x3C 0x96` | `0x41DB` | 53,729,104 | 7 |
| 7 | `0xF6` | `0xA5 0x5A 0xC3 0x3C 0x96 0x69` | `0x41DC` | 53,732,071 | 8 |

Each step executed all 256 possible values at the indicated offset, on both PF6 branches and in all five ADC polling groups. That gives **2,560 firmware executions per byte, 7,680 total**. Each run kept calibration `0x5A/0x03`, PE2 high, the eight zero replies from the earlier RTC transaction, and the PA1 sample `0x000`. Earlier identifier bytes were fixed to the prefix shown in each row.

For each byte, the firmware issues `TWIE.MASTER.CTRLC = 0x02` at `0x01334D`. The master ACKs the preceding byte and receives the new one. The firmware reads it at `0x013324`, stores it at `0x01332A`, and increments the counter in SRAM `0x4219` at `0x01332C`. At the next request the counter and zero-based index both equal 7. The emulator stops with `TWI_UNKNOWN_DATA` before committing the next master ACK. [TWIE input tests](../../tests/twie-eui-continuation.test.mjs)

## Timing by branch

For a given phase and PF6 level, all 256 current-byte values followed the same instruction sequence and reached the same clock. Only the newly written buffer cell varied across the resulting 16 KiB SRAM images. The code did not read any of the earlier identifier bytes from that buffer during those intervals.

| ADC phase representative | PORTF sample | Clock before byte 6 | Clock before byte 7 | Clock before byte 8 |
| ---: | --- | ---: | ---: | ---: |
| 0 | 0x08 | 53,726,137 | 53,729,104 | 53,732,071 |
| 0 | 0x48 | 53,726,136 | 53,729,103 | 53,732,070 |
| 11 | 0x08 | 53,726,205 | 53,729,172 | 53,732,139 |
| 11 | 0x48 | 53,726,204 | 53,729,171 | 53,732,138 |
| 79 | 0x08 | 53,726,431 | 53,729,399 | 53,732,366 |
| 79 | 0x48 | 53,726,469 | 53,729,437 | 53,732,404 |
| 87 | 0x08 | 53,726,001 | 53,728,968 | 53,731,935 |
| 87 | 0x48 | 53,726,000 | 53,728,967 | 53,731,934 |
| 131 | 0x08 | 53,726,069 | 53,729,036 | 53,732,003 |
| 131 | 0x48 | 53,726,068 | 53,729,035 | 53,732,002 |

## Verification

Every matrix run matched the preceding verified stop for its ADC phase and PF6 level, including CPU registers, SRAM, TWIE state, bus events, and instruction path. The independent reset run matched the earlier trace through byte 4 and the CPU, SRAM, and TWIE state after each of the 7 supplied bytes. Across the ten paths, the next byte request fell between 53,731,934 and 53,732,404 emulator clocks. [Reset and branch results](reset-runs.json)

After each of the three steps, all **569 Node regressions**, four Python comparison tests and the synthetic export test passed. All 11 historical trace comparisons and 16 original-file checks passed. The strict, erased and timed reset controls each ran twice per step, for **18 standard reset runs**. The separate direct-peripheral `LDS` probe still measured one emulator clock against two documented clocks. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

To replay this prefix, add `--synthetic-twie-eui-read ack,ack,ack,0xA5 --synthetic-twie-eui-next-bytes 0x5A,0xC3,0x3C,0x96,0x69,0x87` to the same RTC and startup input profile. [Runner input](../../scripts/twie-input.mjs)
