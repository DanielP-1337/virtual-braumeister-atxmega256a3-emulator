# Virtual Braumeister ATxmega256A3 Emulator

A JavaScript emulator for the ATxmega256A3. The same AVR interpreter runs the timer board, the legacy Braumeister 20 L controller, the ATxmega256A3U-based Xproto Oscilloscope Watch, and a virtual camera inspection board. It executes firmware from the reset vector in the browser and in Node.js.

## Browser demo

The demo starts with a freely licensed AVR program. At the 2 MHz reset clock, TCC0 counts through 15,624 with a divide-by-64 prescaler. Its low-level overflow interrupt toggles the active-high LED on PC0 every 500 ms of simulated time. The scope records the GPIO transitions. Slower hosts can take longer to execute the same number of clocks. [Open XMEGA Labor on GitHub Pages](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/) · [MIT firmware source](examples/timer-blink/blink.S) · [Assembled Intel HEX](examples/timer-blink/blink.hex)

Select **HEX-Datei öffnen** to load your own ATxmega256A3 flash image (Intel HEX, up to 4 MiB of text). The image starts paused at the reset vector. Select **Starten** to run, **Einzelschritt** to advance one instruction or take a pending interrupt, and **Reset** to restart the loaded image. An unsupported instruction or register access stops execution with its word PC and diagnostic. File selection and execution work offline once the demo has loaded. Closing or reloading the tab discards the local image.

The timer board provides GPIO, TCC0, USARTD0 and the interrupt controller. The optional brewing board adds the 320 × 240 display, four softkeys and the controller's peripheral wiring. The ATxmega interpreter and the timer board have no dependency on the brewing board. [Open the Braumeister control panel](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/?board=braumeister)

### KNX Virtual Lab v0.6

[Open the KNX start page](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html) or use `/knx.html` on the local demo server. The first two modes work offline once the page and the demo images have loaded.

