# From brew start to the completion screen

BrewControl 1.1.27 ran from reset through recipe selection, the water confirmation, pump priming, and the first heating screen. On a synthetic 90.0 °C input with a 95 °C recipe, the firmware set bit 0 of PORTD at word PC `0x0111C6`. The output latch changed from `0xA0` to `0xA1` at emulator clock 973,305,769. This is a software output request. Connecting it to a particular load on the board would require a hardware measurement.

On a separate 73.0 °C test profile the firmware completed five timed rests and displayed “Start Hopfenkochen?” at clock 1,341,794,491. Eight button presses went through the original debounce and dispatch path. The reconstructed display contains 4,048,586 SPI transfers from power-on. The recipe and PE2 clock for this sensitivity test were synthetic.

A second continuous boot used a shorter recipe and a ninth button press. The original firmware drew “Brauvorgang beendet” at clock 1,190,028,590. This run used zero-minute mash rests, a one-minute boil at a synthetic 67 °C target, and a constant 73.0 °C input.

The gallery includes the recipe and water prompts, pump priming, heating, all five mash rests, hop boiling, and completion. It also shows how different test inputs changed the panel. [Browse the brewing screens](brew-screens/README.md)

## What appeared on the display

The test supplied three PF key pulses after the fifth return from the German main menu. Each pulse passed through the original debounce interrupt, the foreground key reader, and the dispatcher. The panel decoder reconstructed each 320 × 240 image from the SPIC stream and two PORTC signals. Clipping and wrapping the uniform full-screen overflow produced identical pixels at each checkpoint.

| Input or event | State on return | Emulator clocks | Display or output |
| --- | ---: | ---: | --- |
| Main menu, fifth return | 101 | 862,935,269 | Hauptmenü |
| PF6 | 2015 | 879,618,758 | “Testrezept 95C” selected, “Testrezept 72C” on the next row |
| PF7 | 2030 | 913,386,158 | “Wasser eingefüllt?” and “Braustart jetzt” |
| PF7 | 2300 | 934,796,078 | “Pumpe wird entlüftet” |
| Temperature check | 2400 | 960,214,190 | Firmware selects the heating phase |
| Heating screen | 2410 | 973,305,564 | “Testrezept 95C - Aufheizen”, target 95 °C, reading 90.0 °C |
| First PD0 rising transition | 2410 | 973,305,769 | Write of `0x01` to `PORTD.OUTSET`, data address `0x0665`, with PD0 configured as an output |

Two other boots reached the water prompt using erased recipe parameters. Their working target was −1.0 °C and their sensor reading was the sentinel +999.5 °C. With no subsequent key pulse, both were still in state 2030 at clock 1,072,799,100. An initial RTC SRAM selector of 2 restored the name “Testprogramm ZX” during boot in one of these runs. The brew selection opened with its cursor at zero. Confirming that first row selected slot zero and displayed “Automatik1”.

The selection screen reads its slot count at internal EEPROM offset `0x0002`. Next and previous wrapped at the ends for each valid count from one through ten. On the water screen the delay buttons add or subtract 1,800 ticks. Starting at zero, the half-hour steps go up to 16 hours. The firmware comparisons also covered all 65,536 possible incoming delay words, including values outside that grid.

## Internal EEPROM and temperature conversion

The recipe name occupies 16 bytes at internal EEPROM offset `0x0060 + 16 × slot`. The brewing parameters occupy 38 bytes at `0x0200 + 38 × slot`. The original validator at word PC `0x010A84` accepted exactly slots 0 through 9 across all 65,536 input words. The brew-start copy at `0x00BE5A` writes the selected parameters to SRAM starting at `0x34BF`. Multiplying its first word by ten gives the working target at `0x321B` in tenths of a degree. As a result, an erased first word produces `0xFFF6`.

The duration calculation starts with recipe word at byte offset 24 plus ten, minus the signed temperature divided by ten toward zero. It adds the duration words at byte offsets 2, 6, 10, 14, 18, and 22. The resulting 16-bit accumulator is at `0x323E`.

