# Minimum internal EEPROM inputs through the first factory calibration read

With marker 0xFF at internal EEPROM offset 0x0405, 327 initial bytes reproduced the complete instruction trace of the 4,096-byte erased profile. With marker 0xAA, 194 supplied bytes reproduced its separate full-image reference. Both profiles reached the read of ADCACAL0 at word PC 0x007A74.

| Marker at 0x0405 | Initial bytes required | Distinct bytes programmed by firmware | Instructions | Clocks |
| --- | ---: | ---: | ---: | ---: |
| `0xFF` | 327 | 193 | 2,872,988 | 4,706,500 |
| `0xAA` | 194 | 59 | 933,197 | 1,485,335 |

All supplied initial bytes were 0xFF except for the marker in the second profile. The two paths used the existing oscillator timing model. The factory calibration row was left unknown. The CPU stopped before completing its first read of signature offset 0x20.

## Required EEPROM byte offsets

- Marker `0xFF` uses 0x0000–0x000E, 0x0011, 0x0100–0x0187, 0x0220–0x023F, 0x0340–0x03C4, 0x0405, 0x0446–0x044E.
- Marker `0xAA` uses 0x0000–0x000E, 0x0011, 0x0100–0x0187, 0x0220–0x023F, 0x0405, 0x0446–0x044E.

Each minimal input was loaded from a synthetic Intel HEX file and run twice through the discovery engine. The complete instruction hash, data accesses, SRAM and resulting EEPROM contents matched the reference run with all bytes initialized. The validity masks record the smaller input separately.

For each supplied byte, a separate execution started from reset with that one byte unknown. All 521 omissions stopped at the first read of the omitted address with the expected PC, clock, CPU and SRAM. The minimum applies to the indicated firmware path and values. The contents of the physical controller remain unknown.

## Verification

609 Node tests, four firmware comparisons, the export check, eleven historical traces and sixteen original inputs passed. The strict, erased and timed reset controls each ran twice.

| Marker | Sparse Intel HEX SHA-256 | Completed instruction trace SHA-256 |
| --- | --- | --- |
| `0xFF` | `1be2bc8f844cf3ec9fbc18c4a6118e0a067fabd35c6f7e0312cc3153210882bd` | `a9f89bac40b9901364887be6353c169ef067cadf78e985b1196c4ab505cad79a` |
| `0xAA` | `54b4641c775294864f630170eb957495fb3c327452a9dfd0f98248d7a792584b` | `69259656493cbac69a8b972d8b8eb60ed2262ee58d831a0b13831b7e0c5085c8` |

## Factory ADC calibration bytes on two sparse EEPROM startup paths

Both 65,536-pair sweeps reached word PC 0x007A82 on the same nine-instruction path in their respective reset profiles. The firmware wrote the low byte to ADCA.CALL and the raw high byte to ADCA.CALH. The ADC committed the low 12 bits. Each of the 4,096 calibration words therefore occurred 16 times per profile.

| EEPROM marker | First signature read | Calibration committed | Stop before 0x013523 | Additional factory-byte pair |
| --- | ---: | ---: | ---: | --- |
| `0xFF` | 4,706,500 | 4,706,518 | 4,707,025 | `0x00 / 0x00` |
| `0xAA` | 1,485,335 | 1,485,353 | 1,485,860 | `0xFF / 0xFF` |

Six further executions began at reset with the minimal sparse inputs. The two 0x5A/0x03 executions per profile reproduced each other. An additional 0x00/0x00 or 0xFF/0xFF execution per profile reached the same PE2 input-history boundary. The native sweep establishes the calibration value and instruction timing through 0x007A82 for every possible pair. The later PE2 result covers the explicitly replayed pairs. [ADC calibration register behavior](ADCA-CAL-RESULTS.md)

609 Node regressions, four firmware comparisons, the export check, eleven historical traces and sixteen original inputs passed. Each strict, erased and timed reset ran twice.

## PE2 sensing and the first RTC write on two sparse startup profiles

The original absolute PE2 window covered the first stack push with EEPROM marker 0xFF. With marker 0xAA the interrupt decision occurred 3,221,165 clocks earlier. A synthetic high interval beginning when the firmware armed PE2 let each profile reach the first write to RTC address 0x6F.

| EEPROM marker | PE2 armed | First interrupt decision | Stop with the original 4,707,005–4,707,025 window | First open RTC address ACK with profile-relative high |
| --- | ---: | ---: | --- | --- |
| `0xFF` | 4,707,005 | 4,707,025 | `0x013524` at 4,707,026 | `0x0132B2` at 4,707,108 |
| `0xAA` | 1,485,840 | 1,485,860 | `0x013523` at 1,485,860 | `0x0132B2` at 1,485,943 |

