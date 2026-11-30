# First byte of the MCP79412 identifier

BrewControl 1.1.27 reads one byte from the MCP79412 protected EEPROM at offset `0xF0`, stores it at SRAM `0x41D6`, and requests the next byte at word PC `0x01334D`. With ADC phase 0 and the low GPIO profile, that request occurs after **37,286,946 instructions and 53,714,268 emulator clocks**. A later hardware capture confirmed that the read starts at `0xF0`. [Measured power-on read](../hardware/README.md#measured-power-on-read)

## Three bus inputs

The table follows the previously tested ACK for the write address `0xAE` (7-bit address `0x57`). The example uses calibration bytes `0x5A/0x03`, PE2 high, the eight zero bytes from the earlier RTC read at `0x6F`, PA1 code `0x000`, and `0x08` at the next PORTF sample. PCs are flash word addresses. [Preceding reset and ADC profile](ADCA-TWIE-STARTUP-RESULTS.md)

| Firmware input | Synthetic response | Next firmware request | Next word PC | Emulator clocks |
| --- | --- | --- | --- | ---: |
| Offset `0xF0` at `0x0132FB` | ACK | Repeated read address `0xAF` | `0x013312` | 53,708,739 |
| Same offset | NACK | New write address `0xDE` for the RTC at `0x6F` | `0x0132B2` | 53,708,952 |
| Read address `0xAF` at `0x013312` | ACK, first byte open | First byte from `0x57`, index 0 | `0x013312` | 53,708,739 |
| Same read address | NACK | New write address `0xDE` for the RTC | `0x0132B2` | 53,712,042 |
| First identifier byte at `0x013312` | Each value `0x00`–`0xFF` | Second byte from `0x57`, index 1 | `0x01334D` | 53,714,268 |

The TWIE model checks both the read-address response and its first data byte before committing the repeated START. This places two distinct input stops at the same instruction. Once the first byte is available, the firmware reads `TWIE.MASTER.DATA` at `0x013324`, writes the value to `0x41D6` at `0x01332A`, and sets the receive counter at `0x4219` to 1. Writing `0x02` to `TWIE.MASTER.CTRLC` then requests byte two. [TWIE model](../../src/peripherals/twie.mjs) · [Input and retry tests](../../tests/twie-eui-read.test.mjs)

In the phase-0 low GPIO example the first data byte arrives on the emulated bus at clock 53,714,181. The CPU completes its data-register read at 53,714,253 and the receive-buffer store at 53,714,260. The second byte is still open eight clocks later.

## Coverage and replay

The offset and read-address steps each ran 640 firmware paths. Each of the five ADC polling groups used all 64 PORTF values consistent with PF0 driven low and PF3 driven high, and both ACK outcomes. At the stop for the first byte, all port values within a polling group and a given PF6 level agreed on the CPU state, SRAM, TWIE state, committed bus events and instruction path.

The byte sweep ran all 256 values on both PF6 branches (`PORTF = 0x08` and `0x48`) for each of the five polling groups, totaling **2,560 firmware executions**. Within each phase and port branch all values took the same instruction path to the second-byte request. Across the 16 KiB SRAM image, only the first byte in the receive buffer varied. The sweep uses PA1 code zero throughout. [Per-step coverage and trace hashes](reset-runs.json)

A separate run from the reset vector supplied `0xA5` as the first identifier byte. It reproduced the archived CPU, SRAM, TWIE state and trace at the offset write, then reached the same second-byte request as the checkpoint run. At that stop the instruction count, clock, CPU registers, SRAM hash, TWIE state and request sequence matched. [Extended reset result](reset-runs.json)

After each of the three inputs, all **566 Node tests** and four Python comparison tests passed, along with the synthetic export test, 11 historical trace comparisons and 16 original-file checks. The strict, erased and timed reset controls ran twice per step for **18 standard reset runs**. Their stop clocks were 61,988, 4,705,639 and 4,706,500 respectively. The separate direct-peripheral `LDS` timing probe still measured one emulator clock against two documented clocks. [Reset control definitions](README.md#reset-controls) · [LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

The firmware runner accepts `--synthetic-twie-eui-read` alongside the opening eight-byte RTC profile. For example, `ack,nack` declines the offset, `ack,ack,nack` declines the read address, and `ack,ack,ack,0xA5` supplies one test byte. Ending the input at any earlier phase leaves the next reply open. [Runner input](../../scripts/twie-input.mjs)
