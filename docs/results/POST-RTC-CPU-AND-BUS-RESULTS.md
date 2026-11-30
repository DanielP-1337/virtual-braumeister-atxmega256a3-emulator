# CPU and RTC results beyond the post-RTC SPI loop

BrewControl 1.1.27 executed `LSR R8` at word PC `0x00867B` and opened another RTC transaction at seven-bit address `0x6F`. The furthest verified pair of synthetic reset runs reached `0x0079C5` (`GPIO_UNRESOLVED_INPUT`) at 87,410,524 clocks on the low schedule and 87,475,036 on the high schedule. [Per-stage evidence and reset hashes](reset-runs.json)

## CPU instruction

The previous interpreter stopped before executing word `0x9486`. The corrected interpreter shifted `R8` from `0x10` to `0x08` in one clock, preserved SREG `0xA0`, and continued at `0x00867C`. The low and high schedules reached the instruction at 54,139,878 and 54,140,384 clocks. Tests cover all 32 register encodings and all 65,536 combinations of an input byte and incoming SREG. [Emulator tests](../../tests/lsr.test.mjs) · [Microchip instruction description](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-E1C43E94-D221-47D5-BD32-EE17697A5CAE.html) · [Microchip status flags and timing](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-B5C9FF3A-8125-4F04-9AB5-D7B47B609459.html)

## Reference inputs

Both runs start at the reset vector using the documented calibration pair, PE2 high, ADC phase zero, and the earlier PF6/PF7-low inputs. The first uses the fresh PF4-low path and the lowest admissible raw PORTF value at each later scan. The second uses PF4 high and the highest admissible value. From frame 246,681 to the new RTC transaction each path consumed 5,536 SPIC replies and made 21 further PORTF samples. Register and SRAM dataflow followed each independent MISO byte up to the RTC address. A reproducible varying byte sequence supplies the concrete cold runs. These are synthetic inputs.

## Bus responses

| RTC request or intervening PORTF sample | Word PC | Tested schedules | Native cases | Fresh comparisons | Next stop on the first tested schedule |
| --- | --- | ---: | ---: | ---: | --- |
| Write address (ACK/NACK) | `0x0132B2` | 2 | 4 | 4 | `0x0132FB` `TWI_UNKNOWN_ACK` on `ACK` |
| Write `0x00` (ACK/NACK) | `0x0132FB` | 2 | 4 | 4 | `0x013312` `TWI_UNKNOWN_ACK` on `ACK` |
| Read address (ACK/NACK) | `0x013312` | 2 | 4 | 4 | `0x013312` `TWI_UNKNOWN_DATA` on `ACK` |

Each stage supplied one input per case. ACK and NACK were executed separately. For data requests the native controller tried all 256 byte values on every incoming reference path. PORTF stages test all electrically admissible raw values and retain one continuation per distinct masked value. Each later sweep uses the stated earlier reference responses. The evidence snapshot includes clocks and terminal classifications for the alternative outcomes.

The discovery runner accepts `--synthetic-twie-next-rtc` after the complete opening RTC, identifier, and following RTC reads. Supply the write-address response, offset response, repeated read-address response, and up to eight hex bytes in wire order. For example, `ack,ack,ack,0x80` supplies the first data byte and leaves the second open. A NACK ends the input at that phase. The option applies once. Both cold starts per RTC stage used this public input. [RTC input tests](../../tests/twie-next-rtc.test.mjs)

## Additional verified firmware boundaries

### LD R18,Y+ at word PC 0x00FFB9

The two reference PORTF schedules with the third RTC transaction acknowledged and the eight synthetic bytes 80 12 08 09 13 04 24 00.

On both schedules `LD R18,Y+` read `0x20` from SRAM `0x5FE6`, advanced Y to `0x5FE7` and preserved SREG. The instruction took two clocks. Each path stopped at the next open SPIC reply. [Microchip instruction timing](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-0D10E37D-631F-4DFA-9EA7-4B18059440AC.html)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| low | 54,497,507 | `0x00FD24` | 54,498,107 | `SPI_UNKNOWN_RX` |
| high | 54,498,446 | `0x00FD24` | 54,499,046 | `SPI_UNKNOWN_RX` |

