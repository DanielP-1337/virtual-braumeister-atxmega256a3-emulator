# CPU and RTC results beyond the post-RTC SPI loop

BrewControl 1.1.27 executed `LSR R8` at word PC `0x00867B` and opened another RTC transaction at seven-bit address `0x6F`. The furthest pair of verified reset-vector runs reached `0x01343B` (`UNHANDLED_MMIO`), at 55,213,588 clocks on the low schedule and 55,215,480 on the high schedule. [Per-stage evidence and reset hashes](reset-runs.json)

## CPU instruction

The previous interpreter stopped before executing word `0x9486`. The corrected interpreter shifted `R8` from `0x10` to `0x08` in one clock, preserved SREG `0xA0`, and continued at `0x00867C`. The low and high schedules reached the instruction at 54,139,878 and 54,140,384 clocks. Tests cover all 32 register encodings and all 65,536 combinations of an input byte and incoming SREG. [Emulator tests](../../tests/lsr.test.mjs) · [Microchip instruction description](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-E1C43E94-D221-47D5-BD32-EE17697A5CAE.html) · [Microchip status flags and timing](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-B5C9FF3A-8125-4F04-9AB5-D7B47B609459.html)

## Reference inputs

Both runs start at the reset vector using the documented calibration pair, PE2 high, ADC phase zero, and the earlier PF6/PF7-low inputs. The first uses the fresh PF4-low path and the lowest admissible raw PORTF value at each later scan. The second uses PF4 high and the highest admissible value. From frame 246,681 to the new RTC transaction each path consumed 5,536 SPIC replies and made 21 further PORTF samples. Register and SRAM dataflow followed each independent MISO byte up to the RTC address. A reproducible varying byte sequence supplies the concrete cold runs. These are synthetic inputs.

## Bus responses

| RTC request or intervening PORTF sample | Word PC | Tested schedules | Native cases | Fresh comparisons | Next stop on the first tested schedule |
| --- | --- | ---: | ---: | ---: | --- |
| Write address (ACK/NACK) | `0x0132B2` | 2 | 4 | 4 | `0x0132FB` `TWI_UNKNOWN_ACK` on `ACK` |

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

## USART register history from reset

Both diagnostic runs recorded the firmware writing `0x18` to USARTF0.CTRLB at word PC `0x007E0B` and bus clock 53,699,657. The subsequent store of `0x0A` at `0x01343B` was attempted with the transmitter enabled, at clocks 55,213,588 and 55,215,480. Both runs reproduced the CPU, SRAM, and wire state of the DRE milestone up to this instruction. A shorter native register history had omitted the enable write. The serial-timeout and EEPROM results derived from that history are excluded. [Reset-vector evidence digests](reset-runs.json)

## Preliminary native runs

On both calendar paths, the corrected native run loaded `0x0A` into the idle shifter. The firmware attempted to write `0x68` 396 clocks later. The emulator stops before this second store with `USART_TX_SHIFT_TIMING`. A separate local model accepted the second byte and reached word PC `0x0133BE`, where interrupt arbitration depends on when the shifter frees the data register. Full regression and reset verification is pending for those two firmware steps. [Idle-transmit tests](../../tests/usart-idle-transmit.test.mjs)

Twelve further RTC and PORTF sweeps await per-stage reset verification. They cover 8 ACK/NACK cases at the offset and read-address phases, 7,424 calendar-byte cases, and 128 raw PORTF samples. A further native sweep checked all 256 replies on each of 4 incoming paths at SPIC frame 252,217.

## Verification

Each of the 4 stages passed its full suite of 587 or 598 or 591 or 593 Node tests, four firmware comparison tests, and the synthetic export test. Eleven historical traces and 16 original inputs matched. Each of the strict, erased, and timed resets ran twice per stage. They reproduced their archived stops at 61,988, 4,705,639, and 4,706,500 clocks. Two additional cold starts per stage checked CPU state, SRAM, TWI requests and events, SPIC wire traffic, all 49 previous reference checkpoints, and the final internal EEPROM digest. Four phase-79 controls retained the earlier pending identifier STOP. The existing peripheral LDS timing probe measured one clock against two documented. [Reset controls](README.md#reset-controls)

The optional AVR GNU cross-check was unavailable on this Windows host. The installed AVR tools returned loader error 623 before assembly.
