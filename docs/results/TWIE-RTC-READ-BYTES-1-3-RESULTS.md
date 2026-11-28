# First three data bytes of the second RTC read

After reading the MCP79412 identifier at `0x57`, BrewControl 1.1.27 reads three bytes from the RTC at `0x6F` and asks for **byte four** at word PC `0x01334D`. The request is for offset `0x03` (`RTCWKDAY`). The phase-0 reference path with earlier PF6 and PF7 both low stopped after **53,752,883 emulator clocks** and **37,312,663 instructions**. [Prior read-address stop](TWIE-RTC-OFFSET-COM-RESULTS.md) · [MCP79412 register map](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=19)

| Input register | Word PC at input | Earlier synthetic RTC bytes | SRAM destination | Clock at next request, reference path | Next byte |
| --- | --- | --- | --- | ---: | --- |
| `RTCSEC` (`0x00`) | `0x013312` | — | `0x41D6` | 53,746,949 | `RTCMIN` |
| `RTCMIN` (`0x01`) | `0x01334D` | `0x85` | `0x41D7` | 53,749,916 | `RTCHOUR` |
| `RTCHOUR` (`0x02`) | `0x01334D` | `0x85` `0x34` | `0x41D8` | 53,752,883 | `RTCWKDAY` |

Each row covers 256 raw values (`0x00` through `0xFF`) on 16 paths, for **4,096 byte/path combinations per step and 12,288 total**. The 16 paths combine ADC phase representatives 0, 11, 87, and 131 with both earlier PF6 levels and both PF7 levels. Later steps use the fixed prefix shown in the table. The sweep includes raw bit patterns outside the documented clock encodings. The three reference bytes `85 34 12` are synthetic. [MCP79412 seconds, minutes, and hours registers](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=17)

The runs use calibration `0x5A/0x03`, PE2 high, PA1 sample `0x000`, the eight zero bytes from the opening RTC read, and synthetic identifier `A5 5A C3 3C 96 69 87 78`. The RTC acknowledged its second write address `0xDE`, offset `0x00`, and repeated read address `0xDF`. [Profile and ACK/NACK branches](TWIE-RTC-OFFSET-COM-RESULTS.md)

## Receive loop and timing

The first byte belongs to the repeated address write at `0x013312`. The next bytes use `TWIE.MASTER.CTRLC = 0x02` at `0x01334D`. The firmware reads each received byte at `0x013324`, writes it to the receive buffer at `0x01332A`, and increments the counter in `0x4219` at `0x01332C`. The requested length in `0x4217` is eight. With three bytes stored, the model stops before committing the master ACK that starts the fourth byte. The copied identifier at `0x4754`–`0x475B` matched across all cases. [TWIE master](../../src/peripherals/twie.mjs) · [MCP79412 sequential reads, section 6.1.5](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=37)

On each of the 16 paths, changing the current byte left the instruction sequence and the clock at the next request identical across all 256 values. Only the newly written receive-buffer cell differed between the complete 16 KiB SRAM images at each stop. The following ranges include all four ADC phases and both GPIO levels for each pin. [Per-path clocks and evidence hashes](reset-runs.json)

| Byte | Arrival on wire, reference | DATA read, reference | SRAM write, reference | Next request, all 16 paths |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 53,746,863 | 53,746,934 | 53,746,941 | 53,746,813–53,747,093 |
| 2 | 53,749,830 | 53,749,901 | 53,749,908 | 53,749,780–53,750,060 |
| 3 | 53,752,797 | 53,752,868 | 53,752,875 | 53,752,747–53,753,027 |

The four ADC phase-79 paths were replayed at each step. The pending STOP from the identifier read still holds the bus when the CPU attempts the RTC write address at `0x0132B2`. These twelve control cases reached the same CPU, SRAM, and bus states as before.

## Replay and regression checks

On the existing post-identifier RTC profile with all three ACKs selected, add `--synthetic-twie-after-eui-rtc-read-bytes 0x85,0x34,0x12` to reproduce the reference bytes. Shortening the list leaves the following RTC byte open. The responder checks both completed earlier transactions and the data and master ACKs already on the wire for this read. [Replay input](../../scripts/twie-input.mjs) · [Regression tests](../../tests/twie-rtc-read-bytes.test.mjs)

After each of the three steps, all **584 Node tests**, four Python comparison tests, and the synthetic export test passed. Eleven historical traces matched and 16 original input files passed their integrity checks. Strict, erased, and timed resets each ran twice per step (**18 standard reset runs**) and reproduced clocks 61,988, 4,705,639, and 4,706,500. Three additional runs from the reset vector reproduced the reference stops after one, two, and three RTC data bytes. The separate direct-peripheral `LDS` timing probe still measures one emulator clock against two documented. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)
