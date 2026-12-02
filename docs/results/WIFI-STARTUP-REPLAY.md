# Wi-Fi module startup in the emulator

BrewControl 1.1.27 sent ten `hg?` probes, echoed the module's `0x55`, answered the firmware upgrade prompt with `n\r\n`, and issued `at+rsi_mac?\r\n`. The original firmware generated every controller byte. The startup profile supplied the 91 received bytes through USARTF0, including the Redpine banner and the final `Loading Done` line. By default, the run ends when the UART accepts the last byte of the MAC query. [Hardware capture and channel directions](WIFI-STARTUP-UART-CAPTURE.md)

## What distinguishes a successful exchange

All three runs started at reset with the same local MCP79412 profile and an erased internal EEPROM. The last probe's modeled frame ended at clock 177,785,316 in each run. The MAC query alone is insufficient evidence of banner handling: the firmware also issued it after a timeout with a silent module.

| Module input | Response to the startup exchange | Clock at the final MAC-query DATA write |
|---|---|---:|
| Capture timed from the tenth probe | Echoed `0x55`, sent `n\r\n`, read all 91 bytes | 222,252,372 |
| Capture timed from the controller's handshake bytes | Echoed `0x55`, sent `n\r\n`, read all 91 bytes | 225,713,908 |
| Silent module | No sync echo or upgrade answer, zero received bytes | 318,797,305 |

The first replay preserves the recorded D0 timing relative to probe ten. On the board, the controller started sending `0x1C` about 117 ms after the final probe. With this emulator input profile, the interval was about 884 ms. By then the receive interrupt handler had already buffered the entire banner sequence.

The second replay preserves the measured turnaround from the controller's `0x1C`, its `0x55` echo, and the first byte of its upgrade answer. It shifts the module's transmission times to follow those actions. In this run the firmware took the sync-echo branch at word PC `0x00E1E3` after reading exactly one byte. It reached the upgrade-answer branch at `0x00E22A` after 58 bytes, through the closing parenthesis of `Firmware upgrade (y/n)`. At `0x007E92` the startup helper had returned 16 in R25:R24 and the receiver had read all 91 bytes.

## Reproduction and verification

Run each profile with a fresh local output directory. The capture timebase is 4 MHz and the replay uses the cold runner's nominal 32 MHz peripheral clock and 3,061-clock transmit frame interval.

```powershell
foreach ($mode in 'measured', 'handshake', 'silent') {
    node verification/menu/capture-cold-menu.mjs ./BrewControl-1-1-27.hex private/captured-profile.json "private/wifi-run-$mode" --wifi-startup $mode
    if ($LASTEXITCODE -ne 0) { throw "Wi-Fi startup check failed for $mode" }
}
```

The local cross-check matched all 91 module bytes and their frame start offsets against the raw capture. All 650 Node regressions, four firmware comparison tests, and the export test passed. The strict, erased, and timed reference resets each matched on both executions. The separate historical LDS timing probe retained its known one-clock result against a two-clock expectation.

## Measured MAC response

On the board, the module started its reply on D0 about 0.378 ms after the final stop bit of the controller's MAC query on D1. The ten-byte reply contained `OK`, six binary MAC address bytes, and `CR LF`. The controller started `at+rsi_fwversion?\r\n` about 959.566 ms after the reply's final stop bit. The module answered `OK4.8.5\r\n`. Two independent decoders agreed on all ten MAC response bytes and their frame start samples.

The optional MAC profile contains just these ten input frames and their timing. The replay schedules them relative to the firmware's transmission of the final LF in `at+rsi_mac?`. The UART receive interrupt delivers them to the firmware. The runner observes the next command in the controller's USARTF0 DATA writes. The capture, the profile, and the module address are local.

In an isolated run of the firmware response parser, the reader consumed all ten bytes, returned 1, and copied the six address bytes to SRAM `0x4332–0x4337`. The first continuous boot with the reply then reached `MULS R25,R24` at word PC `0x011BCF`. The interpreter now supports this signed multiply across R16–R31. A regression checks the result and flags for all 65,536 operand byte pairs. [Microchip MULS flags and timing](https://onlinedocs.microchip.com/oxy/GUID-0B644D8F-67E7-49E6-82C9-1B2B9ABE6A0D-en-US-23/GUID-B22487D4-EA2F-4C25-AED9-FCF47339ABC6.html)

BrewControl issued `at+rsi_fwversion?\r\n` as its next command in the continuous handshake-timed replay. All six address bytes matched in application SRAM, the module-detected flag at `0x2BC1` was set, and the retry count at `0x418D` was zero. The receiver had read all 101 bytes before the first byte of the version query went to USARTF0. The UART accepted the nineteenth and final byte at clock 256,024,074, and the next word PC was `0x01343C`. This offline run ends at the query. The version reply is available in the board capture for a subsequent replay.

The replay timed from the tenth probe reached the same word PC at clock 252,562,585. It produced the same command, matched all six bytes in SRAM, and recorded zero retries. All 654 Node regressions, four firmware comparison tests, and the export test passed. The strict, erased, and timed reference resets each matched on both executions. The separate historical LDS timing probe reproduced its one-clock result against a two-clock expectation.

Create the private MAC profile once. Supply your local paths to the released firmware and the decoded MCP79412 profile, and choose a fresh run directory. [Cold-start inputs](MAIN-MENU-STARTUP-RESULTS.md)

```powershell
python scripts/read-wifi-mac-capture.py private/wifi-start.sr private/wifi-mac-response.json
node verification/menu/capture-cold-menu.mjs ./BrewControl-1-1-27.hex private/captured-profile.json private/wifi-mac-run --wifi-startup handshake --wifi-mac-response private/wifi-mac-response.json
```

The follow-up experiment replays the measured version and configuration replies and tests the first firmware HTTP request against a local receiver. [Version reply and loopback experiment](WIFI-LOOPBACK-POST.md)
