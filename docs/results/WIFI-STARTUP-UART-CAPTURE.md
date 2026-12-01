# Wi-Fi module startup UART capture

The Braumeister sent `hg?` ten times on D1 during startup with the Wi-Fi module attached. D0 stayed idle throughout the ten requests. The module's first subsequent byte was `0x55`, 142.9 ms after the last request ended. The controller sent another byte, `0x1C`, during that interval, so the trace alone cannot establish what triggered the module's startup sequence.

## Controller requests

PulseView recorded 50 million samples at 4 MHz (12.5 seconds). The UART decode used 115,200 baud, eight data bits, no parity, two stop bits, and least significant bit first. D1 carries controller transmissions and D0 carries module transmissions, as in the [Wi-Fi menu capture](WIFI-MENU-UART-CAPTURE.md).

Times are relative to the start of the recording. Each request timestamp marks the start bit of the `h`. The first request had a leading line feed. All ten ended with carriage return and line feed.

| Request | Time (s) | Request | Time (s) |
|---:|---:|---:|---:|
| 1 | 5.444662 | 6 | 5.950362 |
| 2 | 5.545738 | 7 | 6.051510 |
| 3 | 5.646914 | 8 | 6.152677 |
| 4 | 5.748064 | 9 | 6.253848 |
| 5 | 5.849228 | 10 | 6.355017 |

Consecutive requests started 101.08 to 101.18 ms apart. From the first `h` to the module's first `0x55`, 1,053.7 ms elapsed. The 142.9 ms interval from the final request uses the end of the last line feed's second stop bit as its reference.

## Module startup sequence

| Time (s) | Channel | Event |
|---:|---|---|
| 6.472045 | D1 | Controller sends one byte, `0x1C`. |
| 6.498377 | D0 | Module sends `0x55`. |
| 6.499390 | D1 | Controller sends `0x55` about 1.01 ms after the module's start bit. |
| 6.499766 | D0 | First letter of the banner `WELCOME TO REDPINE SIGNALS`. |
| 6.502821 | D0 | First letter of the prompt `Firmware upgrade (y/n)`. |
| 6.504926 | D1 | Controller answers with `n\r\n`. |
| 6.505407 | D0 | Module prints `Loading...`. |
| 6.578966 | D0 | Module prints `Loading Done`. |

The capture supports replaying the ten requests followed by one module startup sequence. It provides no evidence of an individual module acknowledgment for any of the ten requests.
