# Following startup to the main menu

BrewControl 1.1.27 drew the German menu title and product name in an isolated replay from two saved startup states. The last fully checked cold starts reached the foreground before the title copy. At word PC `0x010EB4`, the SRAM buffer at data address `0x460F` holds the localized title and its terminating zero. The display-write experiment below follows the firmware through the drawing routine's return.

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

The candidate passed the standalone BLD instruction test and the Node regression cases, including reruns of tests that initially lacked a temporary directory. At the end of the window it had reproduced the strict reset twice and the erased and timed resets once each. One repeat of each of those latter two controls was still open.

## Drawing the menu branch from the two snapshots

An isolated call to the menu branch at `0x00D87C` used the SRAM, GPIO latches and idle SPIC state captured at the two 95-million-clock stops. The diagnostic used German and left interrupts unscheduled. With an unknown MISO byte it stopped at SPIC.DATA, word PC `0x00FD24`, after transmitting the first `0x00`.

With zero replies, both snapshots ran through the drawing helper, copied “Hauptmenü” at `0x010EB4` and returned to `0x00D882` after 196,190 outgoing SPIC bytes. Repeating with `0xFF` replies reproduced each program-counter trace and MOSI stream. The register and SRAM dataflow check tracked every received byte through this return. The MOSI digest was `b776d3d67b31f7da81014e8f7b4386e2ac6152a7bfe50067bb1b157ba5626305`.

The high-schedule capture contains 31 drawing windows and 65,164 transmitted grayscale pixels. Replaying the firmware's window addresses and pixel triplets recovers the words **Hauptmenü** and **Speidels Braumeister**. The logical image spans 320 × 188, with 55,468 distinct painted positions. Unwritten positions are transparent. This image covers the isolated branch through its return. The physical panel and a complete cold boot into an interactive menu still need independent observation. [Display-write decoder](../../verification/menu/decode-display-writes.py)

To reproduce the image, point the capture program at the local firmware and the common prefix for the native evidence, cold-reset receipt, SRAM snapshot, and peripheral snapshot. The program verifies the hashes of these inputs and follows each SPIC read with the emulator's register dataflow checker. The decoder uses the captured PORTC control bits, outgoing bytes, and window-setting calls. The decoded RGBA pixels have SHA-256 `5767d3b46c41ee8ba23d8fcddaecd4842af109804063744d737b4dbee9170fed`. Both programs use their language's standard library. [Firmware capture program](../../verification/menu/capture-display.mjs)

```powershell
$snapshot = 'private/spic-after-rtc-repeat/post-rtc-usart-portf-menu'
node verification/menu/capture-display.mjs .\BrewControl-1-1-27.hex $snapshot high zero .\menu
python verification/menu/decode-display-writes.py .\menu-wire.bin.gz .\menu-operations.json .\menu.png
node verification/menu/capture-display.mjs .\BrewControl-1-1-27.hex $snapshot high zero .\request startup-request
```
