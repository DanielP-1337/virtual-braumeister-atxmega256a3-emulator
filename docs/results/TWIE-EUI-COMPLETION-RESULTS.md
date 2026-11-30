# MCP79412 identifier completion and return to the RTC

BrewControl 1.1.27 reads the eighth identifier byte from `0x57`, copies the full eight bytes into SRAM `0x4754`–`0x475B`, and attempts a new write to the RTC at `0x6F`. The next stop depends on whether the preceding STOP has finished and how the RTC responds to its address. All PCs below are flash word addresses and all clocks are emulator clocks. [Previous stop at byte eight](TWIE-EUI-BYTES-5-7-RESULTS.md) · [Timing and reset results](reset-runs.json)

| Step | Firmware operation | Coverage | Result |
| --- | --- | --- | --- |
| 1 | Request byte 8 at `0x01334D`, offset `0xF7` | All 256 values × 2 earlier PF6 levels × 5 ADC groups = 2,560 runs | Timer handler requests a fresh `PORTF.IN` sample at `0x0079C5` |
| 2 | Test PF7 from that sample | All 64 legal samples per earlier path with byte 8 set to `0x78`, plus both PF7 levels for every eighth-byte value. The 5,740 runs count shared cases once. | All eight bytes reach their destination. Firmware attempts `TWIE.MASTER.ADDR = 0xDE` at `0x0132B2` |
| 3 | Issue the RTC write address at `0x0132B2` | ACK and NACK on 16 idle paths, plus one replay on each of 4 paths with STOP pending = 36 runs | ACK reaches the offset write, NACK reaches `COM R24`, and the pending-STOP paths remain at the address instruction |

These runs used the existing calibration bytes `0x5A/0x03`, PE2 high, eight zero bytes in the opening RTC read, and PA1 sample `0x000`. The first seven identifier bytes were the synthetic prefix `A5 5A C3 3C 96 69 87`. Byte `0x78` completed the example identifier used to trace both address responses. A later power-on capture confirmed that the controller ended the eight-byte read with a NACK and a STOP before addressing the RTC. [Measured power-on read](../hardware/README.md#measured-power-on-read)

## Eighth byte and PF7

With ADC phase 0 and earlier PF6 low, the master receives byte eight at clock 53,734,952. The firmware reads `TWIE.MASTER.DATA` at `0x013324` at clock 53,735,023, stores it at `0x41DD` at clock 53,735,030, and sets the receive count at `0x4219` to 8. The command `TWIE.MASTER.CTRLC = 0x07` at `0x013331` schedules the final master NACK and STOP. The model emits them at clock 53,735,358.

The timer handler samples `PORTF.IN` at clock **53,735,261**, or **53,735,262** for ADC phase 11 with earlier PF6 high. At `0x0079C7` it reads mask `0x80` from SRAM `0x475C`, then ANDs the sample at `0x0079C9`. PF0 is driven low and PF3 high. The other six pin levels give 64 legal samples, split equally by PF7. Within each ADC group and earlier PF6 branch all samples with the same PF7 gave the same instruction path to the following address write.

| ADC phase representative | Byte 8 when the handler samples PF7 (earlier PF6 low / high) | Bytes already copied (low / high) |
| ---: | --- | ---: |
| 0 | Stored / stored | 0 / 0 |
| 11 | Stored / stored | 0 / 0 |
| 79 | Received, awaiting SRAM write / receive still pending | 0 / 0 |
| 87 | Stored / stored | 8 / 8 |
| 131 | Stored / stored | 8 / 2 |

By the next RTC address write, all 5,740 runs had completed the copy from `0x41D6`–`0x41DD` to `0x4754`–`0x475B`. The loads and stores execute at `0x0102D5` and `0x0102D6`. The raw samples `0x08` and `0x88` cover both PF7 outcomes for every possible last byte. In ADC group 87, comparing `0x00` with `0xFF` also showed one differing SRAM cell below the current stack pointer (`0x5FF2`), at `0x5FEE` with earlier PF6 low or `0x5FF0` with PF6 high. In the other four groups, masking the two buffer cells made the full SRAM images identical across all 256 values for each tested PF6/PF7 pair.

## Next RTC transaction

| Reference path (ADC phase 0, PF6 low, PF7 low) | Next word PC | Instructions since reset | Emulator clocks |
| --- | --- | ---: | ---: |
| RTC address response still open | `0x0132B2` | 37,301,070 | 53,735,487 |
| RTC ACKs address `0xDE`. Firmware attempts to write offset `0x00` and needs a data response. | `0x0132FB` | 37,303,048 | 53,738,450 |
| RTC NACKs address `0xDE`. Firmware issues STOP and reaches opcode `0x9580` (`COM R24`), which was unsupported in this run. | `0x011C72` | 37,303,221 | 53,738,722 |

The next run follows both offset responses and executes `COM R24` on the error paths. [RTC offset, COM, and repeated read address](TWIE-RTC-OFFSET-COM-RESULTS.md)

In ADC group 79, all four PF6/PF7 combinations reach the address write while TWIE still owns the bus and the final master NACK and STOP for the identifier are pending. The address register write precedes the scheduled STOP by 113 clocks with earlier PF6 low and 76 clocks with earlier PF6 high. The model reports `TWI_TRANSFER_IN_PROGRESS` before it asks for a response from `0x6F`. The timing of the CPU’s address-register write on the physical controller is still unknown. The other 16 combinations reach an idle bus. [TWIE model](../../src/peripherals/twie.mjs) · [XMEGA A manual, sections 19.5 and 19.9](https://ww1.microchip.com/downloads/en/DeviceDoc/doc8077.pdf#page=218) · [Microchip AVR instruction set, COM](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-7066B778-FBFB-4B81-A2B1-5E04395FB24D.html)

To replay an address outcome, use the existing eight-byte opening RTC input and the full identifier input `--synthetic-twie-eui-read ack,ack,ack,0xA5 --synthetic-twie-eui-next-bytes 0x5A,0xC3,0x3C,0x96,0x69,0x87,0x78`. For the reference path, append `53735261:0x08` to the profile's `--synthetic-portf-in` list. Add `--synthetic-twie-after-eui-rtc-address ack` or `nack` for the first RTC write after the completed identifier read. Omitting that option leaves the address response open. [Input parser](../../scripts/twie-input.mjs) · [RTC address regression tests](../../tests/twie-after-eui-rtc.test.mjs)

## Verification

Each matrix matched the previous verified boundary for CPU registers, SRAM, TWIE state, instruction path, and bus events. Four additional runs from the reset vector reproduced the PF7 input stop, the pending STOP in ADC group 79, and the two RTC address outcomes. [Per-path clocks and cold-reset hashes](reset-runs.json)

After the three steps, **569, 569, and 572 Node tests** passed, respectively. Each step also passed four Python comparison tests, the synthetic export test, 11 historical trace comparisons, and integrity checks on 16 original files. The strict, erased, and timed controls each ran twice per step, for 18 standard reset runs. They reproduced their original stops at clocks 61,988, 4,705,639, and 4,706,500. The separate direct-peripheral `LDS` probe continues to measure one emulator clock against two documented clocks. [Reset controls](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)
