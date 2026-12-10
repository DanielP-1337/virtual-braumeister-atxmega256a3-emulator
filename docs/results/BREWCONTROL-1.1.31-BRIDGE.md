# BrewControl 1.1.31 with Braumeister Bridge 0.7.0

On 10 December 2026, the legacy Braumeister firmware 1.1.31 sent recipe reports (`rz`) and main-menu status (`bm_stat`, screen `101`, 12.0 °C) to a local Braumeister Bridge 0.7.0. The Bridge also confirmed opening and closing Settings when its command timeout was extended for the emulator. A test on a physical legacy Braumeister with its original WiFi module and the standard five-second timeout is still pending.

## Bridge results

Each run started the original HEX from reset with a virtual Redpine WiFi module and a fresh Bridge on loopback. The emulator's relay forwarded the firmware's POST bodies to the Bridge and returned its replies over the emulated UART. Cloud forwarding was disabled. The Bridge source was Git blob `d2bfb673af0edc2c8ac924cb95fa223e0bd34ba3` from release v3.4.0 of the Home Assistant integration. [Bridge source](https://github.com/omphteliba/ha-speidel-braumeister/blob/v3.4.0/braumeister_bridge/app/bridge.py)

| Firmware | Bridge command timeout | Observed result |
|---|---:|---|
| 1.1.27 | 5 s (default) | The Bridge received status and confirmed both Settings commands. |
| 1.1.31 | 5 s (default) | The Bridge received recipe reports and status. The queued `open_settings` command expired before pickup. |
| 1.1.31 | 90 s (diagnostic run) | The Bridge delivered `$k=1` for each command. The firmware reported Settings (`8101`) and then the main menu (`101`), confirming both transitions. |

In the five-second run, the two 1.1.31 status polls around the queued command were **1.88 simulated seconds** apart. They arrived **20.01 seconds** apart on the host. The Bridge uses wall time for its deadlines. The emulator executes 1.1.31 instruction by instruction, while 1.1.27 uses verified loop acceleration. The 90-second limit applied only to the separate diagnostic Bridge process.

## Cold boot and display

Both images came from Speidel Updater 1.2.5. In separate cold boots with the 20 L board, 12 °C water and WiFi disabled, both firmwares drew the complete German main menu. The Braumeister board now supports the mapped EEPROM stores used by 1.1.31 during startup. [Speidel's legacy firmware download](https://www.speidels-braumeister.de/de/service/downloads.html)

| Firmware | Complete main menu (simulated time) | SHA-256 of the Intel HEX file |
|---|---:|---|
| 1.1.27 | 27.42 s | `c5cea66ff95f62b9e487559d9b2177b84956033854a54ea670a7927731c71847` |
| 1.1.31 | 24.89 s | `592b57039b007b36ace3ab8129487716adefd0fecbe603870a6e9bc0bd2f041c` |

Both firmwares wrote `0x38EF` to LCD register `0x01`, setting the BGR bit. With that bit applied, the most frequent color in each of the four softkey backgrounds was yellow (`#FEF216`). All 76,800 pixels matched across the two versions.

![BrewControl 1.1.31 main menu at 12.0 °C with four yellow softkeys](brewcontrol-1.1.31-main-menu.png)