The internal EEPROM format marker at offset `0x000C` matters when selecting the second recipe. With `0xAA`, the startup code keeps the 38-byte records. With the erased marker `0xFF`, it reads 32 bytes per legacy slot, appends six zeros, writes 38 bytes at the new stride, and finally writes `0xAA`. For a slot count of two the copy order was indices 2 and 1. The test compared all 4,096 persistent bytes after the original read, write, and busy-wait instructions for three input layouts and slot counts 0, 1, 2, 9, and 10. [Earlier erased-EEPROM trace](../MUL-RESULTS.md)

The baseline test image intentionally preserves the original experiment's combination of two 38-byte records and an erased marker. In a separate continuous boot PF5 moved the cursor to slot one. Its name “Testrezept 72C” survived, but startup had moved the original target six bytes into that slot. Its first word, working target, and water-screen target were all zero. The same test with either properly packed 32-byte records or a marked 38-byte layout preserved the 72 °C target in the migration verifier. These tests use generated EEPROM data.

At startup the firmware copies 17 eight-byte calibration rows from internal EEPROM offsets `0x0100–0x0187` into SRAM at `0x3288`. All 4,096 ADC codes returned +999.5 °C on an erased table. On the synthetic linear table, code 1128 produced 20.0 °C, 1988 produced 63.0 °C, and 2528 produced 90.0 °C. The table and recipes used here are reproducible test inputs. The owner's capture supplies the eight MCP79412 identifier bytes at a separate I²C address. Each continuous run matched all 88 captured bus events across four transactions and verified the eight bytes in SRAM. [Capture methodology](../hardware/README.md#measured-power-on-read)

The positive readings exposed an unimplemented instruction in the temperature formatter. At word PC `0x00FD7D`, opcode `0x9389` stores a space from R24 at the current Y address and increments Y. Both the execution core and diagnostic decoder now support `ST Y+`. The test covers every byte in each of the 30 defined source registers, both undefined source overlaps, a rejected bus write and retry, and the SREG wait. Executing the entire formatter also checked the resulting output bytes for all 65,536 input words. [Microchip instruction description](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-67A81A48-A5CC-4B89-BDA3-305DCD84F4E1.html) · [AVRxm timing](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-E5212CAB-763A-4A75-9FFB-FFCA5929F9F2.html) · [Instruction tests](../../tests/st-y-postincrement.test.mjs)

## Why temperature changes the path

Confirming the water prompt loads five priming repetitions. In Celsius mode, a reading at or above 88.0 °C takes the short path to state 2400. Below that threshold, state 2300 runs pump mode 2 until five process ticks have elapsed. State 2310 then uses pump mode 0 for five ticks. After the fifth repetition the firmware enters state 2400 with pump mode 1. The dispatcher was exercised at every elapsed word in both phases and at every signed temperature word for both unit markers. Marker `0xAA` uses the threshold 190.0 in its display units.

The process tick comes from PORTE interrupt 0, vector word `0x000056`, handler `0x0078F2`. Repeated dispatcher returns with PE2 held high leave the elapsed count unchanged. In a separate test, the PMIC delivered each interrupt and the original code updated the count. At 20.0 °C, 50 such ticks completed the five priming repetitions. At 90.0 °C, the short path needed none. Real PE2 edge timing during brewing remains unmeasured.

A second continuous boot used a 63 °C recipe and a constant reading of 20.0 °C. The regular cold runner and the instrumented runner agreed through the water confirmation at clock 934,796,151, including the debounce and foreground clock for each button, the instruction count, all 1,173,582 display transfers, and four decoded screens. The instrumented runner then supplied a 64-clock PE2 low pulse once per 1,000,000 clocks. This accelerated schedule exercised the full pump sequence. Both runners started with PE2 high.

| Accepted PE2 interrupts since water confirmation | Return state | Observed event |
| ---: | ---: | --- |
| 0 | 2300 | Water confirmed, priming begins |
| 5, 15, 25, 35, 45 | 2310 | Each pump-on interval ends |
| 10, 20, 30, 40 | 2300 | Next repetition begins |
| 50 | 2400 | Fifth pump-off interval ends at clock 984,797,025 |
| 62 | 2410 | Heating screen drawn with target 63 °C and reading 20.0 °C |