Seventeen reset-vector runs per EEPROM profile compared the original interval, unknown PE2, and fifteen combinations of a start and an end around interrupt arbitration. A window starting one clock after the firmware enabled PE2 in INT0MASK left the first decision open on both profiles. The long comparison window covered the mask write through 160 clocks after the first arbitration. The controller attempted the write address 0xDE and waited for the peer response. All times are emulator clocks.

The independent discovery engine reran the profile-relative window twice and the original absolute window once for each marker. All six runs reproduced the first 46,741 strict instructions and the full sparse-profile prefix through the calibration read. 609 Node regressions, four firmware comparisons, the export check, eleven historical traces and sixteen original inputs passed. The three standard resets ran twice.

## Opening RTC write address 0xDE on two sparse EEPROM profiles

On both profiles, a NACK for the write address 0xDE ended the RTC transaction with STOP. The next external input was a reply to the first SPIC transaction at word PC `0x00FD24`. An ACK led to the first write data byte, the register offset 0x00.

| EEPROM marker | Clock before the response | Next stop with ACK | Next stop with NACK |
| --- | ---: | --- | --- |
| `0xFF` | 4,707,108 | `0x0132FB` at 4,710,071 | `0x00FD24` at 4,711,799 |
| `0xAA` | 1,485,943 | `0x0132FB` at 1,488,906 | `0x00FD24` at 1,490,634 |

Six native runs started at the reset vector. Each profile tested an unknown response, an ACK, and a NACK. The synthetic PE2 high interval began when each profile enabled sensing and lasted through 200,000 subsequent clocks. All reported stops fell inside that interval. The RTC replies on the physical board remain open.

The independent discovery engine ran both ACK cases twice and each NACK case once, including the 46,741-instruction strict prefix. 611 Node regressions, four firmware comparisons, the synthetic export test, eleven historical traces, and sixteen original inputs passed. The strict, erased, and timed resets each ran twice. Six additional reset runs on the CPU with BST support reproduced all six branches, including four independent discovery trace hashes.

## Opening RTC offset byte 0x00 on two sparse EEPROM profiles

On both profiles, a NACK for the offset byte 0x00 ended the RTC transaction with STOP. The next external input was a reply to the first SPIC transaction at word PC `0x00FD24`. An ACK led to the repeated write of address byte 0xDF (read direction).

| EEPROM marker | Clock before the response | Next stop with ACK | Next stop with NACK |
| --- | ---: | --- | --- |
| `0xFF` | 4,710,071 | `0x013312` at 4,713,042 | `0x00FD24` at 4,714,886 |
| `0xAA` | 1,488,906 | `0x013312` at 1,491,877 | `0x00FD24` at 1,493,721 |

Six native runs started at the reset vector. Each profile tested an unknown response, an ACK, and a NACK. The synthetic PE2 high interval began when each profile enabled sensing and lasted through 200,000 subsequent clocks. All reported stops fell inside that interval. The RTC replies on the physical board remain open.

The independent discovery engine ran both ACK cases twice and each NACK case once, including the 46,741-instruction strict prefix. 611 Node regressions, four firmware comparisons, the synthetic export test, eleven historical traces, and sixteen original inputs passed. The strict, erased, and timed resets each ran twice. Six additional reset runs on the CPU with BST support reproduced all six branches, including four independent discovery trace hashes.

## Opening RTC repeated read address 0xDF on two sparse EEPROM profiles

On both profiles, a NACK for the repeated read address 0xDF ended the RTC transaction with STOP. The next external input was a reply to the first SPIC transaction at word PC `0x00FD24`. With an ACK, the same ADDR instruction required the first read byte. The model requests that byte before it commits the repeated START.

| EEPROM marker | Clock before the response | Next stop with ACK | Next stop with NACK |
| --- | ---: | --- | --- |
| `0xFF` | 4,713,042 | `0x013312` at 4,713,042 | `0x00FD24` at 4,717,648 |
| `0xAA` | 1,491,877 | `0x013312` at 1,491,877 | `0x00FD24` at 1,496,483 |

Six native runs started at the reset vector. Each profile tested an unknown response, an ACK, and a NACK. The synthetic PE2 high interval began when each profile enabled sensing and lasted through 200,000 subsequent clocks. All reported stops fell inside that interval. The RTC replies on the physical board remain open.

The independent discovery engine ran both ACK cases twice and each NACK case once, including the 46,741-instruction strict prefix. 611 Node regressions, four firmware comparisons, the synthetic export test, eleven historical traces, and sixteen original inputs passed. The strict, erased, and timed resets each ran twice. Six additional reset runs on the CPU with BST support reproduced all six branches, including four independent discovery trace hashes.
