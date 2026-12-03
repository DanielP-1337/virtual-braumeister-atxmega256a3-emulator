# Braumeister controller board

The [Wi-Fi menu UART capture](../results/WIFI-MENU-UART-CAPTURE.md) records controller commands on D1 and module replies on D0 during an online session.

## ATxmega256A3 JTAG pins and header J6

The four colored rings mark consecutive leads on the edge of the microcontroller facing J6. Count from the left in the photo. The white dot at the right end of this row identifies the microcontroller’s pin 1 corner. [ATxmega256A3 datasheet, Table 30-2](https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-8068-8-and16-bit-AVR-XMEGA-A3-Microcontrollers_Datasheet.pdf#page=51)

![Four JTAG leads on the ATxmega256A3 below J6. An inset shows the round and square pads on J9.](j6-jtag.png)

| Lead from the left | ATxmega pin | JTAG signal | J6 contact if wired to the AVR standard |
|---|---|---|---|
| 4th | 13 (PB7) | TDO | 3 |
| 5th | 12 (PB6) | TCK | 1 |
| 6th | 11 (PB5) | TDI | 9 |
| 7th | 10 (PB4) | TMS | 5 |

J6’s housing covers its solder pads in this view. On the solder side, look for a pin 1 marking or a single square pad like the one visible at J9. A continuity check on the unpowered board can establish whether all four J6 contacts match the table. [Microchip AVR JTAG header pinout](https://onlinedocs.microchip.com/oxy/GUID-DDB0017E-84E3-4E77-AAE9-7AC4290E5E8B-en-US-4/GUID-27BF3A3E-B61E-485F-8816-EBB7F5642827.html)

## Reading the ATxmega256A3 internal EEPROM with an ESP32-C3

**Readout paused on 2026-12-03.** The board owner reported continuity between pin 56 (PDI_DATA) and pin 57 (RESET/PDI_CLK) on the Braumeister controller. The resistance and the path between the pins remain unknown. The target's chip signature and EEPROM dump are still outstanding. Before reconnecting the C3, compare the resistance across those pins on the unpowered board in both probe directions with the resistance of the shorted meter leads.

Arduino CLI 1.6.0 with Espressif Arduino core 2.0.17 built the sketch for `esp32:esp32:esp32c3:CDCOnBoot=cdc`. The upload to an ESP32-C3 revision 0.4 on COM5 passed flash verification. With only USB connected, both `ID` and `READ` returned `FEHLER Keine PDI-Antwort`, and the PowerShell capture stopped before creating an output file.

In a separate test, the PowerShell script saved a synthetic 4096-byte capture and the emulator loaded every byte at the expected offset. The script rejected a bad checksum, a missing end record, an unexpected signature, a read-protection error and an existing destination file.

The C3 supplies 3.3 V GPIO signals. In the ProtoStack AC-PG-USBASP User Guide v2.0 schematic (section 3), JP1 selects the target supply while the programmer's GPIOs are driven by the USB-powered ATmega8L. The logic levels on the purchased USBasp boards remain unverified.

### Wiring and capture

The [Arduino sketch](esp32c3_pdi_reader/esp32c3_pdi_reader.ino) uses two GPIOs on the C3. Wire the boards with power off. Power the C3 from USB and the isolated controller board from its own supply, with the mains, heater and pump disconnected. Check that the XMEGA logic supply is 3.3 V (VCC pin 53 against GND pin 52). Leave the C3 power pins open.

| ESP32-C3 | ATxmega256A3 on the controller, TQFP-64 |
|---|---|
| GPIO4 | Pin 57, RESET/PDI_CLK |
| GPIO5 through 330 Ω in series | Pin 56, bidirectional PDI_DATA |
| GND | Controller GND, e.g. pin 52 |

![ATxmega256A3 with J6 above it. On the right edge, the 8th and 9th leads from the top are PDI clock and data. The 12th and 13th are VCC and GND.](atxmega256a3-pdi.png)

With J6 above the chip, pin 1 (PA3) is the rightmost lead on the top edge, immediately left of the white PCB dot by C34. Pin 64 (PA2) is the top lead on the right edge. [Close-up of the two leads](atxmega256a3-pin1.png) · [ATxmega A3 datasheet, Figure 2-1](https://www.microchip.com/content/dam/mchp/documents/OTH/ProductDocuments/DataSheets/Atmel-8068-8-and16-bit-AVR-XMEGA-A3-Microcontrollers_Datasheet.pdf#page=3)

These are package pin numbers. Find accessible test pads by continuity to the MCU leads with the controller unpowered. PDI holds the controller in reset while reading. [ATxmega A3 datasheet, Tables 30-6 and 30-7](https://www.microchip.com/content/dam/mchp/documents/OTH/ProductDocuments/DataSheets/Atmel-8068-8-and16-bit-AVR-XMEGA-A3-Microcontrollers_Datasheet.pdf#page=53) · [Microchip AVR1612, PDI interface](https://ww1.microchip.com/downloads/en/Appnotes/doc8282.pdf)

In the Arduino IDE, choose **ESP32C3 Dev Module**. For a board with native USB Serial/JTAG, enable **USB CDC On Boot**. Open the serial monitor at 115200 baud with a line ending and send `ID`. The expected response is `SIG 1E 98 42`. Sending `READ` checks the signature and the external read permission, reads all 4096 bytes twice during the same reset, and outputs Intel HEX at offsets `0x0000` through `0x0FFF` when both passes agree. For a file, close the serial monitor and run this command from the project directory. The capture script sends `READ` itself and verifies every record before saving. [PowerShell capture script](../../scripts/Save-PdiEeprom.ps1)

```powershell
.\scripts\Save-PdiEeprom.ps1 -Port COM5
```

The default output is `private/braumeister-eeprom.hex`. Use `-OutputFile` for another capture. The emulator accepts the file with `--eeprom-ihex`.

## Battery-backed clock and external EEPROM

A separate close-up of the component side shows an eight-pin device marked `79412I` next to C35, the cylindrical crystal, and the CR2032 holder. The marking identifies a Microchip MCP79412. This chip combines a real-time clock, 128 bytes of general-purpose EEPROM, and an eight-byte protected EEPROM block that ships with a factory-programmed EUI-64 identifier. [Microchip MCP79412 datasheet, device selection and package markings](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf)

The firmware requests the eight bytes at offsets `0xF0` through `0xF7` of the protected identifier block at 7-bit I²C address `0x57`. Its request at `0x6F` starts at clock register `0x00`. [Microchip MCP79412 memory map, Figure 5-1](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf) · [BrewControl TWIE requests and tested bus responses](../results/ADCA-TWIE-STARTUP-RESULTS.md)

### Measured power-on read

On November 30, 2026, a logic analyzer recorded one complete EUI-64 read during power-on of a Braumeister controller. PulseView captured 50 million samples at 4 MHz over 12.5 seconds, with SDA on D0 and SCL on D1. Times below are relative to the start of the recording. Byte timestamps mark the rising edge of the ninth clock pulse.

| Time (s) | Observed bus event |
| ---: | --- |
| 4.29164125 | START |
| 4.29175450 | The MCP79412 acknowledged the write address `0x57` (wire byte `0xAE`). |
| 4.29184875 | The MCP79412 acknowledged offset `0xF0`. |
| 4.29189200 | Repeated START |
| 4.29201300 | The MCP79412 acknowledged the read address `0x57` (wire byte `0xAF`). |
| 4.29210725–4.29276750 | The controller read eight bytes in wire order, acknowledged the first seven, and sent a NACK on the eighth. |
| 4.29279800 | STOP |

Decoding SDA at the rising edge of SCL and sampling it again midway through each high pulse produced the same eight bytes and acknowledgment bits. The next START, for RTC address `0x6F`, followed the STOP by 79 samples (19.75 µs). This measures the bus sequence for one controller. The emulator tests exercise both address responses with synthetic data. [Identifier completion and RTC address tests](../results/TWIE-EUI-COMPLETION-RESULTS.md)

Across the four reads, 320 ordinary SCL periods within bytes lasted 38–41 samples (9.50–10.25 µs). All 32 intervals from the rising edge of the last data bit to the rising edge of the controller's ACK or NACK lasted 51–53 samples (12.75–13.25 µs). These counts exclude gaps between bytes. They provide a timing reference for the emulator alongside the recorded START and STOP times.

On the eighth byte of each read, the final NACK clock's rising edge preceded STOP by 121–122 samples (30.25–30.50 µs). Its falling edge preceded STOP by 101–102 samples (25.25–25.50 µs). STOP was identified by SDA rising while SCL was high. The recording measures the bus edges. The instant when the CPU wrote its TWIE command register remains unknown.

All three calendar reads returned `0xC0` from the MCP79412 CONTROL register at offset `0x07`. The oscillator start and running bits were set. With SQWEN set and CRSTRIM and SQWFS clear, the RTC configures its MFP output for a 1 Hz square wave. This supplies a measured basis for testing calibration with edges one second apart. The PCB connection to ATxmega PE2 and the phase of a falling edge are still open. [Microchip MCP79412 data sheet, section 5.5](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=26)

The raw capture, the byte-by-byte decode, and the board’s EUI-64 are stored locally under `private/mcp79412-pulseview/`. The SHA-256 digest of the complete `einschalten.sr` capture is `c3784997d4839798dba5ee4e86c21b022747d0f65742046b5df4a9448bf98fe2`.

The controller read the calendar once, the identifier once, then the calendar twice more. Each read returned eight bytes. The decoder checks address and data acknowledgments through the final NACK and STOP. Its output JSON contains the device identifier. Write it to a new file under `private/`. The TWIE test peer checks the address, offset, and preceding bus events before supplying a byte from this file. [Capture decoder](../../scripts/read-mcp79412-capture.py) · [TWIE peer and synthetic example](../../tests/mcp79412-read-profile.test.mjs)

```powershell
python scripts/read-mcp79412-capture.py .\private\mcp79412-pulseview\einschalten.sr .\private\mcp79412-reads.json
```

### Capturing the power-on read at 0x57

![MCP79412 below C35, with the package dot at lower left. SCL is the second upper lead from the right, SDA is the upper right lead, and ground is the lower right lead.](mcp79412-i2c.png)

1. Use an isolated low-voltage bench setup with the heater and pump disconnected. With board power off, connect analyzer **GND to pin 4 (VSS)**, **CH0 to pin 5 (SDA)**, and **CH1 to pin 6 (SCL)**. Use passive digital inputs rated for the bus voltage and leave the analyzer’s power lead disconnected. [MCP79412 pin descriptions, Table 3-1](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=8)
2. Select the I²C decoder, assign CH0 to SDA and CH1 to SCL, and display 7-bit addresses. A sample rate of **5 MS/s** is a suitable starting point for this device’s bus speed of up to 400 kHz. Start recording **before** applying board power and keep recording through startup. [Saleae I²C decoder guide](https://www.saleae.com/support/protocol-analyzers/analyzer-user-guides/using-i2c) · [Digital sample rate guidance](https://www.saleae.com/support/logic-software/capturing-data/what-sample-rate-is-required)
3. Find `0x57 W` in the decoded capture. The expected successful sequence is `START → 0x57 W → 0xF0 → repeated START → 0x57 R → 8 data bytes → STOP`. The MCP79412 acknowledges the two address phases and the offset. The controller ACKs data bytes 1–7 and ends the read with a NACK on byte 8. A decoder showing raw address bytes displays `0xAE` for write and `0xAF` for read. [MCP79412 EEPROM read protocol, §6.2](https://ww1.microchip.com/downloads/aemDocuments/documents/MPD/ProductDocuments/DataSheets/MCP79410-MCP79411-MCP79412-Battery-Backed-I2C-RTCC-DS20002266.pdf#page=42)