Two clocks after reaching the PD0 set instruction, the output latch changed from `0xE0` to `0xE1` at clock 997,500,720. PD6, the output driven by the pump-control routine, was high at that point. On this run its earlier set and clear instructions used a mask of `0x40`. Twelve more interrupts arrived while the firmware drew the heating screen after completing the 50-tick sequence. Physical pump or heater operation was outside the measurement.

With a 63 °C target, the enabled regulator set PD0 at readings from −30.0 through 62.5 °C, held the previous output at 62.6 through 62.9 °C, and cleared it at 63.0 °C and above. Values below −30.0 °C entered the alarm routine. These checks cover all signed readings with both initial latch levels, an inactive interlock, and an eligible switching time. A zero last-off timestamp allows the initial request immediately. After a recorded switch-off at a nonzero tick, the tested normal mode allowed a restart on the eleventh subsequent tick.

The foreground averages 32 raw sensor readings in a ring starting at SRAM `0x30AA`. For a valid previous mean, a new reading more than 25 ADC counts away is first averaged with that mean. In Celsius mode the later display calculation retains its previous value inside a ±0.3 °C band and quantizes a changed value to 0.5 °C steps. With one synthetic falling PE2 edge per 32,000,000 clocks, a step at the input from code 2528 to 2628 produced readings of 90.0, 90.5, and 91.0 °C before that observation ended. The mash-in target in this run was 95 °C.

At the “Einmaischen” prompt, the confirm button also checks bit 0 of SRAM `0x2BD7`, which the pump controller can set at high temperatures. With that bit set the key handler at `0x00D948` writes `0x04` to the status byte, keeps the pending action, and requests a redraw of the same group. The 90.0 °C second-slot run took that branch at the first confirm press, rewrote state 2501 and returned to 2510. A separate instruction test covered every status byte at five confirm screens, with and without a pause.

## Five rests and the boil prompt

The 73.0 °C profile used ADC code 2188, a 72 °C mash-in target, and five one-minute rests at 63, 64, 65, 66, and 67 °C. After confirmation of the water prompt the test supplied a 64-clock PE2 low pulse once per 500,000 emulator clocks. The PMIC accepted 813 interrupts before the final screen. Their spacing is an accelerated test input. The original process counter and display code ran at every stage.

| Returned state | German display or observed action |
| ---: | --- |
| 2510 | “72.0°C erreicht” |
| 2610 | “Malz einfüllen!” |
| 2705 | “Malz eingefüllt?” |
| 2820 | Each of the five numbered rest screens displayed its own target and one-minute hold |
| 2910 | “Rastende erreicht” |
| 2930 | “Malzrohr entnehmen!” |
| 2960 | “Start Hopfenkochen?” |

State 2710 loads the first rest's temperature and duration. State 2810 starts the hold when the signed reading meets its target. State 2820 compares the 16-bit elapsed count against the duration as unsigned quantities. When state 2850 returned at the end of each hold, the recorded counts were 62, 63, 63, 63, and 95 against a target of 60 ticks. These readings were taken at dispatcher returns, which can occur after display writes. The firmware advanced through all five indices and then selected state 2900. The independent instruction checks included zero-duration and zero-target skips, arithmetic rollover, all possible elapsed words, and the end of the fifth rest.

At the boil prompt the confirm key points to state 3000. Replaying the original key handler on a saved SRAM image from state 2960 selected that destination. The firmware multiplied the recipe word at byte offset 22 by 60 for the duration and the word at offset 24 by 10 for the temperature setpoint. For this recipe it loaded 3,600 ticks and 67.0 °C, cleared the elapsed count, and set the next confirmation destination to 3040. A separate set of 589,824 instruction-level cases checked the setup and the subsequent temperature decision.

## One-minute boil and completion screen

