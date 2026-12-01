# Wi-Fi module startup in the emulator

BrewControl 1.1.27 sent ten `hg?` probes, echoed the module's `0x55`, answered the firmware upgrade prompt with `n\r\n`, and issued `at+rsi_mac?\r\n`. The original firmware generated every controller byte. The optional module profile supplied the 91 received bytes through USARTF0, including the Redpine banner and the final `Loading Done` line. The run ends when the UART accepts the last byte of the MAC query. [Hardware capture and channel directions](WIFI-STARTUP-UART-CAPTURE.md)

## What distinguishes a successful exchange

All three runs started at reset with the same local MCP79412 profile and an erased internal EEPROM. The last probe's modeled frame ended at clock 177,785,316 in each run. The MAC query alone is insufficient evidence of banner handling: the firmware also issued it after a timeout with a silent module.

| Module input | Response to the startup exchange | Clock at the final MAC-query DATA write |
|---|---|---:|
| Capture timed from the tenth probe | Echoed `0x55`, sent `n\r\n`, read all 91 bytes | 222,252,372 |
| Capture timed from the controller's handshake bytes | Echoed `0x55`, sent `n\r\n`, read all 91 bytes | 225,713,908 |
| Silent module | No sync echo or upgrade answer, zero received bytes | 318,797,305 |

The first replay preserves the recorded D0 timing relative to probe ten. On the board, the controller started sending `0x1C` about 117 ms after the final probe. With this emulator input profile, the interval was about 884 ms. By then the receive interrupt handler had already buffered the entire banner sequence.

The second replay preserves the measured turnaround from the controller's `0x1C`, its `0x55` echo, and the first byte of its upgrade answer. It shifts the module's transmission times to follow those actions. In this run the firmware took the sync-echo branch at word PC `0x00E1E3` after reading exactly one byte. It reached the upgrade-answer branch at `0x00E22A` after 58 bytes, through the closing parenthesis of `Firmware upgrade (y/n)`. At `0x007E92` the startup helper had returned 16 in R25:R24 and the receiver had read all 91 bytes. This establishes that the firmware handled the prompt and continued initialization. The capture replay ends before a MAC response or network association.

## Reproduction and verification

Run each profile with a fresh local output directory. The capture timebase is 4 MHz and the replay uses the cold runner's nominal 32 MHz peripheral clock and 3,061-clock transmit frame interval.

```powershell
foreach ($mode in 'measured', 'handshake', 'silent') {
    node verification/menu/capture-cold-menu.mjs ./BrewControl-1-1-27.hex private/captured-profile.json "private/wifi-run-$mode" --wifi-startup $mode
    if ($LASTEXITCODE -ne 0) { throw "Wi-Fi startup check failed for $mode" }
}
```

The local cross-check matched all 91 module bytes and their frame start offsets against the raw capture. All 650 Node regressions, four firmware comparison tests, and the export test passed. The strict, erased, and timed reference resets each matched on both executions. The separate historical LDS timing probe retained its known one-clock result against a two-clock expectation.
