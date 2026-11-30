# Startup with partially known internal EEPROM

BrewControl 1.1.27 first requests its language setting at word PC `0x014E8C`, 61,988 clocks after reset. These runs use sparse synthetic inputs to examine what the firmware can execute before it needs another byte. Its table at flash byte `0xD49A` maps 0, 1, 2, and 3 to German, English, French, and Spanish. The local table-verification digest is `230007720309fafac2fad3529c09cd6d69e97762a51d0ff2306708646589ee06`.

Each reference starts at word PC zero with an Intel HEX input passed to `--eeprom-ihex`. For example, a synthetic file containing the two lines `:0100000000FF` and `:00000001FF` specifies a single zero byte at offset zero. All other offsets initially remain unknown. The original controller’s settings remain open.

## First language-selector byte at EEPROM offset 0x0000

All 256 possible first bytes were read into R24. With one known EEPROM byte, the next load requested offset 0x0001 at word PC 0x014E8D after 61,991 clocks.

The public discovery runner reproduced two sparse input profiles from reset. Each matched the first 46,741 strict-reset instructions. The stage passed 607 Node tests, four firmware comparisons, the export test, eleven historical traces and sixteen original-file checks. The strict, erased and timed resets each ran twice.

| Reference input | Next word PC | Clock | Unknown EEPROM offset |
| --- | --- | ---: | --- |
| zero | `0x014E8D` | 61,991 | `0x0001` |
| maximum | `0x014E8D` | 61,991 | `0x0001` |

Local native evidence SHA-256 `83ec49ab0a888f15c0e86ab87a31d89766da7d909e367b57c865d1be2e2a5ddf`.

## Complete language-selector word at EEPROM offsets 0x0000–0x0001

The AVR executed the language validation for every 16-bit input. It retained values 0 through 3. The other 65,532 values reached the default-language recovery path. Eight complete example runs proceeded to the next unknown EEPROM byte at offset 0x0006.

The public discovery runner reproduced two sparse input profiles from reset. Each matched the first 46,741 strict-reset instructions. The stage passed 607 Node tests, four firmware comparisons, the export test, eleven historical traces and sixteen original-file checks. The strict, erased and timed resets each ran twice.

| Reference input | Next word PC | Clock | Unknown EEPROM offset |
| --- | --- | ---: | --- |
| 0x0002 | `0x014E8C` | 62,046 | `0x0006` |
| 0xFFFF | `0x014E8C` | 110,127 | `0x0006` |

In 8 separate runs from reset, the SRAM word at 0x20E7 and the corresponding EEPROM word agreed. 4 kept the input value and 4 stored the recovery value 0.

Local native evidence SHA-256 `9bb480ec56bfcf5b59e97394ab7f254b5f23b199e99d75a85fc5f075cc20f7dc`.

## First setting byte at EEPROM offset 0x0006

The AVR read all 256 possible low setting bytes after each of eight language histories. Every one of the 2,048 cases next requested EEPROM offset 0x0007 at word PC 0x014E8D.

The public discovery runner reproduced two sparse input profiles from reset. Each matched the first 46,741 strict-reset instructions. The stage passed 609 Node tests, four firmware comparisons, the export test, eleven historical traces and sixteen original-file checks. The strict, erased and timed resets each ran twice.

| Reference input | Next word PC | Clock | Unknown EEPROM offset |
| --- | --- | ---: | --- |
| valid-zero | `0x014E8D` | 62,049 | `0x0007` |
| recovered-maximum | `0x014E8D` | 110,130 | `0x0007` |

Local native evidence SHA-256 `a95aac80fc41e81e72419e43bfa6a462b5a0ad0f145cab70202a2225abd248bc`.

## Setting validation at EEPROM offsets 0x0006–0x0007

All 65,536 words at offset 0x0006 were executed on each of 8 language histories. Values 0 through 8 took the retention branch. The remaining words entered the path that stores zero. Representative runs then requested offset 0x0008.

The public discovery runner reproduced two sparse input profiles from reset. Each matched the first 46,741 strict-reset instructions. The stage passed 609 Node tests, four firmware comparisons, the export test, eleven historical traces and sixteen original-file checks. The strict, erased and timed resets each ran twice.

| Reference input | Next word PC | Clock | Unknown EEPROM offset |
| --- | --- | ---: | --- |
| 0x0000 / 0x0000 | `0x014E8C` | 62,104 | `0x0008` |
| 0xFFFF / 0x8000 | `0x014E8C` | 158,266 | `0x0008` |

In 26 separate runs from reset, the SRAM word at 0x3578 and the corresponding EEPROM word agreed. 9 kept the input value and 17 stored the recovery value 0.

Local native evidence SHA-256 `606eb97514a841f42c2b40105dc5966e9cea362e19bd2609487dd0b659b261d0`.