The short recipe kept the 72 °C mash-in target and set all five mash-rest durations to zero. The firmware visited all five rest indices and skipped the timed holds. The ninth press confirmed “Start Hopfenkochen?”. It used the same original debounce and foreground key path as the previous eight presses. The synthetic PE2 schedule supplied one pulse per 500,000 clocks after the water confirmation, and the PMIC accepted 511 interrupts. The measured MCP79412 identifier matched SRAM on this run as well.

| Returned state | Emulator clocks | Display observed in the SPI stream |
| ---: | ---: | --- |
| 2960 | 1,095,241,358 | “Start Hopfenkochen?” |
| 3010 | 1,122,704,414 | “Hopfen kochen”, 67 °C target, 73.0 °C reading, one-minute duration |
| 3070 | 1,141,080,318 | “Deckel entfernen”, elapsed time 0:07 |
| 3400 | 1,167,175,865 | “Deckel entfernen”, elapsed time 1:04 |
| 3450 | 1,190,028,590 | “Brauvorgang beendet” |

![The 320 × 240 display shows “Brauvorgang beendet” (brewing complete), with a check mark in the lower right.](brew-screens/one-minute-boil/brew-complete.png)

The image comes from the first return in state 3450, after 2,843,691 SPI transfers. Replaying the display stream through that transfer reproduced the published PNG byte for byte with both the clip and wrap settings.

The capture ended at clock 1,190,578,697 after 2,845,271 SPI transfers. Both decoder modes produced identical pixels at all five checkpoints. The firmware reached the final screen without additional user input after the ninth press. This is a timed software sequence with generated temperatures and recipe data.

The final screen's SRAM snapshot contains 3500 as the destination for its confirm key. An isolated replay of the original handler on that snapshot took 25 instructions to select state 3500 and clear the pending confirmation. The last display verified in the continuous run is state 3450.

Another 131,108 instruction-level cases covered the signed setpoint comparison at word PC `0x00D10E` for every temperature word and the separate elapsed-time test for warning state 3011, including 16-bit rollover. The 67 °C and 100 °C setpoints each selected the next phase when the signed reading equaled or exceeded the target.

## Verification

The ten stages covered 3,121,660 firmware cases. Across those stages, 6,493 Node test executions, 40 Python firmware comparisons, and 10 export checks passed. Each stage also ran the strict, erased, and timed reset scenarios twice. All 60 reset runs matched their references.

## Reproduce the runs

The input file below creates two named recipes and a linear calibration table. The first recipe takes its setpoint from the command line. The default `unmarked38` layout reproduces the published clocks. A final `current38` argument creates records with the current format marker, and `legacy32` creates records with the legacy stride for a migration test. The cold runner needs the owner's local firmware and decoded capture. The default unpressed PF pins stay low and PE2 stays high. The previous report describes the oscillator, bus, and USART timing used in this profile. [Startup profile](MAIN-MENU-STARTUP-RESULTS.md#continuous-reset-with-captured-mcp79412-reads)

```powershell
node verification/menu/brew-test-eeprom.mjs private/test-95.bin 95
node verification/menu/capture-cold-menu.mjs .\BrewControl-1-1-27.hex private/captured-profile.json private/brew-95 PF6,PF7,PF7 --eeprom private/test-95.bin --adc-code 2528 --until-heat-request
python verification/menu/decode-power-on-display.py private/brew-95/power-on-spic.gz private/brew-95/heating.png --power-on clip
```

Isolated checks require only the original firmware. Each checks its SHA-256 before execution. [Brew-start verifier](../../verification/menu/verify-brew-start.mjs)

```powershell
foreach ($case in 'recipe-record','recipe-migration','recipe-target','recipe-timing','brew-selection','temperature-table','temperature-filter','temperature-text','pump-priming','pump-output','pump-confirm','brew-clock','heat-request','mash-threshold','mash-rest','mash-advance','boil-setup','boil-heating-decision') {
    node verification/menu/verify-brew-start.mjs .\BrewControl-1-1-27.hex $case
    if ($LASTEXITCODE -ne 0) { throw "Verification failed for $case" }
}
```
