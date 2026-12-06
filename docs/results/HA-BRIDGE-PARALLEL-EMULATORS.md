# Two Braumeister emulators on one Home Assistant Bridge

On December 6, 2026, two Chrome profiles ran the same local BrewControl 1.1.27 HEX through one notebook relay and one Home Assistant Braumeister Bridge (version `0.5.1-beta.16`). Each profile reported its own device ID. Both IDs had cloud forwarding disabled and local controls and recipe uploads enabled. With one active tab per ID, all four menu keys and one recipe upload per emulator reached only the selected device.

## Menu keys

Both emulators started in the main menu (screen `101`). Home Assistant sent each key to A and then to B. After each opening, it sent the corresponding back action to the same device. Times are wall-clock seconds from sending the command until the Bridge confirmed it, the target reported the expected screen, and the other emulator sent a fresh status. They include polling time.

| Main menu key | Firmware screen | A open (s) | A back (s) | B open (s) | B back (s) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 · Settings | 8101 | 2.83 | 2.83 | 3.77 | 4.25 |
| 2 · Manual operation | 4006 | 2.35 | 3.29 | 4.70 | 2.82 |
| 3 · Brew start (recipe selection) | 2015 | 2.35 | 3.29 | 1.88 | 2.82 |
| 4 · Recipe list | 6010 | 3.30 | 2.82 | 4.24 | 3.29 |

During all eight openings and eight returns, the other emulator continued reporting screen `101`, idle pump and heater flags, and the same last command and recipe job. A separate check clicked all four buttons below the display card on A's existing HA dashboard, including each return. A reported the same four screens and B stayed in the main menu.

## Recipe uploads and firmware readback

Both devices started with one recipe, `Beispielsud`. The classic Bridge writes a complete ordered list. Before each upload, the test read both lists and checked that re-encoding the target's existing slots reproduced their firmware data exactly. It then appended one uniquely named recipe and sent the list from HA to the selected ID. Each test recipe mashed in at 38 °C, rested for 12 minutes at 66 °C, and boiled for 45 minutes at 100 °C with a hop addition five minutes before the end.

| Upload | A after firmware readback | B after firmware readback |
| --- | --- | --- |
| Add `HA Test A` to A | `Beispielsud`, `HA Test A` | `Beispielsud` |
| Add `HA Test B` to B | `Beispielsud`, `HA Test A` | `Beispielsud`, `HA Test B` |

Each Bridge job reported `confirmed`, two slots written, and `content_verification: matched` after the target firmware sent its list back. The original slot matched the saved recipe data on both devices. Both finished in the main menu with the pump and heater off. [Machine-readable measurements and recipe slot data](ha-bridge-parallel-2026-12-06.json)

## What happened with a duplicate device ID

During the initial attempt, an extra 4× tab shared A's profile and device ID with the intended 1× tab. The first upload cleared the extra tab's recipe list and then stopped with `state_changed` and zero slots written. The 1× tab still contained its original recipe.

The extra tab was isolated, its saved `Beispielsud` restored and its firmware readback verified as `matched`. That tab was then paused for the tests above. For parallel operation, use separate browser profiles, compare the virtual device IDs shown in the panels, and keep one active tab per ID. [Home Assistant setup](../HA-BRIDGE.de.md)

## Separate five-minute background check

On December 7, a separate local Bridge and a disposable Chrome 158.0.8127.108 profile ran the same firmware at 1×. The test kept another tab in front for 305 seconds and checked `document.hidden` before sending a key. On the first run, the Bridge returned `unconfirmed` for Settings. The test stopped at that key. [Background test](../../verification/browser/background-keys.mjs)

A second run used a fresh profile and Bridge after the Node suite had finished. These times run from posting the command to observing the Bridge's confirmation for that device.

| Action in the second run | Bridge result | Time to confirmation (s) |
| --- | --- | ---: |
| Open Settings | Confirmed | 3.71 |
| Return from Settings | Confirmed | 3.87 |
| Open Manual operation | Confirmed | 3.74 |
| Return from Manual operation | Confirmed | 3.97 |
| Open recipe selection | Confirmed | 2.82 |
| Return from recipe selection | `unconfirmed` | — |

The second run stopped before the recipe-list key. In both runs the Bridge fixture had already confirmed a recipe upload, matched its firmware readback, found the recipe again after reload, and observed the return from Wi-Fi Setup to the main menu. The Pages browser smoke test also passed in Edge, and all 690 synthetic tests passed on Node.js 24.19.0.
