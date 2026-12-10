# Brewing screens

The original BrewControl 1.1.27 firmware drew these 320 × 240 screens. The first sequence follows a recipe through all five mash rests. The second follows a shorter recipe through the hop boil to “Brauvorgang beendet” (brewing complete). The remaining profiles show how the display responds to different temperatures and recipe data. [Firmware results and test inputs](../BREW-START-PROCESS-RESULTS.md)

The numbers beside the captions are firmware dispatcher states. Temperatures and recipes are emulator inputs. Each distinct image from the 80 saved checkpoints across 11 brew runs appears once. A separate earlier capture of the recipe list follows the gallery.

The archived PNGs preserve SPI byte order. The cyan buttons in these captures appear yellow on the emulated LCD when BrewControl sets its BGR bit.

## Recipe selection and pump priming

This continuous boot used a 72 °C mash-in target and a constant reading of 73.0 °C. The P indicator and the progress bar change while the priming message stays on the screen.

| Main menu at 73.0 °C · 101 | Select the 72 °C recipe · 2015 |
| --- | --- |
| ![Main menu at 73.0 °C](five-rests/main-menu.png) | ![Select the 72 °C recipe](five-rests/recipe-selection.png) |

| Confirm the water is in the kettle · 2030 | Pump priming starts · 2300 |
| --- | --- |
| ![Confirm the water is in the kettle](five-rests/water.png) | ![Pump priming starts](five-rests/priming.png) |

| Priming with the P indicator lit · 2310 | Last priming screen before heating · 2400 |
| --- | --- |
| ![Priming with the P indicator lit](five-rests/priming-pump-indicator.png) | ![Last priming screen before heating](five-rests/priming-before-heat.png) |

## Heating and adding the malt

Once the mash-in temperature is reached, the firmware asks for the malt and then asks the brewer to confirm that it has been added.

| Heating to a 72 °C target · 2410 | Heating with the P indicator lit · 2500 |
| --- | --- |
| ![Heating to a 72 °C target](five-rests/heating.png) | ![Heating with the P indicator lit](five-rests/heating-pump-indicator.png) |

| Mash-in temperature reached · 2510 | Add the malt · 2610 |
| --- | --- |
| ![Mash-in temperature reached](five-rests/mash-in.png) | ![Add the malt](five-rests/add-malt.png) |

| Confirm the malt was added · 2705 | First rest target appears on the confirmation screen · 2800 |
| --- | --- |
| ![Confirm the malt was added](five-rests/confirm-malt.png) | ![First rest target appears on the confirmation screen](five-rests/first-target.png) |

## Five timed mash rests

The recipe scheduled one minute at each of five successive targets. The panel first drew the heading for rest 1 and then enabled the check button as the hold began.

| Entering rest 1 at 63 °C · 2810 | Rest 1 at 63 °C · 2820 |
| --- | --- |
| ![Entering rest 1 at 63 °C](five-rests/first-rest-entry.png) | ![Rest 1 at 63 °C](five-rests/rest-1.png) |

| Rest 1 showing 1:00 elapsed · 2850 | Rest 2 at 64 °C · 2820 |
| --- | --- |
| ![Rest 1 showing 1:00 elapsed](five-rests/rest-1-elapsed.png) | ![Rest 2 at 64 °C](five-rests/rest-2.png) |

| Rest 3 at 65 °C · 2820 | Rest 4 at 66 °C · 2820 |
| --- | --- |
| ![Rest 3 at 65 °C](five-rests/rest-3.png) | ![Rest 4 at 66 °C](five-rests/rest-4.png) |

| Rest 5 at 67 °C · 2820 |
| --- |
| ![Rest 5 at 67 °C](five-rests/rest-5.png) |

## End of the mash

These four frames follow the fifth rest in the same boot. The last one is the boil confirmation at the end of this run.