- [Einzelplatz-Labor](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html#labor) connects up to 32 independent AVR buttons, actuators and temperature sensors in one tab. Configure addresses, save projects as JSON and export filtered DPT 1.001 and 9.001 telegrams as CSV. [Firmware and model limits](examples/knx/README.md)
- [Entwicklermodus](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html#entwickler) runs a demo or a local Intel HEX image without a session code. Start, pause, reset or step the CPU and inspect registers, SRAM, GPIO and USARTD0. Files stay in the tab.
- [Netzwerk-Labor](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html#netzwerk) pairs a notebook actuator (1.1.2) with a phone button (1.1.1) via WebRTC in the same private WLAN. One scan uses encrypted signaling via the public EMQX test broker. Two scans exchange connection details without a broker. The optional [PowerShell launcher](scripts/knx/Start-KNX-Lab.ps1) still supports up to 32 LAN devices. [German setup, privacy and limitations](examples/knx/NETZWERK.md)

### Virtual mvBlueFOX camera

[Open the virtual mvBlueFOX camera on GitHub Pages](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/?board=bluefox) or choose **mvBlueFOX · Virtuelle Kamera** under **Platinenmodell**. To run locally, start `node scripts/serve-pages.mjs` and add `?board=bluefox` to the local URL.

The bundled ATxmega256A3 firmware triggers a virtual inspection every 100 ms. Move **Bohrungsversatz** from 0 to 96 px to move the bore out of the measurement field. The firmware reads an 8-bit grey value and changes PD0 from pass to reject. Uncheck **Verbunden** to exercise the 50 ms timeout on PD1.

The browser can replay up to 16 local PNG or JPEG files and simulate mono or GRBG acquisition, bilinear colour reconstruction and digital 2×2 averaging. A virtual host handles the images. The board presents a GPIO interface to firmware and does not enumerate as a USB device or implement the Balluff SDK. The timing example uses published CCD220 parameters. The exact camera model and real host latency remain unverified. Run `node examples/bluefox/run.mjs` for a headless check. [German instructions and signal definitions](examples/bluefox/README.de.md) · [Camera model](boards/bluefox/camera.mjs) · [MIT firmware](examples/bluefox/inspect.S)

For a separate **USB/IP camera test**, run `node examples/bluefox/usb.mjs --self-test --save` with Node.js 24. A local host enumerates a simulated USB 2.0 high-speed device over TCP, reads four frames through bulk IN and verifies the AVR results. The lab protocol uses the shared private test ID `1209:0001`. Operating-system attachment requires a USB/IP client. Balluff driver compatibility remains unverified. [Windows instructions, USB protocol and hardware profile capture](examples/bluefox/USB.de.md)

### Xproto Oscilloscope Watch

Select **Xproto Watch · Oszilloskop-Uhr** or open the local preview with `?board=xproto-watch`. The board starts the included firmware and EEPROM image from the reset vector. Press any watch button on the About screen to show the time. Press **KML** (middle left), **KUR** (upper right), then **K1** to open the oscilloscope. [Open the watch in your browser](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/?board=xproto-watch) · [Original Xproto Watch Firmware by Gabotronics](https://github.com/ganzziani/Xproto-Watch-Firmware)

For a Lissajous figure, leave the two simulated sine inputs at **250 Hz / 375 Hz**. From the oscilloscope's initial screen, press **KBR** (bottom right) three times, then **K1** for SCOPE and **K3** for XY MODE. The firmware plots CH1 horizontally and CH2 vertically on the 128 × 128 Sharp LCD. The input selector also offers a 1 kHz sine and a 500 Hz square wave. [XY-mode screen captured in the emulator](docs/results/xproto-watch-xy.png)

To open the protocol analyzer from the initial scope screen, press **KBR**, **K3** (logic), then **K3** (protocol). Select **K1** for I²C, **K2** for UART or **K3** for SPI. For UART and SPI, press **KBR** to confirm the protocol settings. Press **KBR** on the buffer menu to start. The watch displays the digital pin assignments and waits for traffic on the static logic inputs. Press **KML** to return to the live scope.

The browser shows the standard enclosure. KUL, KML and KBL run down the left side, KUR and KBR sit on the right, and K1–K3 run left to right below the display. The case and buttons are drawn in CSS using Gabotronics' photos, front-view diagram and previews of the hardware 1.7 enclosure parts as references. Gabotronics lists the original 3D model under CC BY-NC-SA. [Enclosure photos](https://gabotronics.com/product-info/oscilloscope-watch-pictures.html) · [Watch manual, figure 5](https://gabotronics.com/download/documents/ow-user_manual.pdf#page=8) · [Original enclosure model](https://makerworld.com/en/models/3091298-oscilloscope-watch-enclosure)

The board models the watch-mode RTC, PORTF keys, event timers, EEPROM, and DMA transfers between the ADCs, SRAM and the USARTD0 display interface. The scope has been checked at 500 µs/div (the firmware default) and at 128 µs/div. USB runs with no host attached. Buzzer audio, external logic traffic and the AWG output connector are outside the verified setup. [Board implementation](boards/xproto-watch/board.mjs) · [Firmware boot and acquisition test](tests/xproto-watch.test.mjs)

The bundled images are built from Gabriel Anzziani's GPLv3 firmware, build 4143, commit `bd1ef36efa510e9cc793daab62380305d76b1c87`. The archive contains the corresponding sources and upstream license notices. On Windows with Microchip Studio 7 and AVR-GCC 5.4.0, rebuild from the repository root with the command below. To try your own changes, pass `-SourceDirectory` pointing to your checkout, then select the resulting `watch.hex` and `watch.eep` together under **HEX und EEPROM öffnen**. Loading only a local flash image starts with erased EEPROM. [Upstream revision](https://github.com/ganzziani/Xproto-Watch-Firmware/tree/bd1ef36efa510e9cc793daab62380305d76b1c87) · [Bundled source archive](examples/xproto-watch/source.zip) · [Build script](examples/xproto-watch/Build-Watch.ps1)

```powershell
.\examples\xproto-watch\Build-Watch.ps1
```

### Operating the Braumeister panel

1. Select **Braumeister 20 L · Steuerung** and choose **10 L · kurzes Malzrohr** or **20 L · Standardmalzrohr**. Both use the same 2,000 W heater. Open your local controller HEX and select **Starten**. The firmware starts at the reset vector and draws the LCD over SPI.
2. Select **1×, 2×, 4×, 8× or 16×** at any time. One clock drives firmware execution, the RTC, heat transfer and mash rests. The default is 4×. **Erreichtes Tempo** shows simulated seconds per wall second on the current host. Repaints on BrewControl 1.1.27 appear when the firmware finishes its foreground display pass.
3. Use the four keys below the LCD or press **1–4**. To try the heater, press **2** at the main menu for **Manuell**, then **3** for **Heizung**. To brew, select **3 · Braustart**, choose **Beispielsud** and confirm the water prompt. The firmware handles pump priming, temperature regulation, the prompts to add malt, and timed rests.
4. **Pause** freezes the simulation. Changing the pipe preserves the current temperature and recipe position. **Reset** starts a fresh kettle. The default offline board gets a new simulated EEPROM. With the optional WLAN module the browser retains the virtual device ID and EEPROM across resets and reloads. The example recipe mashes in at 63 °C and includes rests of 30 minutes at 63 °C, 20 minutes at 72 °C and five minutes at 78 °C, followed by a 60-minute boil.

Under **WLAN-Modul**, choose **Virtuelles WLAN** to connect the firmware to the simulated BrewLab network. **Mit HA-Bridge verbinden** uses a notebook relay to exchange the firmware's device polls and replies with a separately configured Braumeister Bridge. The existing HA integration, dashboard card and HBAC select the emulator by its own ID. [Home Assistant and HBAC setup (Deutsch)](docs/HA-BRIDGE.de.md)

To run two controllers on the same Bridge, start one active tab in each of two browser profiles. Check that the panels show different virtual device IDs before sending keys or recipes. [Parallel emulator test and firmware readbacks](docs/results/HA-BRIDGE-PARALLEL-EMULATORS.md)

The simulated water starts at 12 °C. The model integrates the actual PD0 heater output using 4,180 J/(kg·K) for water, 2,000 J/K for the vessel, a 20 °C room and a constant loss coefficient of 7 W/K. Temperature levels off at 100 °C during boiling. These are engineering estimates for a mixed kettle. Continuous heat takes about 20 or 39 simulated minutes from 12 to 63 °C with 10 or 20 L respectively. The board supplies a PA1 ADC sample and a matching generated calibration table in virtual EEPROM. BrewControl filters the samples and draws its own half-degree reading. [Thermal model](boards/braumeister/kettle.mjs) · [Speidel heater specifications](https://www.speidels-braumeister.de/files/braumeister/downloads/service/betriebsanleitung/en/manual-braumeister-10l-20l-50l-en-2017.pdf#page=5) · [Speidel short malt pipe](https://shop.speidels-braumeister.de/en/accessories/brewing-accessories-10-20-50-liter/shortened-malt-pipe-braumeister-20-litre)

The virtual RTC starts at noon and supplies a 1 Hz signal on PE2. The original interrupt handler counts priming and rest seconds. Interactive playback recognizes the local BrewControl 1.1.27 image, batches verified SPI and wait loops, and coalesces redundant foreground polls and released-key timer ticks between events. The instruction counter omits coalesced idle work. Single-step uses the AVR interpreter directly. Other HEX files run on the same board with instruction-level execution. [Board implementation](boards/braumeister/board.mjs) · [Firmware brewing and timer evidence](docs/results/BREW-START-PROCESS-RESULTS.md)

GitHub tests the LCD and keys with a free AVR fixture. To test your own local BrewControl 1.1.27, run the commands below. The browser goes offline before opening the file. The test checks the cold 12 °C framebuffer, menu keys, speed selection and manual heating. Add `--brew` to follow the example recipe into its first timed rest. An optional Pages URL tests the deployment.

```sh
npm ci --prefix verification/browser
node verification/browser/brewcontrol.mjs "/path/to/BrewControl-1-1-27.hex"
```

### Reusing the emulator

For a local preview with Node.js 24.19, run the following command and open the loopback URL it prints. The server stages and serves only the public demo files.

```sh
node scripts/serve-pages.mjs
```

To reuse the board in another JavaScript host, pass an image from the HEX parser to `TimerBoard`. The callback receives the simulated clock count and PC0 drive (`0`, `1` or `null` for high impedance). Each `step()` advances the existing CPU core. [Board implementation](src/timer-board.mjs) · [Intel HEX parser](src/hex.mjs)

```js
import { parseHex } from './src/hex.mjs';
import { TimerBoard } from './src/timer-board.mjs';

const board = new TimerBoard(parseHex(hexText), { onPinChange: (cycle, drive) => console.log(cycle, drive) });
while (board.cpu.cycles < 2_000_000) board.step();
```

To reproduce the included firmware with GNU AVR and avr-libc, run these commands from the repository root. GitHub Actions compares the rebuilt flash bytes with the shipped image and exercises the demo in Chrome before publishing.

```sh
avr-gcc -mmcu=atxmega256a3 -nostdlib -Wl,-e,_start -o blink.elf examples/timer-blink/blink.S
avr-objcopy -j .text -O ihex blink.elf blink.hex
```

Run `node examples/timer-usart-c/run.mjs` to see a standard avr-libc program send a numbered line on USARTD0 every 500 ms. [Build instructions and terminal output (English, US)](examples/timer-usart-c/README.md) · [Bauanleitung und Terminalausgabe (Deutsch, DE)](examples/timer-usart-c/README.de.md)

## Run the tests

Use Node.js 24 and PowerShell 7. From the repository root, run the following commands. The synthetic test suite exercises the emulator using generated programs and test inputs. They run offline with Node's standard library.

```powershell
New-Item -ItemType Directory -Path private -Force | Out-Null
node --test "tests/*.test.mjs"
```

## Current state

BrewControl 1.1.27 sent a POST to a local HTTP bridge, read its HTTP 200 response over the emulated Redpine UART, and accepted the three lines `Start`, `OK`, and `Done`. It opened a new connection and generated its next POST 0.990 seconds later. [Firmware response handling and reset results](docs/results/WIFI-HTTP-RESPONSE.md)

The original firmware completed a short synthetic recipe from reset, drawing **Brauvorgang beendet** after 1,190,028,590 emulator clocks. A separate recipe exercised all five timed mash rests through **Start Hopfenkochen?**. These runs used the controller's measured MCP79412 identifier, synthetic temperatures, and an accelerated process clock. [Brew-start and completion evidence](docs/results/BREW-START-PROCESS-RESULTS.md) · [Brewing screen gallery](docs/results/brew-screens/README.md)

BrewControl 1.1.27 drew **Hauptmenü** from reset. Four emulator runs then opened **Einstellungen**, **Manuell**, **Braustart**, and **Rezept** with individual simulated button presses. Using documented LDS timing, the first menu dispatch returned after 860,278,488 clocks. Its display writes reconstructed all 320 × 240 pixels. The firmware matched four I²C reads from the controller's power-on recording and copied its eight identifier bytes to SRAM. The runs used synthetic inputs for the internal EEPROM, the 54 unmeasured RTC SRAM bytes, and board signals. [Four menu screens and their firmware states](docs/results/MAIN-MENU-STARTUP-RESULTS.md#menu-screens) · [Measured I²C traffic](docs/hardware/README.md#measured-power-on-read)

On the paired-calibration, PE2-high profile, BrewControl reads the eight MCP79412 identifier bytes at `0x57` and the eight bytes of the following RTC read at `0x6F`. Across 32 ADC and GPIO paths the individual sweeps now cover 51 subsequent SPIC replies. The next individual input is the reply to byte 3 of pass 10 on SPIC frame 246,684 at word PC `0x00FD24`. With ADC phase 0 and earlier PF6/PF7 low, fresh PF4 low reaches this stop after **53,773,983 emulator clocks** and PF4 high after **53,774,021**. ADC group 79 still has the preceding identifier STOP pending. A NACK during RTC setup follows the separate error path through `COM R24`. [Post-RTC SPIC repeat verification](docs/results/SPIC-AFTER-RTC-REPEAT-CONTINUATION.md) · [SPIC replies forty-six through forty-eight](docs/results/SPIC-AFTER-RTC-BYTES-46-48-RESULTS.md) · [SPIC replies forty-three through forty-five](docs/results/SPIC-AFTER-RTC-BYTES-43-45-RESULTS.md) · [SPIC replies forty through forty-two](docs/results/SPIC-AFTER-RTC-BYTES-40-42-RESULTS.md) · [SPIC replies thirty-seven through thirty-nine](docs/results/SPIC-AFTER-RTC-BYTES-37-39-RESULTS.md) · [SPIC replies thirty-four through thirty-six](docs/results/SPIC-AFTER-RTC-BYTES-34-36-RESULTS.md) · [SPIC replies thirty-one through thirty-three](docs/results/SPIC-AFTER-RTC-BYTES-31-33-RESULTS.md) · [SPIC replies twenty-eight through thirty](docs/results/SPIC-AFTER-RTC-BYTES-28-30-RESULTS.md) · [SPIC replies twenty-five through twenty-seven](docs/results/SPIC-AFTER-RTC-BYTES-25-27-RESULTS.md) · [SPIC replies twenty-two through twenty-four](docs/results/SPIC-AFTER-RTC-BYTES-22-24-RESULTS.md) · [SPIC replies nineteen through twenty-one](docs/results/SPIC-AFTER-RTC-BYTES-19-21-RESULTS.md) · [SPIC replies sixteen through eighteen](docs/results/SPIC-AFTER-RTC-BYTES-16-18-RESULTS.md) · [SPIC replies thirteen through fifteen](docs/results/SPIC-AFTER-RTC-BYTES-13-15-RESULTS.md) · [SPIC replies ten through twelve](docs/results/SPIC-AFTER-RTC-BYTES-10-12-RESULTS.md) · [SPIC replies seven through nine](docs/results/SPIC-AFTER-RTC-BYTES-7-9-RESULTS.md) · [SPIC replies four through six](docs/results/SPIC-AFTER-RTC-BYTES-4-6-RESULTS.md) · [First three SPIC replies](docs/results/SPIC-AFTER-RTC-RESULTS.md) · [RTC completion and PF4](docs/results/TWIE-RTC-COMPLETION-RESULTS.md) · [RTC ACK and NACK paths](docs/results/TWIE-RTC-OFFSET-COM-RESULTS.md)

The SPIC dataflow and PORTF runs follow the 32 initial paths beyond the individual byte sweeps. The latest verified paths stopped at `0x00FD24` (`SPI_UNKNOWN_RX`, 64 paths) after 53,799,842–53,799,958 emulator clocks. Their last consumed SPIC frames were 246,949–246,952. [SPI and PORTF results](docs/results/POST-RTC-SPI-AND-PORTF-RESULTS.md)

Two earlier reset-vector paths executed `LSR R8` and reached a new RTC transaction. The paired runs in that series reached `0x0079C5` (`GPIO_UNRESOLVED_INPUT`) at 87,410,524 clocks on the low schedule and 87,475,036 on the high schedule. [CPU and RTC results](docs/results/POST-RTC-CPU-AND-BUS-RESULTS.md)

Two full resets with a fixed low-input profile, seven zero SPIE replies, ADC clock phase 0, and a PA1 sample of `0x000` reach the TWIE write address `0x57` at word PC `0x0132B2` after **53,702,806 emulator clocks**. Both runs execute 37,279,312 instructions and produce identical traces through that address. Across all 256 ADC clock phases and all 4,096 possible sample values, the first conversion leads to the same bus address. An ACK leads to an offset write of `0xF0`. A NACK leads to a new write address for `0x6F`. A power-on capture from one controller confirmed the ACK at `0x57`, the eight-byte identifier read, and the subsequent RTC access at `0x6F`. [Measured power-on read](docs/hardware/README.md#measured-power-on-read) · [First ADC conversion and both TWIE outcomes](docs/results/ADCA-TWIE-STARTUP-RESULTS.md)

In the latest per-reply reset runs, BrewControl 1.1.27 sends `0x00` in SPIC transfer 37 and stops before reading its reply from `SPIC.DATA` at word PC `0x00FD24`. All eight pin histories reach this instruction after **4,805,999 to 4,806,113 emulator clocks**. [SPIC replies 27 through 36](docs/results/SPIC-27-36-RESULTS.md)

The core supports an independently tested subset of AVRxm instructions, three-byte return addresses, deterministic tracing, and explicit stops on unsupported operations. The memory bus connects the CPU to GPIO, NVM and mapped EEPROM, SPI, TWI, interrupts, clock control, the USARTF0 control and baud-selector registers, and the TCC0 counter and active period register with their shared temporary byte, clock selection, normal-mode control, and overflow interrupt delivery. TCD0 has its own period and CPU temporary byte. Its channel C and D compare buffers have independent valid flags. A shared lock controls software and automatic updates. The automatic transfer occurs at TOP in normal mode and at BOTTOM in single-slope PWM. GPIO reports the timer as the source for enabled output pins and leaves the instantaneous waveform levels unresolved. DACB models the digital control state of CTRLA, CTRLB and CTRLC. The NVM controller supports LPM reads from explicitly supplied production-signature bytes. Each peripheral implements only its documented, tested subset.

In a local BrewControl 1.1.27 run the emulator reached the application entry from reset after 46,682 instructions and 61,883 clocks. With unknown EEPROM contents, execution stops at the first unknown byte. With simulated erased EEPROM and uncharacterized oscillator startup times, it stops at the first readiness check. With the explicit oscillator timing profile, it selects asynchronous 8N2 and a medium receive-complete interrupt level, programs both baud registers, and enables reception. It then clears the 16-bit TCC0 counter and selects the peripheral clock divided by 256. It selects normal counting with all four channel enables clear and programs the timer period to 125. It enables low-level overflow interrupts and programs the separate TCD0 period to 4,095. The firmware writes both compare buffers, selects single-slope PWM on channels C and D, and starts TCD0 on the undivided peripheral clock.

With TCD0 counting, the firmware stages the low byte and commits the separate TCD1 period of 4,095 on the high-byte write. The firmware then commits zero to the separate TCD1 channel A and B compare buffers. It selects single-slope PWM on TCD1 channels A and B. It starts TCD1 on the undivided peripheral clock. The firmware selects single-channel operation in DACB.CTRLB, then uses two OR instructions to prepare the DACB.CTRLC value for AVCC and right-aligned data. It writes that value, enables DACB channel 0, enables the three PMIC interrupt levels and selects the production signature row via NVM.CMD. With the factory calibration byte unknown, the timed reset stops before the LPM at word 0x007A74 after 2,872,988 instructions and 4,706,500 emulator clocks.

With the explicit synthetic input `--synthetic-adcacal0 0x5A`, the store to ADCA.CALL stages the low byte in ADCA.TEMP. The subsequent LPM at word 0x007A7D stops on the unknown ADCACAL1 byte after 2,872,994 instructions and 4,706,511 emulator clocks. With the additional input `--synthetic-adcacal1 0x03`, the firmware writes ADCA.CALH and commits the test calibration `0x035A`. The firmware enables ADCA, selects unsigned 12-bit results and the internal VCC/1.6 reference, enables the bandgap and leaves ADC event triggers disabled. It sets the ADC clock to the peripheral clock divided by 256, writes positive input selector 1 to channel 0 and leaves the channel interrupt level off. The firmware clears the channel flag and selects single-ended input PA1 without starting a conversion. It configures PE4 as an output and enables SPIE in master mode.

The firmware disables the SPIE interrupt, initializes the TWIE master and SPIC, and selects PE2 for low-priority port E interrupt 0. After SEI and the following CALL, the paired profile stops before word 0x013523 because the PE2 edge history is unknown. It has retired 2,873,283 instructions in 4,707,025 emulator clocks. With the additional input `--synthetic-pe2-high 4707005:4707025`, PUSH R28 completes at word 0x013523. The next arbitration boundary is word 0x013524 at emulator clock 4,707,026, one clock past the high interval.

With PE2 held high through the run, the firmware executes `AND R18,R18` and `ST Z+,R25`. At word `0x0132B2` it attempts to write `0xDE` to `TWIE.MASTER.ADDR`. The address response from the 7-bit target `0x6F` is unknown. At this boundary the emulator has retired 2,873,347 instructions in 4,707,108 clocks. With `--synthetic-twie-address-ack 0xDE`, the master receives the initial write-address ACK and requests its interrupt. The handler executes `LD R31,X` and attempts to write its first data byte, `0x00`. The run stops before that write at word `0x0132FB` with the data-byte response unknown, after 2,875,325 instructions and 4,710,071 clocks.

With the write-data and read-address ACKs supplied, TWIE target `0x6F` returns eight zero bytes. A TCC0 interrupt samples PF4 while the eighth byte is pending. Both PF4 paths store it at SRAM `0x41DD` and finish the transaction with NACK and STOP. After SPIC reply 16, the overflow handler samples PF5 and PF6. Across those three samples the firmware uses masks `0x10`, `0x20`, and `0x40`. [TWIE receive timing](docs/results/TWIE-SIXTH-EIGHTH-READ-RESULTS.md) · [PF5 and PF6 samples](docs/results/PORTF-PF5-PF6-SPIC17-RESULTS.md)

The firmware stores successive SPIC replies in the four SRAM cells at `0x4870` through `0x4873`. All 256 values were executed for each of replies 1 through 16 on both PF4 paths, and for replies 17 through 36 on all eight PF4/PF5/PF6 histories. After reply 28 the firmware replaces `00 02 06 00` with `00 28 00 06` in the transmit buffer starting at `0x476B`. Replies 27, 28, and 29 reach the next blocked read after 78, 261, and 78 clocks respectively. The historical reset probe uses one clock for direct peripheral LDS. The cold-menu runner uses the documented two clocks for that load. Matching the timing of the physical brewing controller remains open. [Reset profiles and verified milestones](docs/results/README.md) · [Direct LDS timing probe](verification/cpu/lds-mmio-timing.mjs)

## Repository contents

| Path | Contents |
|---|---|
| `src/` | CPU, memory bus, peripherals, Intel HEX loader, and deterministic execution and discovery APIs |
| `web/`, `examples/timer-blink/` | Browser workbench and the MIT timer LED firmware |
| `boards/bluefox/`, `examples/bluefox/` | Virtual camera, image processing, trigger interface and inspection firmware |
| `boards/braumeister/` | Optional brewing controller wiring, live LCD, button inputs and board-specific wait handling |
| `tests/` | Independent instruction, timing, memory, peripheral, and runner tests |
| `verification/` | Synthetic AVR assembly and comparison tools for GNU AVR and Atmel Studio |
| `scripts/` | Headless Ghidra tooling, local execution runners, trace comparison, and EEPROM input handling |
| `docs/` | Firmware milestone reports, reset results, CPU core evaluation, and independent Atmel Studio measurements |

The [controller board reference](docs/hardware/README.md) shows the four JTAG pins next to J6 and identifies the MCP79412 clock and EEPROM. The [power-on capture guide](docs/hardware/README.md#capturing-the-power-on-read-at-0x57) marks the three logic analyzer connections for its I²C bus.

Work on the internal EEPROM is paused after a continuity reading between the controller's PDI clock and data pins. The hardware notes contain the ESP32-C3 sketch, the annotated pin photos and the USB bench results. [Internal EEPROM readout](docs/hardware/README.md#reading-the-atxmega256a3-internal-eeprom-with-an-esp32-c3)

## Local firmware runs

The MIT license covers the emulator, its tests, and the accompanying project tools. Third-party firmware remains subject to its own license. Supply your own local inputs for firmware experiments. Keep firmware, EEPROM images, Ghidra databases and exports, firmware-specific evidence, and generated traces outside version control. The `private/` folder is reserved for local evidence and scratch data.

For the reset-to-main check, provide the firmware image and your local Ghidra instruction export. The output directory must be a new direct child of `private/`.

```powershell
./scripts/Test-Poc001.ps1 -Firmware $firmwarePath -Evidence $instructionCsv -Output (Join-Path $PWD 'private/poc-001-validation')
```

Five discovery runners have revision-specific instruction checks. The checked-in templates store the flash word addresses for those checks. The following command uses your local 1.1.27 image to restore the scripts and verifies their recorded SHA-256 digests. It recognizes earlier EEPROM runner versions by the digests recorded in the restore script. For a locally modified or older unrecognized runner, preserve a copy in the private directory before restoring. Historical acceptance runs also use separately retained private baseline traces and reports.

```powershell
node scripts/restore-discovery.mjs $firmwarePath
```

For device timing and flag measurements, see the [CPU core evaluation](docs/CPU-CORE-EVALUATION.md), the [ADIW comparison](docs/ADIW-STUDIO7.md), and the [SREG timing comparison](docs/OUT-SREG-STUDIO7.md). Links in historical reports to private measurements refer to files held locally.

## License

The emulator code is licensed under the [MIT License](LICENSE). The bundled Xproto Watch firmware is distributed under GPLv3. Its [source archive](examples/xproto-watch/source.zip) includes the upstream license and third-party notices.
