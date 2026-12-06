# BrewControl 1.1.27 reset results

Two emulators on one Home Assistant Bridge each confirmed four menu keys and a recipe upload. The report includes per-key timings, firmware recipe readbacks, and recovery from two tabs sharing a device ID. [Parallel emulator results](HA-BRIDGE-PARALLEL-EMULATORS.md)

Two cold starts completed the first HTTP exchange with a bridge on `127.0.0.1`. The firmware accepted `Start`, `OK`, and `Done` over USARTF0 and generated its next POST. [HTTP response handling](WIFI-HTTP-RESPONSE.md) · [Measured startup and first POST](WIFI-LOOPBACK-POST.md)

The original firmware drew “Brauvorgang beendet” (“brewing complete”) in a continuous boot with a short synthetic recipe. A separate boot completed all five timed mash rests. [Brew process and verification](BREW-START-PROCESS-RESULTS.md) · [Brewing screen gallery](brew-screens/README.md)

The original firmware drew the German main menu from reset in a local diagnostic run. Five dispatcher returns kept the menu in state 101. A simulated PF4 press subsequently opened Einstellungen. The report lists both timing experiments, the measured bus traffic, the synthetic inputs and the limits of the public reset profiles. [Main-menu startup checkpoints](MAIN-MENU-STARTUP-RESULTS.md)