| Pump pause to loosen the grain bed · 2900 | End of the mash rest · 2910 |
| --- | --- |
| ![Pump pause to loosen the grain bed](five-rests/pump-pause.png) | ![End of the mash rest](five-rests/rest-ended.png) |

| Remove the malt pipe · 2930 | Start hop boiling? · 2960 |
| --- | --- |
| ![Remove the malt pipe](five-rests/remove-malt-pipe.png) | ![Start hop boiling?](five-rests/confirm-boil.png) |

## Hop boiling and completion

A separate cold boot skipped the five zero-minute rests. Its one-minute boil used a 67 °C target and a constant 73.0 °C input. The last key press confirmed the boil.

| Start hop boiling on the short recipe · 2960 | Hop boil temperature and timer · 3010 |
| --- | --- |
| ![Start hop boiling on the short recipe](one-minute-boil/confirm-boil.png) | ![Hop boil temperature and timer](one-minute-boil/boil.png) |

| Remove the lid at 0:07 elapsed · 3070 | Remove-the-lid screen at 1:04 elapsed · 3400 |
| --- | --- |
| ![Remove the lid at 0:07 elapsed](one-minute-boil/remove-lid.png) | ![Remove-the-lid screen at 1:04 elapsed](one-minute-boil/boil-elapsed.png) |

| Brewing complete · 3450 |
| --- |
| ![Brewing complete](one-minute-boil/brew-complete.png) |

## Additional test profiles

<details>
<summary>20.0 °C reading with a 63 °C target</summary>

This recipe ran all five pump-priming cycles before requesting heat. The separate cold-start runner drew identical pixels at the first four checkpoints.

| Main menu at 20.0 °C · 101 | Select the 63 °C recipe · 2015 |
| --- | --- |
| ![Main menu at 20.0 °C](cold-start-63c/main-menu.png) | ![Select the 63 °C recipe](cold-start-63c/recipe-selection.png) |

| Water confirmation at 20.0 °C · 2030 | Start pump priming · 2300 |
| --- | --- |
| ![Water confirmation at 20.0 °C](cold-start-63c/water.png) | ![Start pump priming](cold-start-63c/priming.png) |

| Priming with the P indicator lit · 2310 | Final priming display · 2400 |
| --- | --- |
| ![Priming with the P indicator lit](cold-start-63c/priming-pump-indicator.png) | ![Final priming display](cold-start-63c/end-of-priming.png) |

| Heating with a 63 °C target · 2410 |
| --- |
| ![Heating with a 63 °C target](cold-start-63c/heating.png) |

</details>

<details>
<summary>90.0 °C reading with a 95 °C target</summary>

At this starting temperature the panel displayed the pump cutoff notice. A second cold-start runner reproduced all six screens.

| Main menu at 90.0 °C · 101 | Select the 95 °C recipe · 2015 |
| --- | --- |
| ![Main menu at 90.0 °C](hot-start-95c/main-menu.png) | ![Select the 95 °C recipe](hot-start-95c/recipe-selection.png) |

| Water confirmation at 90.0 °C · 2030 | Priming message before the cutoff notice · 2300 |
| --- | --- |
| ![Water confirmation at 90.0 °C](hot-start-95c/water.png) | ![Priming message before the cutoff notice](hot-start-95c/priming.png) |

| Pump cutoff notice · 2400 | Heating toward 95 °C · 2410 |
| --- | --- |
| ![Pump cutoff notice](hot-start-95c/pump-cutoff.png) | ![Heating toward 95 °C](hot-start-95c/heating.png) |

</details>

<details>
<summary>Temperature rising to 92.0 °C</summary>

The synthetic input changed after the first heat request. The panel reached 92.0 °C and redrew the mash-in screen while handling the hot-pump interlock.

| Select the 92 °C recipe · 2015 | Water confirmation with a 92 °C target · 2030 |
| --- | --- |
| ![Select the 92 °C recipe](warmup-92c/recipe-selection.png) | ![Water confirmation with a 92 °C target](warmup-92c/water.png) |

