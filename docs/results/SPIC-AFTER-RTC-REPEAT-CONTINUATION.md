# Post-RTC SPIC replies starting at frame 246,681

BrewControl 1.1.27 received replies 49 through 51 after the second RTC read. The next individual sweep starts with the reply to byte 3 of pass 10 on SPIC frame 246,684 at word PC `0x00FD24`. At ADC phase 0 with earlier PF6 and PF7 low, PF4 low reached this stop after 53,773,983 clocks and PF4 high after 53,774,021. [Preceding three replies](SPIC-AFTER-RTC-BYTES-46-48-RESULTS.md) · [Per-path clocks and evidence hashes](reset-runs.json)

| SPIC frame | Pass | Byte in pass | Reference MISO | RX destination | Counter after reply | Clocks to next read | Next stop, PF4 low | Next stop, PF4 high |
| ---: | ---: | ---: | --- | --- | --- | ---: | ---: | ---: |
| 246,681 | 9 | 3 | `0xA4` | `0x4872` | `0x0134` | 100 | 53,773,795 | 53,773,833 |
| 246,682 | 10 | 1 | `0xED` | `0x4870` | `0x0134` | 87 | 53,773,882 | 53,773,920 |
| 246,683 | 10 | 2 | `0x38` | `0x4871` | `0x0134` | 101 | 53,773,983 | 53,774,021 |

The firmware transmitted `0x02` in every row. It read the wire reply through `SPIC.DATA` at data address `0x08C3` and stored the byte at word PC `0x00FD27`. Every value on a given path produced the same instruction sequence, timing, next MOSI byte, and terminal SRAM outside the selected receive slot. The 16-bit repetition counter is at `0x497A`. The third reply of a pass decrements it at word PC `0x00FD3B`.

## Verification

Each step tested all 256 values on 32 paths combining ADC phase 0, 11, 87, or 131 with both earlier PF6 and PF7 levels and both fresh PF4 levels. The 24,576 byte cases each started before the native transfer submitted its MOSI byte. Earlier replies were fixed to their synthetic reference sequence. The compressed local matrices retain one terminal SRAM hash per value, the common control and masked-SRAM hashes per path, and the selected wire traces.

Each step also reproduced its preceding open-input stop on all 32 paths. Three separate replays per path used `0x00`, `0xFF`, and the reference byte. Four controls at ADC phase 79 reproduced the pending identifier STOP at `0x0132B2`.

After every step, all 584 Node tests, four firmware comparisons, and the synthetic export test passed. Eleven historical traces and 16 original inputs were verified. Each strict, erased, and timed reset ran twice, for 18 standard resets. They stopped at 61,988, 4,705,639, and 4,706,500 clocks. Two additional runs from reset vector zero per step matched the PF4-low and PF4-high reference states, including SRAM, instruction counts, bus history, and recorded trace hashes. The separate peripheral LDS probe measured one emulator clock against two documented. [Reset controls](README.md#reset-controls)
