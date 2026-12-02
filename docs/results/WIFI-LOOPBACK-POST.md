# From the Redpine version reply to the local HTTP bridge

BrewControl 1.1.27 runs from the reset vector and sends its own commands through USARTF0. The comparison uses the Braumeister startup recording at 4 MHz, with the controller on D1 and the Redpine module on D0 at 115,200 baud, 8N2. [Startup and MAC replay](WIFI-STARTUP-REPLAY.md)

With the virtual WLAN associated and the saved MySpeidel option enabled, a continuous cold start delivered the firmware's first `POST /braumeister/connect` to an HTTP receiver on `127.0.0.1`. The receiver counted one request, verified all 132 body bytes against the original UART payload, and returned HTTP 200. This experiment ended at delivery. A subsequent cold start returned the response to the controller over `AT+RSI_READ` and followed the firmware through its next POST. [Firmware handling of the bridge response](WIFI-HTTP-RESPONSE.md)

## Physical recording

| Controller request | Module reply on D0 | Delay from the end of the request to the first reply start bit |
|---|---|---:|
| `fwversion?` | `OK4.8.5\r\n` | 0.364 ms |
| `reset` | `OK\r\n` | 0.824 ms |
| `band` | `OK\r\n` | 0.157 ms |
| `init` | `OK\r\n` | 1.749 ms |
| `scan` | 38 bytes including the selected network | 1,346.591 ms |
| `network` | `OK\r\n` | 0.180 ms |
| `psk` | `OK\r\n` | 0.147 ms |
| `authmode` | `OK\r\n` | 0.288 ms |
| `join` | No reply before the recording ended | 1.943408 s observed after the request |

The adapter checks the length and SHA-256 digest of each complete firmware request, including its arguments, against the private capture profile. It schedules each D0 byte from the recorded frame offset relative to that request's final LF. The measured profile ends at the unanswered join.

## Saved network settings

The firmware loads two 32-byte fields from internal EEPROM at offsets `0x0380` (network name) and `0x03A0` (key). It reads the band, IP configuration mode, and authentication mode at `0x0400`, `0x0401`, and `0x0404`. After initialization the code at word PC `0x013C86` checks the saved network name and authentication mode before sending a directed scan.

The optional 4 KiB test image reconstructs the name, key, band, and authentication mode from the private D1 requests. It uses DHCP, the firmware's fallback for an erased IP-mode byte. To preserve the established reset timing, it places the five fields in the legacy layout starting at `0x0340` and leaves marker `0x0405` erased. The firmware migrates the 133-byte block to `0x0380` at word PC `0x010BBC` and writes the marker itself. A separate trial with a preinitialized marker (`0xAA`) reached the PE2 interrupt configuration at clock 1,485,947, before the existing high-input window. This is a reconstruction of selected fields. The original controller's internal EEPROM contents remain unknown.

The MySpeidel option occupies a separate EEPROM byte at `0x0011`. The settings menu writes `0xFF` at word PC `0x0121D4` when switching to mode 7 and `0xAA` at `0x0121F0` when switching to mode 8. At boot the firmware reads the byte at `0x007C37` and selects the mode at `0x008018`. The synthetic cloud-enabled run applies `0xAA` to an in-memory copy of the input image. The measured startup replay uses the reconstructed image with its original erased option.

## What the cold starts establish

With internal EEPROM entirely erased, the firmware consumed 122 receive bytes and stopped at the saved-network check at word PC `0x013C9D`. With the reconstructed settings, all nine request lengths and digests matched, from the version query through association. The firmware consumed 172 receive bytes and reached the capture boundary on the final LF of `join`. These counts include the startup exchange and MAC response.

The virtual local-only run used the same saved Wi-Fi settings and kept the MySpeidel option at `0xFF`. It completed association and IP configuration, queried signal strength, opened its own TCP listener on port 80, and queried signal strength again. At clock 344,429,218 the firmware read the last response byte with mode 7 active. The run stopped there with 213 received bytes and zero POSTs.