| Priming message · 2300 | Pump cutoff notice · 2400 |
| --- | --- |
| ![Priming message](warmup-92c/priming.png) | ![Pump cutoff notice](warmup-92c/pump-cutoff.png) |

| Heating at a 90.0 °C reading · 2410 | Heating screen at 92.0 °C · 2500 |
| --- | --- |
| ![Heating at a 90.0 °C reading](warmup-92c/heating.png) | ![Heating screen at 92.0 °C](warmup-92c/target.png) |

| Mash-in temperature reached · 2510 | Mash-in screen during redraw · 2501 |
| --- | --- |
| ![Mash-in temperature reached](warmup-92c/mash-in.png) | ![Mash-in screen during redraw](warmup-92c/mash-in-redraw.png) |

</details>

<details>
<summary>90.0 °C reading with a 72 °C mash-in target</summary>

This profile included one timed rest. The pump cutoff appeared while the first rest was active. The run later waited at the boil prompt.

| Mash-in target reached at 90.0 °C · 2510 | Confirm the malt addition · 2705 |
| --- | --- |
| ![Mash-in target reached at 90.0 °C](hot-mash/mash-in.png) | ![Confirm the malt addition](hot-mash/confirm-malt.png) |

| Pump cutoff during the first rest · 2820 | Boil confirmation after the first rest · 2960 |
| --- | --- |
| ![Pump cutoff during the first rest](hot-mash/rest-pump-cutoff.png) | ![Boil confirmation after the first rest](hot-mash/confirm-boil.png) |

</details>

<details>
<summary>Second recipe slot after EEPROM migration</summary>

The highlighted second slot kept its name, “Testrezept 72C”. In this deliberately mismatched EEPROM layout the firmware loaded a target of 0 °C.

| Water confirmation with a 0 °C target · 2030 | Priming message for the second slot · 2300 |
| --- | --- |
| ![Water confirmation with a 0 °C target](second-slot/water.png) | ![Priming message for the second slot](second-slot/priming.png) |

| Pump cutoff for the second slot · 2400 | Heating screen with a 0 °C target · 2410 |
| --- | --- |
| ![Pump cutoff for the second slot](second-slot/pump-cutoff.png) | ![Heating screen with a 0 °C target](second-slot/heating.png) |

| The firmware reports 0.0 °C reached · 2510 |
| --- |
| ![The firmware reports 0.0 °C reached](second-slot/mash-in.png) |

</details>

<details>
<summary>Erased recipe and temperature data</summary>

With erased internal data, the panel displayed the 999.5 °C sensor sentinel and a −1 °C setpoint. The same three images appeared in the second startup trial.

| Main menu with the sensor sentinel · 101 | First recipe in the default list · 2015 |
| --- | --- |
| ![Main menu with the sensor sentinel](erased-eeprom/main-menu.png) | ![First recipe in the default list](../menu-screens/pf6-brew-start.png) |

| Water confirmation for Automatik1 · 2030 |
| --- |
| ![Water confirmation for Automatik1](erased-eeprom/water.png) |

</details>

## Earlier recipe selection

In an earlier foreground capture, a PF6 press opened the first recipe. Transparent areas are pixels the captured drawing sequence did not write. The erased-recipe profile above shows the same selection after a full power-on display capture.

![Earlier recipe selection with the first recipe highlighted](earlier-recipe-list/foreground.png)

<details>
<summary>All 80 brew-run checkpoints by input profile</summary>

Each link opens the PNG for that checkpoint. Repeated links indicate identical pixels.

