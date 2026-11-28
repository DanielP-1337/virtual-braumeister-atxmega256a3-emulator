# Weekday, date, and month of the second RTC read

BrewControl 1.1.27 has received six of the eight requested bytes from the MCP79412 at `0x6F`. All 16 free paths stop at word PC `0x01334D` as the firmware requests byte seven, the year register `RTCYEAR` at offset `0x06`. The phase-0 reference with both earlier PF6 and PF7 low reaches this stop after **53,761,785 emulator clocks** and **37,318,591 instructions**. [First three RTC bytes](TWIE-RTC-READ-BYTES-1-3-RESULTS.md) · [MCP79412 month and year registers](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=20)

| Byte and register | Offset | Earlier RTC bytes held fixed | SRAM destination | Reference clock at next request | Next input |
| --- | --- | --- | --- | ---: | --- |
| 4 · `RTCWKDAY` | `0x03` | `85 34 12` | `0x41D9` | 53,755,850 | `RTCDATE` |
| 5 · `RTCDATE` | `0x04` | `85 34 12 2B` | `0x41DA` | 53,758,817 | `RTCMTH` |
| 6 · `RTCMTH` | `0x05` | `85 34 12 2B 17` | `0x41DB` | 53,761,785 | `RTCYEAR` |

Each row covers every raw reply from `0x00` through `0xFF` at the listed offset on all 16 paths. The paths combine ADC phases 0, 11, 87, and 131 with both earlier PF6 levels and both PF7 levels. This gives **4,096 firmware cases per row and 12,288 across the three rows**. The sweep includes reserved bit patterns and invalid calendar encodings. For the reference replay, `0x2B` sets the weekday field to 3 and the OSCRUN and VBATEN bits. The date and month bytes `0x17` and `0x09` encode day 17 and September. These are synthetic values. [MCP79412 weekday and date registers](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=19) · [Month register](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=20)

The three sweeps continue the same paired-calibration (`0x5A/0x03`) run with PE2 high, PA1 at `0x000`, eight zero bytes on the opening RTC read, and the identifier `A5 5A C3 3C 96 69 87 78`. The RTC acknowledged the write address `0xDE`, the offset byte `0x00`, and the repeated read address `0xDF`. [RTC setup and other bus responses](TWIE-RTC-OFFSET-COM-RESULTS.md)

## Receive loop and timing

The reference path enters the weekday request at clock 53,752,883. At each of the three inputs, the firmware writes `0x02` to `TWIE.MASTER.CTRLC`. The master acknowledges the preceding byte and the peripheral receives the new byte. The firmware reads `TWIE.MASTER.DATA` at word PC `0x013324`. The instruction at `0x01332A` writes the byte to the receive buffer. The instruction at `0x01332C` updates the count in SRAM `0x4219`. After byte six, the count is 6 and the requested length in `0x4217` is 8. The next `TWIE.MASTER.CTRLC` write stops with `TWI_UNKNOWN_DATA` before the ACK for byte six is committed. [TWIE master](../../src/peripherals/twie.mjs) · [MCP79412 sequential reads](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=37)

| Byte | On the wire, reference | DATA read, reference | SRAM write, reference | Next request, all 16 paths |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 53,755,764 | 53,755,835 | 53,755,842 | 53,755,714–53,755,994 |
| 5 | 53,758,731 | 53,758,802 | 53,758,809 | 53,758,681–53,758,961 |
| 6 | 53,761,698 | 53,761,770 | 53,761,777 | 53,761,649–53,761,929 |

For each path, all 256 values of the current byte produced the same instruction sequence and stopped on the same clock. Comparing all 16 KiB of SRAM at that boundary showed one varying byte per sweep, at the receive-buffer address listed above. The copied identifier at `0x4754`–`0x475B` matched in every case. The four phase-79 paths reached the same earlier stop at `0x0132B2` on every sweep. On those paths the identifier STOP is still pending when the firmware attempts the next RTC address write. [Per-path clocks, reset trace hashes, and firmware evidence](reset-runs.json)

## Regression tests and replay

After each sweep, all 584 Node regression tests, four Python firmware comparison tests, and the synthetic export test passed. Eleven historical traces matched and the integrity check passed for all 16 original input files. The strict, erased, and timed reset profiles each ran twice per step, for 18 standard reset runs. They reproduced clocks 61,988, 4,705,639, and 4,706,500 respectively. Three additional runs from the reset vector reproduced the reference CPU, SRAM, and bus states after bytes four, five, and six. The separate direct-peripheral `LDS` probe still measures one emulator clock against two documented. [Standard reset profiles](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

On the post-identifier RTC profile with all three ACKs selected, use `--synthetic-twie-after-eui-rtc-read-bytes 0x85,0x34,0x12,0x2B,0x17,0x09` to supply the six reference bytes. The next request at index 6 remains open. [Replay input](../../scripts/twie-input.mjs) · [RTC input tests](../../tests/twie-rtc-read-bytes.test.mjs)