With the virtual cloud option enabled, the firmware requested IP configuration, resolved `api2.myspeidel.com`, and opened TCP socket 1 on port 80. The synthetic DNS reply mapped that host to `127.0.0.1`. During the subsequent backward memory copy the firmware reached `ST -X,R0` (opcode `0x920E`) at word PC `0x014D6B` and clock 352,398,297. The emulator now performs the pre-decrement store in two AVRxm clocks and preserves SREG. [Microchip AVR Instruction Set Manual, Table 5-4](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-BA59618D-4850-490B-B176-0BCC3D9438A1.html)

| Cloud-enabled run after the measured startup prefix | End of request on the emulated wire | Module reply or receiver result |
|---|---:|---|
| `join` | 309,853,474 | Virtual association acknowledged |
| `ipconf` | 310,273,168 | 22 bytes with the virtual IP configuration |
| `dnsget` | 311,873,579 | 9 bytes with one IPv4 result |
| `tcp` | 328,143,057 | 5 bytes with socket handle 1 |
| `snd` | 353,801,624 | 419-byte UART command carrying the firmware's HTTP request |

This run executed 207,193,859 instructions through five main menu returns. The CPU reached word PC `0x01343C` at clock 353,795,574 after writing the last UART data byte. The transmit queue accounted for the remaining 6,050 wire clocks. The firmware consumed all 212 scheduled receive bytes. The emulated interval from the end of `join` to the end of `snd` was 1.373 s at 32 MHz. The startup recording covers the physical board only through `join`.

## Regression and reset results

The measured-replay stage passed 658 Node.js tests. The final build passed 662, including all 658 from the earlier stage, with zero failures or skips. All four firmware comparisons and the export pipeline passed. Verification matched the 11 historical trace hashes and the 16 original files. The separate legacy `LDS` timing probe reproduced its recorded one-clock result against a two-clock expectation. The Wi-Fi cold starts used the AVRxm timing profile.

| Reset scenario, run twice per stage | Completed instructions | CPU clocks | Comparison |
|---|---:|---:|---|
| Strict | 46,741 | 61,988 | Deterministic, matched reference |
| Erased | 2,872,372 | 4,705,639 | Deterministic, matched reference |
| Timed | 2,872,988 | 4,706,500 | Deterministic, matched reference |

The local final audit under `private/wifi-bridge-post-audit/` contains `firmware-runs.json` for the four cold starts and the loopback receiver, and `control-verification.json` for the regression and reset comparisons.

## Local reproduction

The commands below assume the verified HEX and the owner's decoded MCP79412 profile. Use fresh output names under `private/`. The optional EEPROM output contains the recorded WLAN credentials.

```powershell
python scripts/read-wifi-mac-capture.py private/wifi-start.sr private/wifi-session.json --through-join --settings-eeprom private/wifi-settings.bin
$runner = 'verification/menu/capture-cold-menu.mjs'
$inputs = @('./BrewControl-1-1-27.hex', 'private/captured-profile.json')
$wifi = @('--wifi-startup', 'handshake', '--wifi-session', 'private/wifi-session.json')
node $runner @inputs private/wifi-measured @wifi --eeprom private/wifi-settings.bin
node $runner @inputs private/wifi-local-only @wifi --eeprom private/wifi-settings.bin --wifi-loopback
node $runner @inputs private/wifi-connect-post @wifi --eeprom private/wifi-settings.bin --wifi-loopback --wifi-cloud-enabled
```

The virtual peer uses the Redpine command formats for association, IP configuration, name resolution, and socket creation. The HTTP receiver listens on an ephemeral port at `127.0.0.1`. Before delivery the adapter checks the Redpine socket, HTTP method, path, original host, and content length. The receiver compares the request body byte for byte. The original authorization header, network credentials, and device identifiers stay out of the report. [Redpine RS9110-N-11-22/24/28 Software Programming Reference Manual, sections 3.2 and 3.4](https://device.report/m/0fc88252dadeb0edae0a0fbbc72db0b50a5fca9476f3df7bf708808619e14985)

An independent framing check decoded all 12 controller sends in the Wi-Fi menu recording. The HTTP request bodies were 148 and 213 bytes, respectively 413 and 478 bytes including the headers. That recording began with an already connected board. [Wi-Fi menu capture](WIFI-MENU-UART-CAPTURE.md)
