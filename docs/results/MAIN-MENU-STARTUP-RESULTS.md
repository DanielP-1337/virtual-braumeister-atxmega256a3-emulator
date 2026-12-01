# Following startup to the main menu

BrewControl 1.1.27 drew its German main menu in a continuous emulator run from word PC zero. The firmware sent the title, product name and four menu choices to SPIC. After five returns from the menu dispatcher, a simulated PF4 press opened **Einstellungen**. The reset-to-menu and key experiments used a local diagnostic harness with additional USART timing and CPU instruction support. The standard reset tests exercise the published emulator at the stopping points in the [verification record](reset-runs.json).

## Continuous reset with captured MCP79412 reads

The original program executed with PMIC interrupt arbitration active. The emulator matched all 88 bus events across four recorded transactions, including each final master NACK and STOP. The controller read eight bytes at `0x6F/0x00`, eight identifier bytes at `0x57/0xF0`, then two more eight-byte blocks at `0x6F/0x00`. The identifier also matched data SRAM `0x4754–0x475B` byte for byte. At word PC `0x010EB4`, the SRAM buffer at `0x460F` contained the German title and its terminating zero. [Power-on capture methodology](../hardware/README.md#measured-power-on-read)

| Input schedule | Firmware landmark | Emulator clocks | Menu SPIC bytes |
| --- | --- | ---: | ---: |
| Low, early USARTD0 timing | Returned from drawing the title at `0x00D882` | 850,833,707 | 196,190 |
| Low, clocked USARTD0 | First return from the menu dispatcher to `0x007FB4` | 859,364,520 | 260,331 |
| Low, clocked USARTD0 | Fifth return to `0x007FB4`, state 101 and mode 0 | 861,171,866 | 271,247 |
| High, late USARTD0 timing | Returned from the menu dispatcher at `0x007FB4` | 887,948,240 | 260,331 |
| Low, documented LDS timing and strict TWIE | First return to `0x007FB4` | 860,278,488 | 260,331 |
| Low, documented LDS timing and strict TWIE | Fifth return to `0x007FB4`, state 101 and mode 0 | 862,131,697 | 271,247 |

The high-input run drew 79 windows comprising 86,179 pixel writes. They covered 65,696 distinct positions on the 320 × 240 logical screen. The bottom row reads **Einstellungen**, **Manuell**, **Braustart**, and **Rezept**. One decoder used the firmware's drawing calls and another consumed only SPIC MOSI and the two PORTC control lines. Their menu pixels agreed.

Both input schedules used an erased internal EEPROM, synthetic ADC calibration `0x035A`, an oscillator startup proxy, and PE2 held high. The recorded date takes a timer and USARTD0 initialization path that the earlier all-zero calendar skipped. With the published CPU timing, the next address store on the low schedule arrived 25 clocks before the identifier STOP. That diagnostic run held the next START until the STOP completed. A separate local experiment used two clocks for direct I/O loads and three for SRAM loads. With this timing the strict TWIE completed the same four transactions in order, and all 271,247 menu frames matched the low-schedule replay. The timing comparison exercised 384 load/store cases. The analyzer recorded SDA and SCL. Physical CPU and PE2 timing remain open. [AVR instruction timing for LDS](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-42EBE7FA-6359-4986-827E-28F00A3B2FAF.html) · [XMEGA A master address register](https://ww1.microchip.com/downloads/en/DeviceDoc/doc8077.pdf#page=218)

Beyond the fourth measured STOP the low schedule read four battery-backed SRAM bytes at `0x6F/0x20` and 50 at `0x6F/0x24`. The test peer supplied zeros there and reused the last captured calendar for a later read. The capture contained another 8.182 seconds of idle bus. It provides no values for those 54 SRAM positions. Exhaustive single-byte sweeps on the continuous startup path remain open. SPI replies, ADC sensor readings, serial timings, and undriven PORTF levels also came from the test profiles. The high-input continuation completed three dispatcher returns and stopped at an unhandled peripheral access at `0x014E58` after 924,326,725 clocks.

Separate reset experiments drove PE2 low at clocks 28,302,000 and 60,302,000. The firmware accepted both edges through the PORTE interrupt and wrote `0x1A` and `0xA4` to the low and high USARTF0 baud registers. With only the first edge, the second calibration wait timed out. These experiments establish the firmware response to a supplied edge sequence. The board capture covered only the I²C pins.

### Display and key verification

The low-input cold boot sent 587,961 SPIC frames through the fifth dispatcher return. Decoding the complete stream yielded all 76,800 pixels. The foreground menu stream independently reproduced 65,696 of those pixels. During initialization the firmware sent 320 extra identical near-white pixels to a full-screen window, then reset both cursor registers. Discarding the excess and wrapping it to the top of the screen yielded identical images. The low-input and documented-LDS runs produced identical RGBA pixels in both decodes. [Power-on display decoder](../../verification/menu/decode-power-on-display.py)

The standalone local replay used the original HEX and the owner's decoded capture. After the fifth return it drove PF4 through the regular TCC0 interrupt and debounce path. The foreground selected state 8000 and returned from the settings handler in state 8101 at 888,046,806 clocks. Separate experiments starting at the menu exercised each of the four inputs. PF4, PF5, PF6, and PF7 returned in states 8101, 4006, 2015, and 6111 respectively. The physical button wiring and panel pixels have yet to be compared with the board.

With a local SPIC/PORTC stream, the following command reconstructs the screen at the fifth dispatcher return. The input is a gzip file of byte pairs, each containing the PORTC display-control bits followed by the MOSI byte. The PulseView recording contains I²C traffic and is decoded separately. [Capture decoder](../../scripts/read-mcp79412-capture.py)

```powershell
python verification/menu/decode-power-on-display.py .\private\power-on-spic.gz .\private\main-menu.png --power-on clip --frames 587961
```

### Regression and reset coverage

Thirteen stages completed independent regression and reset checks in the November 30–December 1 verification window. They covered the RTC address and offset responses, all eight calendar bytes, an isolated foreground menu draw, the captured date branch, and `CLT`. Each calendar-byte sweep tried all 256 values on both histories with earlier bytes fixed. The first twelve stages passed 619 Node tests each and the last passed 620. In total, 8,048 Node test executions, 52 Python comparisons, 13 synthetic export checks, and 78 reset executions passed. Each stage ran the strict, erased, and timed resets twice. [Per-stage verification record](reset-runs.json)

The publication check passed all 626 Node regressions, four Python comparisons, and the synthetic export test. The strict, erased, and timed resets each reproduced their reference twice. All 11 historical traces and 16 original inputs matched their recorded hashes. A fresh decode of the owner's PulseView file matched the four local transactions byte for byte.

## Six verified stages

| Firmware input | Paths exercised | Next stop on the reference paths |
| --- | --- | --- |
| PORTF after the serial retries | All 64 admissible port values on each of two histories | `0x0079C5` at 87,442,780 and 87,507,293 clocks |
| Next 240 PORTF reads | Low and high schedules, 480 samples in total | `0x0079C5` at 95,184,220 and 95,248,733 clocks |
| SPIC frame 252,217, transmitting `0x00` | All 256 replies on each of four histories, 1,024 cases | Next SPIC read at `0x00FD24` at 54,498,185 and 54,499,124 clocks |
| RTC offset byte `0x00` | ACK and NACK on both sparse internal EEPROM profiles | ACK reached the repeated read address at `0x013312`. NACK reached SPIC at `0x00FD24`. |
| RTC repeated read address `0xDF` | ACK and NACK on both sparse internal EEPROM profiles | ACK requested the first byte at `0x013312`. NACK reached SPIC at `0x00FD24`. |
| PORTF during the foreground delay | 303 additional reads on the low schedule and 301 on the high schedule | `0x0079C5` at 104,957,792 and 104,957,791 clocks |

Each stage passed 611 Node regressions, four Python comparisons, and the synthetic export test. The strict, erased, and timed resets each reproduced their reference twice per stage. [Verification record](reset-runs.json) · [RTC offset and read-address outcomes](MINIMAL-EEPROM-RESET-RESULTS.md)

## Cold starts following the serial retry loop

The two synthetic input schedules use ADC calibration bytes `0x5A/0x03`, PE2 high, the previously exercised RTC and SPI responses, and no incoming USARTF0 character. After ten retries the firmware samples PORTF in the interrupt handler at word PC `0x0079C5`. The foreground can keep executing between these samples.

At the first subsequent PORTF stop, the low schedule inspected PF7 and the high schedule inspected PF5. All 64 electrically consistent port values were tried on each history. The firmware's mask reduced these to two outcomes per history. Fresh boots reached the next sample at 87,442,780 and 87,507,293 emulator clocks, respectively. Each boot had completed 258,400 SPIC reads.

On two continued schedules, PORTF returned `0x08` or `0xFE` at each of 240 further reads. Independent boots reached 95,184,220 and 95,248,733 clocks. Both had state 0 at SRAM `0x3221`, mode 0 at `0x4577`, and language 0 at `0x20E7`. Neither boot had executed the title-copy checkpoint. Each stage passed all 611 Node tests, four firmware comparisons and the export test. The strict, erased and timed resets each ran twice per stage.

Subsequent reset runs reached the PORTF input at word PC `0x0079C5` after 104,957,792 clocks on the low schedule and 104,957,791 on the high schedule. Native continuations observed the EEPROM record routine return at 111,986,672 and 112,028,942 clocks. Each then transmitted ten `0x1C` bytes and reached SPIC transfer 258,401 at `0x00FD24` after 225,094,823 and 226,056,941 clocks, respectively. Continuing the low schedule with symbolic SPI replies produced the complete serial command `at+rsi_mac?` followed by CR and LF.

The low-schedule continuation reached 306,841,925 clocks at word PC `0x013499` before the run window closed. Its symbolic SPIC replies and earlier synthetic inputs describe this particular execution. The corresponding checkpoint has no independent cold-reset verification at that clock.

## Firmware decisions and title copy

The startup caller at word PC `0x007FB2` can call the dispatcher at `0x00D5B3`. We executed its direct comparison path on the released firmware. With the mode word at SRAM `0x4577` set to zero, exactly two of the 65,536 state words at `0x3221` reached `0x00D87C` directly. These states were 0 and 1. For each, a second sweep of all 65,536 mode words found that modes 2, 3, and 4 led to other handlers. These tests stopped on the first exit from the direct comparison path. Other handlers may enter the menu later.

The menu branch calls a drawing helper at `0x00D87E` and the title routine at `0x00D880`. Inside the title routine, word PC `0x010EA6` selects a flash string using the language word at SRAM `0x20E7`. The call at `0x010EB2` copies the string to SRAM. We checked each data write, the two adjacent guard bytes, and the return PC against the original firmware.

| Language word | Flash byte address | Text in SRAM at `0x460F` | Bytes including terminator |
| ---: | --- | --- | ---: |
| 0 | `0xD7C3` | Hauptmenü | 10 |
| 1 | `0xD7B9` | Main menu | 10 |
| 2 | `0xD7B0` | Sommaire | 9 |
| 3 | `0xD7A1` | Menú principal | 15 |

The following commands reproduce the isolated experiments with a local copy of the original Intel HEX file. The verifier checks the firmware SHA-256 before running. [Main-menu verifier](../../verification/menu/verify-main-menu.mjs)

```powershell
node verification/menu/verify-main-menu.mjs .\BrewControl-1-1-27.hex dispatch
node verification/menu/verify-main-menu.mjs .\BrewControl-1-1-27.hex title
```

## The next serial handshake

After the EEPROM record routine returns, the foreground calls the helper at `0x00E268`. Its first outbound byte is `0x1C`. We ran the firmware's receive decision at `0x00E1C7` over all 65,536 reader status words with a test payload of `0x55`, and over all 256 payloads with status 1. Only status 1 reads the payload byte. Value `0x55` selects the echo path, which passes `0x55` to transmit routine `0x013390`. The other 255 values select the retry delay. We also checked the counter transition on all ten attempts.

Seven `0x1C` transmissions on each of the two native schedules carried the no-receive case to 179,952,991 clocks. The subsequent foreground delay beginning at `0x007E92` can also be tested independently. It executes 3,199,999 decrement-and-branch iterations in 16,000,000 core clocks with interrupts unscheduled. On a full boot the timer interrupts add elapsed time.

After the delay, the firmware zeroes the queue indices at `0x4181` and `0x4183` and the poll counter at `0x418D`. We followed the queue comparison at `0x0133D8` with 196,624 index pairs, including differences in each of the 16 bits. Equal indices take the empty-queue path. With the indices kept equal, the counter returns to the request 29 times and exits at `0x007ECC` on poll 30. Unequal indices select the parser. A second check of all 256 possible parser flag bytes at `0x2BC1` showed that any nonzero flag exits the loop early. The count test ran the comparison and increment code between calls, so it does not measure the duration of the full polling loop.

On both SRAM snapshots, the first request queued the ASCII command `at+rsi_mac?` followed by CR and LF, with 34 SPIC display transfers. Its four runs with zero and `0xFF` replies followed the same instruction path and returned after 6,751 core clocks. The following 500-count wait took 16,008,533 core clocks with an empty receive queue. We also tried each possible last byte at four positions of the 2,048-byte receive ring. Only LF (`0x0A`) selected the completed-line path, including at ring wraparound. These measurements use unscheduled interrupts and observe the software transmit queue.

## Data read after the 30 unanswered requests

A separate experiment entered the foreground at `0x007E9B` on each SRAM snapshot. It followed all 30 requests with an empty receive queue. For this experiment only, identical repetitions of the two-instruction CPU wait reused their measured register, flag, instruction and clock changes. The complete 500-count wait matched an instruction-by-instruction execution. Both paths issued the next RTC write address at `0x0132B2` after 480,470,546 relative clocks.

We restored the idle TWIE state against its hash from the reset path and enabled the TWIE interrupt for the transfer. The firmware addressed I²C device `0x6F` and requested two blocks. The first covered four bytes at offsets `0x20–0x23`. The second covered 50 bytes at `0x24–0x55`. For each position of the first block, all 256 byte values were tested on both paths with preceding bytes set to zero, giving 2,048 single-byte cases. The next I²C request agreed for every value. Complete transfers also ran with all-zero, all-`0xFF`, and increasing data. Two address NACKs exercised a fourth return path.

Those 54 bytes belong to the MCP79412’s battery-backed SRAM at `0x6F`. An EEPROM capture at `0x57` covers another address space. For the complete controller data, a readout can include both. The data sheet shows these regions in Figure 5-1. [Microchip MCP7941X data sheet, pp. 11–12](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=11)

The all-zero and increasing RTC profiles subsequently read 16 bytes from the **ATxmega’s internal EEPROM** at offsets `0x0060–0x006F`. The all-`0xFF` RTC profile returned without reading those bytes. When the internal image was left unknown, the first missing byte stopped the two affected profiles at word PC `0x014D5A`. Reapplying the 64 recorded internal EEPROM writes to the starting image reproduced the full 4,096-byte digest and validity mask for both synthetic boot paths. All four RTC profiles then returned to `0x007EF1`.

```powershell
node verification/menu/verify-main-menu.mjs .\BrewControl-1-1-27.hex serial-reply
node verification/menu/verify-main-menu.mjs .\BrewControl-1-1-27.hex startup-delay
node verification/menu/verify-main-menu.mjs .\BrewControl-1-1-27.hex startup-poll
node verification/menu/verify-main-menu.mjs .\BrewControl-1-1-27.hex receive-timeout
```

## ADC sampling after the RTC reads

In an isolated continuation of the post-RTC foreground, the firmware consumed an ADCA sample at `0x0108AE`. On each of the two histories all 4,096 ADC codes at divider phase zero reached another conversion at `0x01089E`. Sweeping all 256 phases at ADC code zero produced five timing groups per history. The low history at code zero and the high history at maximum code later encountered instruction `BLD R25,7` at `0x0149FC`. A separate CPU implementation candidate executed it and both histories then reached opcode `0x9468` at `0x014991`. These observations locate two CPU instructions on an isolated route. Their clock counts do not measure a full boot time.

The BLD candidate was subsequently integrated into the emulator. The strict, erased, and timed resets each reproduced the reference twice. All 612 Node tests passed, including 131,072 BLD cases covering every destination register, bit position, incoming register byte, and transfer bit. Four Python comparisons and the synthetic export test also passed. The first BLD retired at relative clock 486,163,095 on the low history and 486,156,927 on the high history. [BLD regression](../../tests/bld.test.mjs)

## From SET to the DAC status read

Both post-RTC histories reached the following three instructions in order. The low history used ADC code 0 and zero SPI replies. The high history used ADC code 4095 and `0xFF` SPI replies. The clocks below start at entry to the isolated serial-request loop. Each continuation reproduced the preceding stop's registers, SRAM, instruction-route hash, and SPI wire hash.

| Word PC | Firmware action | Next stop | Relative stop clock, low / high |
| --- | --- | --- | ---: |
| `0x014991` | `SET` changed SREG from `0x82` to `0xC2` in one clock. | `0x01074B` | 486,163,884 / 486,157,716 |
| `0x01074B` | Four stores wrote zero to both bytes of `TCD0.CCCBUF` and `TCD0.CCDBUF`. Both valid flags were set. | `0x010753` | 486,163,892 / 486,157,724 |
| `0x010753` | Two stores wrote zero to `TCD1.CCABUF`. The timers subsequently transferred all three pending words to their active compare registers. | `0x008052` | 486,166,845 / 486,160,677 |

For the two timers, fresh reset-vector runs reproduced 49 checkpoints on each history and matched the archived CPU, SRAM, TWI, and SPI results at clocks 95,184,220 and 95,248,733. Restoring each timer's counter, compare buffers, valid flags, and CPU TEMP at that clock preserves its prescaler phase throughout the isolated foreground. Each active compare word that the firmware replaced held `0x0EFF`. TCD1 channel B held `0x0CFF` on both histories through the DAC stop. [Timer restoration](../../verification/menu/foreground-timer.mjs) · [TCD0 regression](../../tests/foreground-tcd0.test.mjs) · [TCD1 regression](../../tests/foreground-tcd1.test.mjs)

The SET, TCD0, and TCD1 stages passed 613, 614, and 615 Node tests, respectively. Each stage also passed four Python comparisons and the synthetic export test, matched 11 historical traces, and verified 16 original input files. Including BLD, all 24 standard reset executions matched their references. The separate direct peripheral LDS timing probe still measures one emulator clock against two documented clocks. [Verification record](reset-runs.json) · [SET regression](../../tests/set.test.mjs)

At `0x008052`, instruction `LDD R18,Z+5` reads `DACB.STATUS` at data address `0x0325`. Both histories have `Z = 0x0320` and pass channel zero. The following instructions select bit 0 (`CH0DRE`), which indicates whether channel 0 can accept new data. The status read was the stopping point for this earlier experiment, before the main-menu dispatch at `0x007FB2` and title copy at `0x010EB4`. [XMEGA A manual, section 26.10.6](https://ww1.microchip.com/downloads/en/DeviceDoc/doc8077.pdf)

### DAC writes with the measured identifier

The measured identifier first reached all eight expected SRAM locations on both reset histories. The foreground then completed three DAC stages. It read status `0x01` at `0x008052`, staged the low byte `0x2E` at `0x00804E`, and committed the high byte `0x08` at `0x00804F`. Both histories issued the same 7,755 channel-zero samples, from `0x082E` to `0x0800`. The next RTC address attempt at `0x0132B2` occurred at relative clocks 509,162,070 and 509,453,427. The three stages passed 616, 617, and 619 Node tests respectively, four Python comparisons and one export test per stage, and 18 standard reset executions in total. [Status regression](../../tests/dacb-status.test.mjs) · [Low-byte regression](../../tests/dacb-ch0-data-low.test.mjs) · [High-byte regression](../../tests/dacb-ch0-data-high.test.mjs)

On the captured-date reset path, the firmware also wrote zero to `TCD0.CTRLC` with the timer stopped at `0x01355A`. The low-input run then reached `USARTD0.CTRLA` at `0x013513` after 4,739,622 clocks. A previous PWM interval left the previous compare output unknown until the stopped write established zero. The original two-history stage check expected the previous output to be zero, so it has no completed stage receipt. The synthetic regression exercises the unknown-to-known transition. [Stopped-timer regression](../../tests/tcd0-ctrlc.test.mjs)

## Drawing the menu branch from the two snapshots

An isolated call to the menu branch at `0x00D87C` used the SRAM, GPIO latches and idle SPIC state captured at the two 95-million-clock stops. The diagnostic used German and left interrupts unscheduled. With an unknown MISO byte it stopped at SPIC.DATA, word PC `0x00FD24`, after transmitting the first `0x00`.

With zero replies, both snapshots ran through the drawing helper, copied “Hauptmenü” at `0x010EB4` and returned to `0x00D882` after 196,190 outgoing SPIC bytes. Repeating with `0xFF` replies reproduced each program-counter trace and MOSI stream. The register and SRAM dataflow check tracked every received byte through this return. The MOSI digest was `b776d3d67b31f7da81014e8f7b4386e2ac6152a7bfe50067bb1b157ba5626305`.

The high-schedule capture contains 31 drawing windows and 65,164 transmitted grayscale pixels. Replaying the firmware's window addresses and pixel triplets recovers the words **Hauptmenü** and **Speidels Braumeister**. The logical image spans 320 × 188, with 55,468 distinct painted positions. Unwritten positions are transparent. This image covers the isolated branch through its return. The continuous reset experiment above follows the later screen writes. Direct observation of the physical panel remains open. [Display-write decoder](../../verification/menu/decode-display-writes.py)

To reproduce the image, point the capture program at the local firmware and the common prefix for the native evidence, cold-reset receipt, SRAM snapshot, and peripheral snapshot. The program verifies the hashes of these inputs and follows each SPIC read with the emulator's register dataflow checker. The decoder uses the captured PORTC control bits, outgoing bytes, and window-setting calls. The decoded RGBA pixels have SHA-256 `5767d3b46c41ee8ba23d8fcddaecd4842af109804063744d737b4dbee9170fed`. Both programs use their language's standard library. [Firmware capture program](../../verification/menu/capture-display.mjs)

```powershell
$snapshot = 'private/spic-after-rtc-repeat/post-rtc-usart-portf-menu'
node verification/menu/capture-display.mjs .\BrewControl-1-1-27.hex $snapshot high zero .\menu
python verification/menu/decode-display-writes.py .\menu-wire.bin.gz .\menu-operations.json .\menu.png
node verification/menu/capture-display.mjs .\BrewControl-1-1-27.hex $snapshot high zero .\request startup-request
```
