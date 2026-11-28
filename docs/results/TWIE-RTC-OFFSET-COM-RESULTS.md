# RTC offset, COM, and the repeated read address

BrewControl 1.1.27 attempts a second RTC read at 7-bit address `0x6F` after copying the MCP79412 identifier. With ACKs for the write address, offset, and read address, the next input is **the first byte of this new RTC read** at word PC `0x013312`. A NACK at any of the three phases leads through the firmware's error handler to **the next SPIC receive byte** at `0x00FD24`. [Previous address stop](TWIE-EUI-COMPLETION-RESULTS.md) · [Per-path clocks and reset hashes](reset-runs.json) · [Follow-up through the first three RTC data bytes](TWIE-RTC-READ-BYTES-1-3-RESULTS.md)

The runs retained calibration `0x5A/0x03`, PE2 high, the eight zero bytes of the opening RTC read, PA1 sample `0x000`, and the synthetic identifier `A5 5A C3 3C 96 69 87 78`. The 16 free paths cover ADC phase representatives 0, 11, 87, and 131, both earlier PF6 levels, and both PF7 levels. The reference path below uses phase 0 with PF6 and PF7 low. All PCs are flash word addresses. [Previous input coverage](TWIE-EUI-COMPLETION-RESULTS.md)

## Three verified steps

| Step | Coverage | Result |
| --- | --- | --- |
| Offset `0x00` at `0x0132FB` | Both data responses on all 16 free paths | An ACK leads to the repeated read address `0xDF` at `0x013312`. A NACK puts a STOP on the bus and reaches `COM R24` at `0x011C72`. |
| `COM R24` at `0x011C72` | 16 write-address NACKs and 16 offset NACKs | R24 changes from `0xA0` to `0x5F`, SREG from `0x82` to `0x81`. The error handler executes two more complements and then tries to read `SPIC.DATA`. All 16 offset-ACK paths still reach the repeated address. |
| Repeated read address `0xDF` at `0x013312` | Both address responses on all 16 free paths | With ACK the master requests data byte index 0. With NACK the model emits repeated START, address, and STOP, and the firmware reaches the SPIC input. |

The four PF6/PF7 combinations in ADC group 79 were replayed at each step. The ID read's STOP is still pending when the firmware attempts the RTC write address at `0x0132B2`. TWIE reports `TWI_TRANSFER_IN_PROGRESS` before querying `0x6F` on those paths. Including these controls, the three steps ran 36, 52, and 36 firmware cases, respectively.

## Reference path

| Firmware input or instruction | Next word PC | Instructions since reset | Emulator clocks |
| --- | --- | ---: | ---: |
| Offset ACK, repeated read address open | `0x013312` | 37,305,026 | 53,741,421 |
| Offset NACK, at entry to `COM R24` | `0x011C72` | 37,305,275 | 53,741,809 |
| Write-address NACK, after the error handler | `0x00FD24` | 37,303,398 | 53,738,987 |
| Offset NACK, after the error handler | `0x00FD24` | 37,305,452 | 53,742,074 |
| Read-address ACK, first new RTC byte open | `0x013312` | 37,305,026 | 53,741,421 |
| Read-address NACK, after the error handler | `0x00FD24` | 37,307,290 | 53,744,836 |

The CPU and diagnostic decoder now support `COM Rd` for all 32 registers. The operation takes one word and one AVRxm clock. It preserves I, T, and H, clears V, sets C, and derives S, N, and Z from the result. The tests cover all 65,536 combinations of input byte and initial SREG, every register encoding, and a fall-through outside flash. The firmware also executes `COM R24` at `0x011C79` and `COM R25` at `0x011C7A`. [COM tests](../../tests/com.test.mjs) · [Microchip instruction encoding](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-7066B778-FBFB-4B81-A2B1-5E04395FB24D.html) · [Microchip flags and timing](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-3EB1664B-AB2D-4589-9D5E-B2EA78A26EDE.html)

An ACK for `0xDF` changes the stop reason at `0x013312` from `TWI_UNKNOWN_ACK` to `TWI_UNKNOWN_DATA`. At offset `0x00`, the MCP79412 supplies `RTCSEC`, which holds BCD seconds and the oscillator start bit. The model validates the address response and the first returned byte before committing the repeated START. While byte zero is open, the PC, clock, SRAM, and committed wire events all match the address stop. On the three NACK paths, the reference cold runs reached SPIC frame **246,633** after transmitting `0x00`. Its MISO byte is unknown. [MCP79412 data sheet, register 5-1](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=17) · [TWIE master](../../src/peripherals/twie.mjs) · [SPIC controller](../../src/peripherals/spic.mjs)

## Replay and verification

On the existing identifier and GPIO profile, `--synthetic-twie-after-eui-rtc-address ack` accepts the new RTC write address. Add `--synthetic-twie-after-eui-rtc-offset ack` or `nack` to choose the offset response. After an offset ACK, `--synthetic-twie-after-eui-rtc-read-address ack` or `nack` selects the repeated read-address response. Each option applies only to its own transaction and requires the preceding wire history. [Input parser](../../scripts/twie-input.mjs) · [Offset tests](../../tests/twie-rtc-offset.test.mjs) · [Read-address tests](../../tests/twie-rtc-read-address.test.mjs)

Each step passed the complete Node suite (**575, 578, and 581 tests**, respectively), four Python comparison tests, the synthetic export test, 11 historical trace comparisons, and integrity checks on 16 original files. Strict, erased, and timed reset controls each ran twice after each step, totaling **18 standard reset runs**. Four further runs from the reset vector independently reproduced the three NACK paths and the read-address ACK path. The separate direct-peripheral `LDS` timing check still measures one emulator clock where two are documented. [Reset controls](README.md#reset-controls) · [Timing check](../../verification/cpu/lds-mmio-timing.mjs)