| Input profile | Dispatcher states and numbered rests |
| --- | --- |
| Five one-minute rests | [101](five-rests/main-menu.png) · [2015](five-rests/recipe-selection.png) · [2030](five-rests/water.png) · [2300](five-rests/priming.png) · [2310](five-rests/priming-pump-indicator.png) · [2400](five-rests/priming-before-heat.png) · [2410](five-rests/heating.png) · [2500](five-rests/heating-pump-indicator.png) · [2510](five-rests/mash-in.png) · [2610](five-rests/add-malt.png) · [2705](five-rests/confirm-malt.png) · [2800](five-rests/first-target.png) · [2810](five-rests/first-rest-entry.png) · [2820](five-rests/rest-1.png) · [rest 1](five-rests/rest-1.png) · [2850](five-rests/rest-1-elapsed.png) · [rest 2](five-rests/rest-2.png) · [rest 3](five-rests/rest-3.png) · [rest 4](five-rests/rest-4.png) · [rest 5](five-rests/rest-5.png) · [2900](five-rests/pump-pause.png) · [2910](five-rests/rest-ended.png) · [2930](five-rests/remove-malt-pipe.png) · [2960](five-rests/confirm-boil.png) |
| One-minute boil | [2960](one-minute-boil/confirm-boil.png) · [3010](one-minute-boil/boil.png) · [3070](one-minute-boil/remove-lid.png) · [3400](one-minute-boil/boil-elapsed.png) · [3450](one-minute-boil/brew-complete.png) |
| 20.0 °C input | [101](cold-start-63c/main-menu.png) · [2015](cold-start-63c/recipe-selection.png) · [2030](cold-start-63c/water.png) · [2300](cold-start-63c/priming.png) · [2310](cold-start-63c/priming-pump-indicator.png) · [2400](cold-start-63c/end-of-priming.png) · [2410](cold-start-63c/heating.png) |
| 90.0 °C input | [101](hot-start-95c/main-menu.png) · [2015](hot-start-95c/recipe-selection.png) · [2030](hot-start-95c/water.png) · [2300](hot-start-95c/priming.png) · [2400](hot-start-95c/pump-cutoff.png) · [2410](hot-start-95c/heating.png) |
| Warm-up to 92.0 °C | [101](hot-start-95c/main-menu.png) · [2015](warmup-92c/recipe-selection.png) · [2030](warmup-92c/water.png) · [2300](warmup-92c/priming.png) · [2400](warmup-92c/pump-cutoff.png) · [2410](warmup-92c/heating.png) · [2500](warmup-92c/target.png) · [2510](warmup-92c/mash-in.png) · [2501](warmup-92c/mash-in-redraw.png) |
| Hot mash | [2510](hot-mash/mash-in.png) · [2705](hot-mash/confirm-malt.png) · [2820](hot-mash/rest-pump-cutoff.png) · [2960](hot-mash/confirm-boil.png) |
| Second recipe slot | [101](hot-start-95c/main-menu.png) · [2015](hot-start-95c/recipe-selection.png) · [2005](hot-start-95c/recipe-selection.png) · [2030](second-slot/water.png) · [2300](second-slot/priming.png) · [2400](second-slot/pump-cutoff.png) · [2410](second-slot/heating.png) · [2500](second-slot/heating.png) · [2510](second-slot/mash-in.png) |
| Erased recipe | [101](erased-eeprom/main-menu.png) · [2015](../menu-screens/pf6-brew-start.png) · [2030](erased-eeprom/water.png) |
| Erased recipe, alternate startup selector | [101](erased-eeprom/main-menu.png) · [2015](../menu-screens/pf6-brew-start.png) · [2030](erased-eeprom/water.png) |
| Independent 20.0 °C boot | [101](cold-start-63c/main-menu.png) · [2015](cold-start-63c/recipe-selection.png) · [2030](cold-start-63c/water.png) · [2300](cold-start-63c/priming.png) |
| Independent 90.0 °C boot | [101](hot-start-95c/main-menu.png) · [2015](hot-start-95c/recipe-selection.png) · [2030](hot-start-95c/water.png) · [2300](hot-start-95c/priming.png) · [2400](hot-start-95c/pump-cutoff.png) · [2410](hot-start-95c/heating.png) |

</details>