A hardware power-on capture confirmed that a Braumeister controller reads all eight MCP79412 identifier bytes at `0x57`, then starts a separate RTC access at `0x6F`. [Measured power-on read](../hardware/README.md#measured-power-on-read)

All 32 ADC/PF6/PF7/PF4 paths received 51 individually swept SPIC replies after the second RTC read. The next individual input is the reply to byte 3 of pass 10 on SPIC frame 246,684 at word PC `0x00FD24`, between 53,773,885 and 53,774,213 emulator clocks. ADC group 79 stops at `0x0132B2` while the identifier STOP is pending. [Post-RTC SPIC repeat verification](SPIC-AFTER-RTC-REPEAT-CONTINUATION.md)

The SPIC dataflow and PORTF runs follow the 32 initial paths beyond the individual byte sweeps. The latest verified paths stopped at `0x00FD24` (`SPI_UNKNOWN_RX`, 64 paths) after 53,799,842–53,799,958 emulator clocks. Their last consumed SPIC frames were 246,949–246,952. [SPI and PORTF results](POST-RTC-SPI-AND-PORTF-RESULTS.md)

Two earlier reset-vector paths executed `LSR R8` and reached a new RTC transaction. The paired runs in that series reached `0x0079C5` (`GPIO_UNRESOLVED_INPUT`) at 87,410,524 clocks on the low schedule and 87,475,036 on the high schedule. [CPU and RTC results](POST-RTC-CPU-AND-BUS-RESULTS.md)

Two complete resets with the fixed low GPIO profile reached the TWIE write address `0x57` at word PC `0x0132B2` after **53,702,806 emulator clocks** and **37,279,312 instructions**. An address ACK leads to an offset write of 0xF0. A NACK leads to a new write address for 0x6F. The response of the physical board is open. [ADC inputs, bus branches, and exact stop clocks](ADCA-TWIE-STARTUP-RESULTS.md)

Sparse internal EEPROM inputs exercise the settings the firmware reads near the start of reset. [Executed EEPROM startup paths](SPARSE-EEPROM-STARTUP-RESULTS.md)

With 327 or 194 known EEPROM bytes, the two reference profiles reach the ADC calibration read and, with explicit PE2 timing, the first RTC write address. [Minimum EEPROM inputs and RTC responses](MINIMAL-EEPROM-RESET-RESULTS.md)

## November 30 two-hour run

From 15:05 to 17:05 UTC, six stages passed 3,666 Node test executions, 24 Python comparisons, and six synthetic export checks. The three standard reset scenarios each ran twice per stage, for 36 standard resets and 32 additional boots from word PC zero. Eight earlier test matrices covering 1,745,420 inputs also reproduced their original results on the current CPU. The window entry records which stages passed all controls and which still have pending checks. [Verified stages and menu experiments](MAIN-MENU-STARTUP-RESULTS.md) · [Machine-readable verification record](reset-runs.json)

## November 30 six-hour run

BrewControl queued ten `hg?` requests on each of two synthetic USART schedules. With no incoming frame supplied, both boots left the retry loop and reached the PORTF read at word PC `0x0079C5`. The low schedule requested PF7 at 87,410,524 clocks and the high schedule requested PF5 at 87,475,036. [USART retry loop and subsequent PORTF samples](POST-RTC-CPU-AND-BUS-RESULTS.md#portf-samples-after-the-last-serial-retry)

From 07:49 to 13:49 UTC, 24 stages passed 14,579 Node test executions, 96 Python comparisons, and 24 synthetic export tests. The strict, erased, and timed resets each ran twice per stage, for 144 standard resets and 112 additional runs from word PC zero. The `verificationWindows` entry records the 24 stages and their verification hashes. It also lists 38 further stages with native results awaiting the remaining controls. [Machine-readable verification record](reset-runs.json)

## Startup past SPIC reply 26

| Report | Verified coverage |
| --- | --- |
| [SPIC replies 27 through 36 and the following port reads](SPIC-27-36-RESULTS.md) | Ten individual 8-by-256 reply sweeps, eight complete reset profiles per reply, and subsequent input ranges through reply 100 |
| [SPIE, the CPU shifts, and the firmware delay](SPIE-CPU-STARTUP-RESULTS.md) | The change from SPIC to SPIE after 231,490 transfers, seven SPIE replies, ASR, ROR, PORTF, and the 4,799,999-iteration delay |
| [First PA1 conversion and the TWIE address](ADCA-TWIE-STARTUP-RESULTS.md) | All 256 ADC prescaler phases and 4,096 sample codes, plus both responses to wire address 0xAE |
| [First MCP79412 identifier byte](TWIE-EUI-READ-RESULTS.md) | Both responses to offset 0xF0 and read address 0xAF, followed by 256 possible first bytes on each of 10 timing and GPIO paths |
| [MCP79412 identifier bytes two through four](TWIE-EUI-BYTES-2-4-RESULTS.md) | Three byte sweeps with 2,560 firmware executions each, covering both PF6 levels and five ADC polling groups |
| [MCP79412 identifier bytes five through seven](TWIE-EUI-BYTES-5-7-RESULTS.md) | All 256 values at each offset from `0xF4` through `0xF6`, on both PF6 branches in five ADC polling groups |
| [Identifier completion, PF7, and return to the RTC](TWIE-EUI-COMPLETION-RESULTS.md) | All 256 final-byte values on ten paths, 5,740 fresh PORTF checks, both RTC address outcomes on 16 paths, and four pending-STOP paths |
| [RTC offset, COM, and repeated read address](TWIE-RTC-OFFSET-COM-RESULTS.md) | Both peer responses on all 16 free paths, COM on the RTC error paths, and four cold resets through the first new RTC byte or the next SPIC reply |
| [First three data bytes of the second RTC read](TWIE-RTC-READ-BYTES-1-3-RESULTS.md) | Each byte swept independently over 256 values on 16 paths, plus four pending-STOP controls and one full reference cold start per step |
| [RTC weekday, date, and month](TWIE-RTC-READ-BYTES-4-6-RESULTS.md) | All 256 values at each of three offsets on 16 paths, four pending-STOP controls per step, and a reference cold start after each byte |
| [RTC year, control, and fresh PF4](TWIE-RTC-COMPLETION-RESULTS.md) | 8,192 RTC byte cases and 1,024 port input cases, through the first SPIC reply after the completed RTC read |
| [First three SPIC replies after the second RTC read](SPIC-AFTER-RTC-RESULTS.md) | 24,576 byte cases on 32 paths, 18 standard reset runs, and six reference cold starts through MOSI `0x1D` |
| [Post-RTC SPIC replies four through six](SPIC-AFTER-RTC-BYTES-4-6-RESULTS.md) | 24,576 further byte cases, reuse of the receive buffer, and six reference cold starts through frame 246,639 |
| [Post-RTC SPIC replies seven through nine](SPIC-AFTER-RTC-BYTES-7-9-RESULTS.md) | 24,576 byte cases, the change to transmit buffer `00 46 01 3E`, and six reference cold starts through frame 246,642 |
| [Post-RTC SPIC replies ten through twelve](SPIC-AFTER-RTC-BYTES-10-12-RESULTS.md) | 24,576 byte cases, the first byte of `00 4E 00 01`, and six reference cold starts through frame 246,645 |
| [Post-RTC SPIC replies thirteen through fifteen](SPIC-AFTER-RTC-BYTES-13-15-RESULTS.md) | 24,576 byte cases across the first three replies to `00 4E 00 01`, the PC3 output write, and six reference cold starts through frame 246,648 |
| [Post-RTC SPIC replies sixteen through eighteen](SPIC-AFTER-RTC-BYTES-16-18-RESULTS.md) | 24,576 byte cases across a transmit-buffer change, receive-buffer wraparound, and six reference cold starts through frame 246,651 |
| [Post-RTC SPIC replies nineteen through twenty-one](SPIC-AFTER-RTC-BYTES-19-21-RESULTS.md) | 24,576 byte cases across the transition to the two-byte transfer `00 22` and six reference cold starts through frame 246,654 |
| [Post-RTC SPIC replies twenty-two through twenty-four](SPIC-AFTER-RTC-BYTES-22-24-RESULTS.md) | 24,576 byte cases across the transition to `02 02 02` and six reference cold starts through frame 246,657 |
| [Post-RTC SPIC replies twenty-five through twenty-seven](SPIC-AFTER-RTC-BYTES-25-27-RESULTS.md) | 24,576 byte cases across the repeated `02 02 02` and six reference cold starts through frame 246,660 |
| [Post-RTC SPIC replies twenty-eight through thirty](SPIC-AFTER-RTC-BYTES-28-30-RESULTS.md) | 24,576 byte cases through the start of the third `02 02 02` pass, including the counter decrement and six reference cold starts through frame 246,663 |
| [Post-RTC SPIC replies thirty-one through thirty-three](SPIC-AFTER-RTC-BYTES-31-33-RESULTS.md) | 24,576 byte cases through the start of the fourth `02 02 02` pass, including the counter decrement and six reference cold starts through frame 246,666 |
| [Post-RTC SPIC replies thirty-four through thirty-six](SPIC-AFTER-RTC-BYTES-34-36-RESULTS.md) | 24,576 byte cases through the start of the fifth `02 02 02` pass, including the counter decrement and six reference cold starts through frame 246,669 |
| [Post-RTC SPIC replies thirty-seven through thirty-nine](SPIC-AFTER-RTC-BYTES-37-39-RESULTS.md) | 24,576 byte cases through the start of the sixth `02 02 02` pass, including the counter decrement and six reference cold starts through frame 246,672 |
| [Post-RTC SPIC replies forty through forty-two](SPIC-AFTER-RTC-BYTES-40-42-RESULTS.md) | 24,576 byte cases through the start of the seventh `02 02 02` pass, including the counter decrement and six reference cold starts through frame 246,675 |
| [Post-RTC SPIC replies forty-three through forty-five](SPIC-AFTER-RTC-BYTES-43-45-RESULTS.md) | 24,576 byte cases through the start of the eighth `02 02 02` pass, including the counter decrement and six reference cold starts through frame 246,678 |
| [Post-RTC SPIC replies forty-six through forty-eight](SPIC-AFTER-RTC-BYTES-46-48-RESULTS.md) | 24,576 byte cases through the start of the ninth `02 02 02` pass, including the counter decrement and six reference cold starts through frame 246,681 |
| [Post-RTC SPIC repeat verification](SPIC-AFTER-RTC-REPEAT-CONTINUATION.md) | 24,576 byte cases, 18 standard resets, and 6 additional cold starts through frame 246,684 |
| [Post-RTC SPI dataflow and PORTF samples](POST-RTC-SPI-AND-PORTF-RESULTS.md) | 2 verified stages, 96 native SPI witness runs, and 2,048 legal PORTF samples |
| [CPU, RTC, and USART results](POST-RTC-CPU-AND-BUS-RESULTS.md) | 20 verified stages, 120 standard resets, and 42 additional cold starts |

The first nine stages of the post-RTC continuation recorded 54 standard resets and 18 additional runs from the reset vector. Those runs reached the first write to USARTF0.DATA at word PC `0x01343B`. [Per-stage results and evidence hashes](reset-runs.json)

The ten SPIC steps add 110 pairs of full reset runs to the 496 pairs recorded through reply 26. The machine-readable snapshot covers 17 further verification steps through the TWIE write address and 75 subsequent steps through the RTC setup error handler, the fresh PF4 sample, and the first 51 post-RTC SPIC replies. Each step includes two runs of each reset control. Six additional pairs of full firmware runs reached the write address, and separate cold starts reached the stops after identifier bytes one, four, and seven. Four additional cold starts checked the PF7 sample after byte eight, the pending STOP in group 79, and the ACK and NACK outcomes at the next RTC write address. Four more cold starts reproduced the outcomes of the three RTC NACKs and the repeated read-address ACK. Six further cold starts checked the first six RTC data bytes against their individual byte sweeps. Four more cold starts checked the final RTC request, the fresh port read, and both PF4 branches at the first post-RTC SPIC reply. 102 further cold starts checked the following 51 SPIC reply boundaries at both fresh PF4 levels. [Machine-readable reset results](reset-runs.json)

## From the first TWIE data write through SPIC reply 26

Commit `864f609` reached the first TWIE data write at word PC `0x0132FB`. The 39 subsequent milestones cover the data ACK, all eight TWIE read bytes, three PORTF samples, register SUB, and SPIC replies 1 through 26. The table gives the last stop in each report. Each report lists the results for its individual steps.

| Report | Milestones | Synthetic tests passed per step | Final stop clocks | Next word PC |
| --- | ---: | --- | ---: | --- |
| [TWIE acknowledgment of the first data byte](TWIE-FIRST-DATA-ACK-RESULTS.md) | 1 | 528 | 4,713,042 | `0x013312` |
| [TWIE repeated START and read bytes 1 and 2](TWIE-READ-RESULTS.md) | 2 | 532, 535 | 4,721,537 | `0x01334D` |
| [TWIE read byte 3](TWIE-THIRD-READ-RESULTS.md) | 1 | 538 | 4,724,504 | `0x01334D` |
| [TWIE read bytes 4 and 5](TWIE-FOURTH-FIFTH-READ-RESULTS.md) | 2 | 541 | 4,730,438 | `0x01334D` |
| [TWIE read bytes 6 through 8 and the first PORTF sample](TWIE-SIXTH-EIGHTH-READ-RESULTS.md) | 3 | 541 | 4,738,395 | `0x0079C5` |
| [PF4, the SUB instruction, and the first SPIC reply](PORTF-SPIC-BRANCH-RESULTS.md) | 3 | 544, 546, 548 | 4,741,172–4,741,210 | `0x00FD24` |
| [SPIC replies 2 through 4](SPIC-SECOND-FOURTH-RESULTS.md) | 3 | 550 | 4,741,603–4,741,641 | `0x00FD24` |
| [SPIC replies 5 through 7](SPIC-FIFTH-SEVENTH-RESULTS.md) | 3 | 550 | 4,741,851–4,741,889 | `0x00FD24` |
| [SPIC replies 8 through 10](SPIC-EIGHTH-TENTH-RESULTS.md) | 3 | 550 | 4,742,282–4,742,320 | `0x00FD24` |
| [SPIC replies 11 through 13](SPIC-ELEVENTH-THIRTEENTH-RESULTS.md) | 3 | 550 | 4,742,699–4,742,737 | `0x00FD24` |
| [SPIC replies 14 through 16](SPIC-FOURTEENTH-SIXTEENTH-RESULTS.md) | 3 | 550 | 4,770,656 | `0x0079C5` |
| [PF5, PF6, and SPIC reply 17](PORTF-PF5-PF6-SPIC17-RESULTS.md) | 3 | 550 | 4,803,532–4,803,646 | `0x00FD24` |
| [SPIC replies 18 through 20](SPIC-EIGHTEENTH-TWENTIETH-RESULTS.md) | 3 | 550 | 4,803,963–4,804,077 | `0x00FD24` |
| [SPIC replies 21 through 23](SPIC-TWENTY-FIRST-TWENTY-THIRD-RESULTS.md) | 3 | 550 | 4,804,211–4,804,325 | `0x00FD24` |
| [SPIC replies 24 through 26](SPIC-TWENTY-FOURTH-TWENTY-SIXTH-RESULTS.md) | 3 | 550 | 4,804,642–4,804,756 | `0x00FD24` |

For replies 1 through 16, all 256 MISO values were exercised on both PF4 paths (8,192 cases). For replies 17 through 26, all 256 values were exercised on all eight pin histories (20,480 cases). These **28,672 SPI cases** count direct executions from verified states. The three PORTF sweeps separately exercised 2,304 raw port values across their saved starting states. MOSI and MISO values in the reset profiles identify the tested transaction sequence.

## Reset controls

The three controls below reproduced their reference traces twice at every new milestone. The extended profile uses erased EEPROM, the `a3-wake-proxy` oscillator profile, calibration bytes `0x5A/0x03`, and PE2 high from clock 4,707,005 through 6,000,000. TWIE target `0x6F` acknowledges `0xDE`, the first write-data byte `0x00`, and `0xDF`, then supplies eight zero bytes. PORTF samples apply only to their specified bus clocks. SPI replies are synthetic inputs.

| Reset control | Instructions | Emulator clocks | First stop | Reason |
| --- | ---: | ---: | --- | --- |
| Unknown EEPROM | 46,741 | 61,988 | `0x014E8C` | `UNKNOWN_EEPROM_DATA` |
| Erased EEPROM, uncharacterized oscillator startup | 2,872,372 | 4,705,639 | `0x007A52` | `OSC_STARTUP_TIMING_UNKNOWN` |
| Erased EEPROM with oscillator timing profile | 2,872,988 | 4,706,500 | `0x007A74` | `UNKNOWN_PRODUCTION_SIGNATURE_BYTE` |

All 338 profile comparisons added through reply 26 matched on both runs from reset. Together with the 158 preceding comparisons, those 75 milestones contain 496 pairs. The machine-readable results record the input profiles, stop PCs, instruction counts, clocks, and trace hashes. New sweep entries also provide case counts and hashes of the local case reports. [Machine-readable reset results](reset-runs.json)

The separate `LDS R16,0x0806` probe still measures one emulator clock for a direct peripheral read where the instruction timing specifies two. All clock counts in these reports use the tested model. [Direct LDS timing probe](../../verification/cpu/lds-mmio-timing.mjs)

## Earlier milestones through the first TWIE data write

The 36 milestones below start at the TCD0 period-register stop recorded in commit `2411e9e`. Each link opens the corresponding technical report. The test count covers the synthetic suite at that milestone. The execution totals and next word PC refer to the most advanced input profile available at that step.

| Milestone | Active profile | Tests passed | Instructions | Emulator clocks | Next word PC |
|---|---|---:|---:|---:|---|
| [TCD0 period](TCD0-PERIOD-RESULTS.md) | timed | 363 | 2,872,939 | 4,706,418 | `0x007AF4` |
| [TCD0 channel C compare buffer](TCD0-CCCBUF-RESULTS.md) | timed | 373 | 2,872,941 | 4,706,422 | `0x007AF6` |
| [TCD0 channel D compare buffer](TCD0-CCDBUF-RESULTS.md) | timed | 382 | 2,872,944 | 4,706,427 | `0x007AFB` |
| [TCD0 waveform and channel enables](TCD0-CTRLB-RESULTS.md) | timed | 393 | 2,872,948 | 4,706,432 | `0x007AFF` |
| [TCD1 period](TCD1-PERIOD-RESULTS.md) | timed | 402 | 2,872,950 | 4,706,436 | `0x007B01` |
| [TCD1 channel A compare buffer](TCD1-CCABUF-RESULTS.md) | timed | 412 | 2,872,952 | 4,706,440 | `0x007B03` |
| [TCD1 channel B compare buffer](TCD1-CCBBUF-RESULTS.md) | timed | 422 | 2,872,955 | 4,706,445 | `0x007B06` |
| [TCD1 waveform and channel enables](TCD1-CTRLB-RESULTS.md) | timed | 433 | 2,872,956 | 4,706,447 | `0x007B07` |
| [TCD1 clock start](TCD1-CTRLA-RESULTS.md) | timed | 444 | 2,872,964 | 4,706,459 | `0x00803B` |
| [DACB.CTRLB](DACB-CONTROL-RESULTS.md) | timed | 447 | 2,872,967 | 4,706,464 | `0x00803E` |
| [DACB.CTRLC](DACB-CONTROL-RESULTS.md) | timed | 450 | 2,872,969 | 4,706,467 | `0x008040` |
| [Register OR](DACB-CONTROL-RESULTS.md) | timed | 453 | 2,872,972 | 4,706,471 | `0x008043` |
| [DACB.CTRLA](DACB-CTRLA-NVM-CALIBRATION-RESULTS.md) | timed | 456 | 2,872,985 | 4,706,496 | `0x007A70` |
| [NVM calibration-row read](DACB-CTRLA-NVM-CALIBRATION-RESULTS.md) | timed | 460 | 2,872,988 | 4,706,500 | `0x007A74` |
| [First synthetic calibration byte](DACB-CTRLA-NVM-CALIBRATION-RESULTS.md) | synthetic | 463 | 2,872,990 | 4,706,505 | `0x007A77` |
| [ADCA.CALL](ADCA-CAL-RESULTS.md) | synthetic | 466 | 2,872,994 | 4,706,511 | `0x007A7D` |
| [Second synthetic calibration byte](ADCA-CAL-RESULTS.md) | paired | 469 | 2,873,000 | 4,706,523 | `0x007A87` |
| [ADCA.CTRLA](ADCA-CAL-RESULTS.md) | paired | 473 | 2,873,001 | 4,706,525 | `0x007A89` |
| [ADCA.CTRLB](ADCA-CONFIG-RESULTS.md) | paired | 476 | 2,873,006 | 4,706,532 | `0x007A90` |
| [ADCA.REFCTRL](ADCA-CONFIG-RESULTS.md) | paired | 478 | 2,873,007 | 4,706,534 | `0x007A92` |
| [ADCA.EVCTRL](ADCA-CONFIG-RESULTS.md) | paired | 481 | 2,873,009 | 4,706,537 | `0x007A95` |
| [ADCA.PRESCALER](ADCA-CHANNEL0-RESULTS.md) | paired | 483 | 2,873,011 | 4,706,540 | `0x007A98` |
| [ADCA.CH0.MUXCTRL](ADCA-CHANNEL0-RESULTS.md) | paired | 486 | 2,873,012 | 4,706,542 | `0x007A9A` |
| [ADCA.CH0.INTCTRL](ADCA-CHANNEL0-RESULTS.md) | paired | 489 | 2,873,014 | 4,706,545 | `0x007A9D` |
| [ADCA.CH0.INTFLAGS](ADCA-CH0-INIT-RESULTS.md) | paired | 491 | 2,873,015 | 4,706,547 | `0x007A9F` |
| [ADCA.CH0.CTRL](ADCA-CH0-INIT-RESULTS.md) | paired | 494 | 2,873,107 | 4,706,701 | `0x00FCCB` |
| [SPIE.CTRL](ADCA-CH0-INIT-RESULTS.md) | paired | 498 | 2,873,111 | 4,706,709 | `0x00FCCF` |
| [SPIE.INTCTRL](SPIE-INTCTRL-RESULTS.md) | paired | 501 | 2,873,270 | 4,707,003 | `0x007B26` |
| [PORTE.INT0MASK](SPIE-INTCTRL-RESULTS.md) | paired | 503 | 2,873,271 | 4,707,005 | `0x007B27` |
| [PORTE.INTCTRL](SPIE-INTCTRL-RESULTS.md) | paired | 507 | 2,873,283 | 4,707,025 | `0x013523` |
| [Bounded PE2 high interval](PE2-HIGH-RESULTS.md) | pe2 | 511 | 2,873,284 | 4,707,026 | `0x013524` |
| [Extended PE2 high interval](PE2-HIGH-CONTINUED-RESULTS.md) | pe2 | 511 | 2,873,317 | 4,707,071 | `0x013294` |
| [Register AND](PE2-HIGH-CONTINUED-RESULTS.md) | pe2 | 514 | 2,873,330 | 4,707,085 | `0x0132A1` |
| [ST Z+,R25](PE2-HIGH-CONTINUED-RESULTS.md) | pe2 | 519 | 2,873,347 | 4,707,108 | `0x0132B2` |
| [Initial TWIE address ACK](TWIE-ADDRESS-ACK-RESULTS.md) | ack | 522 | 2,875,293 | 4,710,023 | `0x013353` |
| [LD R31,X](TWIE-ADDRESS-ACK-RESULTS.md) | ack | 525 | 2,875,325 | 4,710,071 | `0x0132FB` |

## Reset profiles at the first TWIE data write

| Profile | Input | Instructions | Emulator clocks | First stop |
|---|---|---:|---:|---|
| strict | Unknown EEPROM | 46,741 | 61,988 | `0x014E8C` · `UNKNOWN_EEPROM_DATA` |
| erased | Erased EEPROM, uncharacterized oscillator startup | 2,872,372 | 4,705,639 | `0x007A52` · `OSC_STARTUP_TIMING_UNKNOWN` |
| timed | Erased EEPROM and the oscillator timing profile | 2,872,988 | 4,706,500 | `0x007A74` · `UNKNOWN_PRODUCTION_SIGNATURE_BYTE` |
| synthetic | Timed profile with ADCACAL0 = 0x5A | 2,872,994 | 4,706,511 | `0x007A7D` · `UNKNOWN_PRODUCTION_SIGNATURE_BYTE` |
| paired | Timed profile with ADCACAL0/1 = 0x5A/0x03 | 2,873,283 | 4,707,025 | `0x013523` · `PORTE_INT0_INPUT_HISTORY_UNKNOWN` |
| pe2 | Both calibration bytes and the specified PE2 high interval | 2,873,347 | 4,707,108 | `0x0132B2` · `TWI_UNKNOWN_ACK` |
| ack | Both calibration bytes, continuous PE2 high and an ACK for initial address byte 0xDE | 2,875,325 | 4,710,071 | `0x0132FB` · `TWI_UNKNOWN_ACK` |

The first PE2 interval covers cycles 4,707,005 through 4,707,025 inclusive. Later PE2 runs extend it through the 6,000,000-cycle execution limit. The `ack` profile also provides the target response to the initial write-address byte `0xDE`.

Those 158 scenario reports each compare two runs from reset. Their complete trace hashes and final states matched. Each milestone also checked 11 historical traces and the integrity of 16 original files. The separate direct-peripheral `LDS` timing probe measured one emulator clock against two documented clocks. [All scenario results and trace hashes](reset-runs.json) · [Direct LDS probe](../../verification/cpu/lds-mmio-timing.mjs)

The synthetic suite runs offline with Node.js 24. Firmware runs use the operator’s local image and the retained historical reference files. [Test command](../../README.md#run-the-tests) · [Local firmware runs](../../README.md#local-firmware-runs)