### USARTF0 data-register-empty interrupt at word vector 0x00F0

The RTC-acknowledged calendar and initial-address-NACK branches each ran with both reference PORTF schedules. The firmware enabled the low-level USARTF0 data-register-empty interrupt on all four paths.

Writing `0x21` to USARTF0.CTRLA enabled the low-level DRE interrupt while the transmit data register was empty. The PMIC stacked the three-byte return address `0x0133BD` and entered word vector `0x00F0` in two clocks. All four native paths reached the ISR write to `0x0BA0`. [USART interrupt tests](../../tests/usart-dre.test.mjs) · [Microchip USART interrupt flags](https://ww1.microchip.com/downloads/en/DeviceDoc/doc8077.pdf#page=246)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low | 55,213,518 | `0x01343B` | 55,213,588 | `UNHANDLED_MMIO` |
| calendar-high | 55,215,410 | `0x01343B` | 55,215,480 | `UNHANDLED_MMIO` |
| nack-low | 54,840,169 | `0x01343B` | 54,840,239 | `UNHANDLED_MMIO` |
| nack-high | 54,841,581 | `0x01343B` | 54,841,651 | `UNHANDLED_MMIO` |

### First enabled USARTF0 transmission at word PC 0x01343B

Two reset-vector USART register histories locate the earlier TXEN write at word PC 0x007E0B. With the transmitter enabled and idle, the ISR hands 0x0A to the asynchronous shift register.

At word PC `0x007E0B` the CPU wrote `0x18` to USARTF0.CTRLB at bus clock 53,699,657. Both cold starts observed the earlier transition from RX-only to RX and TX enabled. At `0x01343B` the first write of `0x0A` retired in one clock. Its data register was ready to accept another byte. The next store was attempted 396 clocks after the first on both schedules. [USART idle-transmit tests](../../tests/usart-idle-transmit.test.mjs) · [Microchip USART transmission](https://ww1.microchip.com/downloads/en/DeviceDoc/doc8077.pdf#page=236)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low | 55,213,588 | `0x01343B` | 55,213,984 | `USART_TX_SHIFT_TIMING` |
| calendar-high | 55,215,480 | `0x01343B` | 55,215,876 | `USART_TX_SHIFT_TIMING` |

### Second USARTF0 character at word PC 0x01343B

The second ISR store wrote 0x68 to an empty DATA register 396 clocks after the first character. The register accepted the byte for either state of the output shifter.

The second ISR store to `0x0BA0` retired with value `0x68`. The holding buffer could accept this character whether the first frame had finished shifting or was still on the line. The model retained that distinction until the DRE request first became eligible to win interrupt arbitration. [USART queue tests](../../tests/usart-queued-transmit.test.mjs)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low | 55,213,984 | `0x0133BE` | 55,214,046 | `USART_DRE_SHIFT_TIMING` |
| calendar-high | 55,215,876 | `0x0133BE` | 55,215,938 | `USART_DRE_SHIFT_TIMING` |

### Both USARTF0 holding-register states at word PC 0x0133BE

The firmware reached a DRE interrupt arbitration point on two PORTF schedules. Each schedule ran with the holding register still busy and with it already empty at that observation.

With the holding register busy, the CPU retired POP at `0x0133BE` and needed the next DRE observation two clocks later. With the register already empty, the CPU entered the DRE vector and the ISR queued `0x67`. Four cold starts covered both register states on both PORTF histories. The physical shift edge remains open. The optional `--synthetic-usartf0-dre` input takes the queued bus clock, observation clock, and busy or empty, separated by colons. [Observation bounds and write acceptance](../../tests/usart-dre-observation.test.mjs)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-busy | 55,214,046 | `0x0133BF` | 55,214,048 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-empty | 55,214,046 | `0x0133BE` | 55,214,367 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy | 55,215,938 | `0x0133BF` | 55,215,940 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-empty | 55,215,938 | `0x0133BE` | 55,216,259 | `USART_DRE_SHIFT_TIMING` |

### USARTF0 holding-register transitions through the next transmitter control read

After the initial busy observation, both reference schedules exercised every interval between CPU instruction boundaries through the next USARTF0.CTRLA read. Each also tested a holding register still busy at that read.

The CPU executed `RET` at `0x0133BF` when no interrupt preempted it. Both schedules reached the next USARTF0.CTRLA read at `0x0133B6` after 67 clocks on the busy path. Within each schedule the verifier ran 46 possible observation cases. The public input accepts `queued:busyThrough:busy:emptyFrom:empty` for the bounds of one handoff. [USART observation tests](../../tests/usart-dre-window.test.mjs)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-busy-edge-1 | 55,214,048 | `0x0133BE` | 55,214,367 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-busy-edge-2 | 55,214,053 | `0x0133BE` | 55,214,367 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-busy-through-control | 55,214,113 | `0x0133B7` | 55,214,114 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy-edge-1 | 55,215,940 | `0x0133BE` | 55,216,259 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy-edge-2 | 55,215,945 | `0x0133BE` | 55,216,259 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy-through-control | 55,216,005 | `0x0133B7` | 55,216,006 | `USART_DRE_SHIFT_TIMING` |

### USARTF0 arbitration across four writes to the interrupt level register

After the first USARTF0.CTRLA read, both pin schedules tested every instruction-boundary interval for the queued 0x68 through the fourth control write, plus a register still busy at that write. Each interval is a synthetic observation.

The CPU wrote `0x21` to `USARTF0.CTRLA` four times at `0x0133BC`. Each of the two pin schedules exercised 166 possible DRE observations. In the transition cases the ISR queued `0x67`. In the still-busy case, the firmware retired the fourth control write and next requested the holding-register state at `0x0133BD`. [Bounds on synthetic observations](../../tests/usart-dre-window.test.mjs)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-busy-through-control-fourth-write-edge-0 | 55,214,114 | `0x0133B8` | 55,214,246 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-busy-through-control-fourth-write-edge-164 | 55,214,363 | `0x0133BD` | 55,214,494 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-busy-through-control-fourth-write-busy | 55,214,363 | `0x0133BD` | 55,214,364 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy-through-control-fourth-write-edge-0 | 55,216,006 | `0x0133B8` | 55,216,138 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy-through-control-fourth-write-edge-164 | 55,216,255 | `0x0133BD` | 55,216,386 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy-through-control-fourth-write-busy | 55,216,255 | `0x0133BD` | 55,216,256 | `USART_DRE_SHIFT_TIMING` |

### USARTF0 arbitration for the queued character 0x67

The firmware queued 0x67 after an early or late handoff on each of the two PORTF schedules. Both holding-register states were executed for this new character at its next interrupt arbitration.

The four histories covered both states of the queued `0x67`. When it left the holding register, the ISR wrote `0x3F` to DATA. A comma-separated `--synthetic-usartf0-dre` sequence ties each observation to its own accepted write. [Register and sequence tests](../../tests/usart-dre-series.test.mjs)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-empty-next-busy | 55,214,367 | `0x0133BF` | 55,214,369 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-empty-next-empty | 55,214,367 | `0x0133BE` | 55,214,688 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-empty-next-busy | 55,216,259 | `0x0133BF` | 55,216,261 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-empty-next-empty | 55,216,259 | `0x0133BE` | 55,216,580 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-busy-through-control-fourth-write-edge-164-next-busy | 55,214,494 | `0x0133BE` | 55,214,496 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-busy-through-control-fourth-write-edge-164-next-empty | 55,214,494 | `0x0133BE` | 55,214,626 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy-through-control-fourth-write-edge-164-next-busy | 55,216,386 | `0x0133BE` | 55,216,388 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy-through-control-fourth-write-edge-164-next-empty | 55,216,386 | `0x0133BE` | 55,216,518 | `USART_DRE_SHIFT_TIMING` |

### Startup serial message from the USARTF0 transmit buffer

Separate synthetic observations emptied each successive holding register at its first eligible arbitration on four incoming histories. Each history continued until the next independent boundary.

The observed USARTF0.DATA writes were `0A 68 67 3F 0D 0A`. The printable text is `hg?`. After the final DRE interrupt, all four histories reached a PF5 sample at bus clock 55,219,038. The profile traces the bytes queued by firmware. Physical transmission times and the external reply remain open.

The baud-rate check below found that two of these injected DRE schedules exceed the maximum normal-speed rate. All four exceed the rate encoded in the final baud registers.

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-empty-next-empty-drain | 55,215,330 | `0x0079C5` | 55,219,037 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-empty-next-empty-drain | 55,217,222 | `0x0079C5` | 55,219,037 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy-through-control-fourth-write-edge-164-next-empty-drain | 55,214,893 | `0x0079C5` | 55,219,037 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy-through-control-fourth-write-edge-164-next-empty-drain | 55,216,785 | `0x0079C5` | 55,219,037 | `GPIO_UNRESOLVED_INPUT` |

### PORTF sample 1 following the startup serial message

After the firmware queued its six-byte serial message, each eligible pin history exercised all 64 admissible PORTF inputs at word PC 0x0079C5.

The CPU sampled PORTF at `0x0079C5` and applied the SRAM mask from `0x475C`. On 4 incoming histories, 256 legal inputs produced two masked states per history. 8 representative executions reached the next peripheral boundary.

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-empty-next-empty-drain/PF5=0 | 55,219,037 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-empty-next-empty-drain/PF5=1 | 55,219,037 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-empty-next-empty-drain/PF5=0 | 55,219,037 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-empty-next-empty-drain/PF5=1 | 55,219,037 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy-through-control-fourth-write-edge-164-next-empty-drain/PF5=0 | 55,219,037 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy-through-control-fourth-write-edge-164-next-empty-drain/PF5=1 | 55,219,037 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy-through-control-fourth-write-edge-164-next-empty-drain/PF5=0 | 55,219,037 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy-through-control-fourth-write-edge-164-next-empty-drain/PF5=1 | 55,219,037 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |

### Baud-rate bounds for the first USARTF0 holding-register handoff

Two divider conditions constrain the first holding-register handoff on the low and high PORTF histories. A separate normal-speed limit tests all four synthetic serial-message histories independently of the active divider.

The reset traces recorded normal-speed 8N2. The firmware wrote `0x19` to BAUDCTRLA and then `0xA4` to BAUDCTRLB. With the final pair active, eight data bits and two stop bits require at least 2,720 peripheral clocks. With the pair present at the low-register write, the same bound is 4,160 clocks. These bounds omit the start bit and round each fractional sample interval down. [XMEGA A baud equations](https://ww1.microchip.com/downloads/en/DeviceDoc/doc8077.pdf#page=233)

Both final-pair reference paths reached word PC `0x013499` with the next shift edge open. At the fastest possible normal-speed divider, the bound still requires 160 clocks. The late injected schedules require `0x67` to leave the holding register 28 clocks too early on each PORTF path. [XMEGA A transmitter operation](https://ww1.microchip.com/downloads/en/DeviceDoc/doc8077.pdf#page=237)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-busy/register-pair | 55,214,046 | `0x013499` | 55,216,310 | `USART_DRE_SHIFT_TIMING` |
| calendar-low-DRE-busy/low-write-pair | 55,214,046 | `0x013499` | 55,217,750 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy/register-pair | 55,215,938 | `0x013499` | 55,218,202 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy/low-write-pair | 55,215,938 | `0x0079C5` | 55,219,036 | `GPIO_UNRESOLVED_INPUT` |

### Startup serial message under baud-paced handoff schedules

Each of 20 explicit 8N2 timing schedules transfers a queued character only after the preceding frame period. The two sampled first-edge offsets and tested fractional phases are conditional timing inputs.

All 20 baud-paced profiles queued `0A 68 67 3F 0D 0A`. They included 100 handoffs across two GPIO histories. The final register pair gives a nominal 3,060.75 peripheral clocks per 8N2 frame. The pair present at the low-register write gives 4,576. The fractional schedules used four accumulator phases. Both divider conditions used two example first-edge offsets. The next open PORTF sample occurred at 55,251,293 clocks. [XMEGA A baud equations](https://ww1.microchip.com/downloads/en/DeviceDoc/doc8077.pdf#page=233)

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-busy/register-pair/phase-0/offset-0 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/register-pair/phase-0/offset-278 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/register-pair/phase-1/offset-0 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/register-pair/phase-1/offset-278 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/register-pair/phase-2/offset-0 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/register-pair/phase-2/offset-278 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/register-pair/phase-3/offset-0 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/register-pair/phase-3/offset-278 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/low-write-pair/phase-0/offset-0 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-low-DRE-busy/low-write-pair/phase-0/offset-415 | 55,214,046 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-0/offset-0 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-0/offset-278 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-1/offset-0 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-1/offset-278 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-2/offset-0 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-2/offset-278 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-3/offset-0 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-3/offset-278 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/low-write-pair/phase-0/offset-0 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/low-write-pair/phase-0/offset-415 | 55,215,938 | `0x0079C5` | 55,251,293 | `GPIO_UNRESOLVED_INPUT` |

### Serial receive timeout after the baud-paced startup message

The two programmed-divider reference paths completed their six-byte startup messages with full 8N2 frame intervals. The low and high input schedules then continued through the receive loop with no incoming USART frame.

On both PORTF schedules the receive routine returned `0xFF` after 100 polls with no incoming UART frame supplied. The caller incremented its retry count to one and queued a second `0x68`. A further observation of the transmit holding register was needed at `0x0133BE`.

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-busy/register-pair/phase-0/offset-0/serial-wait | 55,251,293 | `0x0133BE` | 58,433,112 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy/register-pair/phase-3/offset-278/serial-wait | 55,251,293 | `0x0133BE` | 58,438,804 | `USART_DRE_SHIFT_TIMING` |

### Second receive timeout after a baud-paced serial retry

Both programmed-divider reference profiles continued after their first receive timeout. The previous message had finished over three million peripheral clocks before the retry. The next four queued handoffs followed complete 8N2 frame periods.

After an idle interval longer than three million clocks, the first retry queued `68 67 3F 0D 0A` on both reference paths. The later handoffs followed complete 8N2 frame periods. Each second receive timeout followed 100 more polls. The firmware queued another `0x68` and stopped at `0x0133BE` pending a new holding-register observation.

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-busy/register-pair/phase-0/offset-0/serial-wait/paced-retry | 58,433,112 | `0x0133BE` | 61,652,289 | `USART_DRE_SHIFT_TIMING` |
| calendar-high-DRE-busy/register-pair/phase-3/offset-278/serial-wait/paced-retry | 58,438,804 | `0x0133BE` | 61,661,781 | `USART_DRE_SHIFT_TIMING` |

### Exit from the ten-attempt serial handshake with the programmed baud divider

Both synthetic PORTF schedules kept PE2 high and supplied no incoming USART frame. At each of the eight remaining attempts the idle transmitter accepted the first byte, and the next four holding-register handoffs followed complete 8N2 frames.

After the ninth timeout the high schedule reached `BST R25,7` at word PC `0x014B53` and 87,184,791 clocks. Support for that instruction let the firmware finish the last attempt. The regression exercised 65,536 register, bit and source-byte combinations. [Microchip BST description](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-A6C7FC4B-3FC1-47E5-98C9-2D2B6D582F75.html)

Both reference boots queued ten `hg?` requests. Each boot polled the receive queue 1,000 times, recorded ten returns of `0xFF` and left the retry loop at word PC `0x007E8C`. No incoming frame was supplied.

The low schedule left the loop at 87,406,608 clocks. Its next open input was PF7 at `0x0079C5` and 87,410,524 clocks.

The high schedule left the loop at 87,448,802 clocks. Its next open input was PF5 at `0x0079C5` and 87,475,036 clocks.

| Schedule | Clock before the operation | Next word PC | Next clock | Next open event |
| --- | ---: | --- | ---: | --- |
| calendar-low-DRE-busy/register-pair/phase-0/offset-0/serial-wait/paced-retry/paced-exit | 61,652,289 | `0x0079C5` | 87,410,524 | `GPIO_UNRESOLVED_INPUT` |
| calendar-high-DRE-busy/register-pair/phase-3/offset-278/serial-wait/paced-retry/paced-exit | 61,661,781 | `0x0079C5` | 87,475,036 | `GPIO_UNRESOLVED_INPUT` |

### PORTF samples after the last serial retry

A preliminary sweep supplied all 64 electrically valid PORTF bytes on each schedule. The low schedule sampled PF7 at bus clock 87,410,525. Both representative continuations next requested PF4 at word PC `0x0079C5` after 87,442,780 clocks. The high schedule sampled PF5 at bus clock 87,475,037. Its two continuations next requested PF6 at the same word PC after 87,507,292 and 87,507,293 clocks. The full regression suite and reset controls for this sweep are pending.

### RTC offset and repeated-address NACKs with USARTF0 transmission enabled

All 32 active ADC and GPIO histories received a NACK for the offset and repeated read address in separate runs. The USART register history on every path starts with the observed transmitter enable before the ADC conversion.

All 32 active ADC and GPIO paths received a NACK at each of two bus operations. The enable write at clock 53,699,657 preceded the ADC start command by 13 clocks. Reset-vector and contiguous native replays carried the USART register history through every SPIC checkpoint. 64 schedules reached DRE arbitration while the shift time remained open.

| ADC phase | RTC path | GPIO paths | Operation clocks | Next word PC | Next stop clocks |
| ---: | --- | ---: | ---: | --- | ---: |
| 0 | offset-nack | 8 | 54,467,858–54,468,832 | `0x0133BE` | 54,843,762–54,845,277 |
| 0 | read-address-nack | 8 | 54,470,829–54,471,803 | `0x0133BE` | 54,846,554–54,848,044 |
| 11 | offset-nack | 8 | 54,467,923–54,468,867 | `0x0133BE` | 54,843,862–54,845,280 |
| 11 | read-address-nack | 8 | 54,470,894–54,471,838 | `0x0133BE` | 54,846,619–54,848,064 |
| 87 | offset-nack | 8 | 54,467,702–54,468,923 | `0x0133BE` | 54,843,636–54,845,368 |
| 87 | read-address-nack | 8 | 54,470,673–54,471,894 | `0x0133BE` | 54,846,396–54,848,135 |
| 131 | offset-nack | 8 | 54,467,712–54,468,769 | `0x0133BE` | 54,843,636–54,845,184 |
| 131 | read-address-nack | 8 | 54,470,683–54,471,740 | `0x0133BE` | 54,846,398–54,847,961 |

## USART register history from reset

Both diagnostic runs recorded the firmware writing `0x18` to USARTF0.CTRLB at word PC `0x007E0B` and bus clock 53,699,657. The subsequent store of `0x0A` at `0x01343B` was attempted with the transmitter enabled, at clocks 55,213,588 and 55,215,480. Both runs reproduced the CPU, SRAM, and wire state of the DRE milestone up to this instruction. A shorter native register history had omitted the enable write. The serial-timeout and EEPROM results derived from that history are excluded. [Reset-vector evidence digests](reset-runs.json)

## Verification

All 20 stages passed the full Node suite (587–611 tests per stage), four firmware comparisons, and the synthetic export test. Eleven historical traces and 16 original inputs matched. The strict, erased, and timed resets ran twice per stage and reproduced their archived stops at 61,988, 4,705,639, and 4,706,500 clocks. The 42 additional cold starts checked CPU state, SRAM, TWI requests and events, SPIC wire traffic, all 49 previous reference checkpoints, and the final internal EEPROM digest. Four phase-79 controls retained the earlier pending identifier STOP. The existing peripheral LDS timing probe measured one clock against two documented. [Reset controls](README.md#reset-controls)

The optional AVR GNU cross-check was unavailable on this Windows host. The installed AVR tools returned loader error 623 before assembly.
