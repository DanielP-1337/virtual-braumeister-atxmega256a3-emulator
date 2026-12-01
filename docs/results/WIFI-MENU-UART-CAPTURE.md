# Wi-Fi menu UART capture

The Braumeister controller (firmware 1.1.27) was already online in MySpeidel when the operator opened the Wi-Fi settings. During the 12.5-second recording, the controller sent 12 HTTP requests through the Wi-Fi module. All 12 received HTTP 200 responses.

## Measured channel direction

| Analyzer channel | Direction in this recording | Decoded bytes | Evidence |
|---|---|---:|---|
| D1 | Controller TX → Wi-Fi module | 5,926 | Sends AT commands, including a transmit request carrying an HTTP POST and a signal-strength query. |
| D0 | Wi-Fi module → controller RX | 3,252 | Acknowledges commands and delivers the server response to the controller. |

PulseView recorded 50 million samples at 4 MHz. The UART decode used 115,200 baud, eight data bits, no parity, two stop bits, and least significant bit first. Decoding the raw edges again at two different sampling offsets produced the same byte streams.

The bench continuity measurements linked ATxmega pin 49 (PF3/TX) to LVCH244A pin 11 and ATxmega pin 48 (PF2/RX) to LVCH244A pin 7. The planned analyzer labels assigned TX to D0 and RX to D1. The command and response bytes establish the reversed channel assignment in the table for this recording. The cause of the discrepancy remains open.

## Request and response timing

Times are relative to the beginning of the recording, rounded to the nearest millisecond.

| Time | Measured event |
|---:|---|
| 0.558 s | D1 sends `at+rsi_snd` carrying `POST /braumeister/connect` to `api2.myspeidel.com`. The form parameter is `bm_stat`. |
| 0.600 s | D0 returns the module acknowledgment beginning with `OK`. |
| 0.658 s | D0 delivers `AT+RSI_READ` with the server's `HTTP/1.1 200 OK` response. The body contains the lines `Start`, `OK`, and `Done`. |
| 0.732 s | D1 sends `at+rsi_rssi?`. D0 replies with `4F 4B 2F 0D 0A`, an `OK` prefix followed by the raw value 47 and a line ending. |
| 4.201 s and 5.208 s | Two POSTs to the same endpoint use the form parameter `rz`. Each has a 213-byte HTTP body and receives the same successful response. |
| 6.209 s | The controller resumes sending `bm_stat` with a 148-byte HTTP body. |

Ten requests used `bm_stat` and two used `rz`. The capture contains no timestamp for the button press that opened the menu. Whether that action triggered the two `rz` requests remains open.
