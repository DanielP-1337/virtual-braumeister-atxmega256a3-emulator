# BrewControl accepts the local bridge's HTTP 200 response

BrewControl 1.1.27 sent `POST /braumeister/connect` to the loopback bridge and read its response over USARTF0. The firmware read `Start`, `OK`, and `Done` in order. Its parser returned 1 and its caller took the success branch. The controller then queried signal strength, opened another TCP socket, and generated a second POST to the same endpoint 0.990 seconds after the first. The bridge received one request per cold start. The experiment stopped after decoding the second outgoing request.

## What the hardware recording establishes

The Wi-Fi menu recording contains 12 complete exchanges with the controller on D1 and the Redpine module on D0 at 115,200 baud, 8N2. Each send acknowledgment carries the length of the entire decoded HTTP request as a little-endian 16-bit value. It was 413 bytes for ten requests and 478 for two. Each acknowledgment was followed by two reads on socket 1 and a close notification. [Physical Wi-Fi menu recording](WIFI-MENU-UART-CAPTURE.md)

| Module message on D0 | Physical menu recording | Local bridge cold start |
|---|---|---|
| Send acknowledgment | `OK`, request length, CR LF | `4F 4B 8D 01 0D 0A` for 397 HTTP bytes |
| First `AT+RSI_READ` | 180 bytes of HTTP headers, including the final empty line | 174 bytes, starting with `HTTP/1.1 200 OK` |
| Second `AT+RSI_READ` | 28 bytes of chunked HTTP data | The same 28 bytes, carrying 17 bytes of body text |
| `AT+RSI_CLOSE` | Socket 1, CR LF | Socket 1, CR LF |

Each read has the ASCII prefix `AT+RSI_READ`, one binary socket byte, a two-byte little-endian payload length, the payload itself, and CR LF. The body on the wire is `11\r\nStart\r\nOK\r\nDone\r\n\r\n0\r\n\r\n`. The bridge used its own HTTP server name and a fixed date so that two cold starts could compare the exact response. The adapter forwarded the bytes received from the loopback HTTP socket. It scheduled the four UART messages using the first recorded exchange's start-bit offsets from the controller's last LF.

## How the firmware handled the response

The cold start replayed the measured startup requests through `join`. The startup recording ends there. The run used virtual association, IP, DNS, and TCP replies and the reconstructed EEPROM with the MySpeidel option enabled. The physical response framing came from the separate menu recording. All HTTP traffic in the emulator used `127.0.0.1`. [Cold-start inputs and first POST](WIFI-LOOPBACK-POST.md)

| Firmware observation | Word PC | CPU clock |
|---|---:|---:|
| Recognized HTTP 200 | `0x00A3A0` | 355,790,956 |
| Read the line `Start` | `0x00A3FE` | 356,388,490 |
| Read the line `OK` | `0x00A3FE` | 356,389,779 |
| Took the `OK` branch | `0x00A55C` | 356,390,198 |
| Read the line `Done` | `0x00A3FE` | 356,424,744 |
| Took the `Done` branch | `0x00A465` | 356,425,737 |
| Returned from the parser with `R25:R24 = 1` | `0x0142CC` | 356,425,790 |
| Took the caller's success branch | `0x014558` | 356,425,795 |

The first POST ended on the emulated wire at clock 353,801,624. The bridge received the complete 132-byte request body and returned HTTP 200. Its response occupied 255 UART bytes including the send acknowledgment, both read messages, and the close notification. The firmware read the final close byte at clock 356,932,215.

The controller next sent `at+rsi_rssi?` (wire clock 358,087,661), then `at+rsi_tcp` (359,818,538). It reused socket number 1 for the new connection. Its next `at+rsi_snd` ended at 385,477,262, exactly 31,675,638 clocks after the previous send at 32 MHz. Both POSTs contained 397 HTTP bytes and their 132-byte bodies matched byte for byte.

## Verification

Two independent runs from the reset vector produced byte-identical result files and display bus traces. Each completed 225,775,912 instructions, returned from the main menu five times, and consumed all 477 scheduled USARTF0 receive bytes. When the firmware queued the last byte of the second send, the CPU reached word PC `0x01343C` at clock 385,471,212.

All 665 Node.js regression tests, four firmware comparisons, and the export test passed. The 11 historical trace hashes and 16 original files matched their references. The separate historical `LDS` timing probe still reports one clock against its two-clock expectation. The HTTP runs used the AVRxm timing profile.

| Reference reset (each run twice) | Instructions | CPU clocks | Result |
|---|---:|---:|---|
| Strict | 46,741 | 61,988 | Both traces matched the reference |
| Erased | 2,872,372 | 4,705,639 | Both traces matched the reference |
| Timed | 2,872,988 | 4,706,500 | Both traces matched the reference |

## Reproduce locally

Use the local firmware HEX, the decoded MCP79412 profile and a fresh output directory. Generate the private Wi-Fi profile and settings image using the capture decoder in the first POST report. [Private input preparation](WIFI-LOOPBACK-POST.md#local-reproduction)

```powershell
node verification/menu/capture-cold-menu.mjs ./BrewControl-1-1-27.hex private/captured-profile.json private/wifi-http-reaction --wifi-startup handshake --wifi-session private/wifi-session.json --eeprom private/wifi-settings.bin --wifi-loopback --wifi-cloud-enabled --wifi-http-response
```

The run's `result.json` records the HTTP receipt, receive counts, parser observations, and subsequent commands under `wifi.session`. The local audit in `private/wifi-http-reply-audit/` includes the 12 measured exchanges in `menu-framing.json`, the cold-start comparison in `firmware-response.json`, and the regression and reset checks in `control-verification.json`.
