# Ein kompletter Testsud mit Braumeister Bridge 0.7.0

Am 9. Dezember 2026 durchlief BrewControl 1.1.27 im Emulator einen Sud von der Rezeptauswahl über die Hopfengabe bis zu „Prost!“ und zurück ins Hauptmenü. Die Bridge bestätigte alle 16 unterschiedlichen Bedienaktionen. Im ursprünglichen Lauf brauchte die Hopfenquittung zwei Anfragen. Nach der Korrektur am Hopfenalarm genügte im vollständigen Vergleichslauf die erste Anfrage.

## Aufbau und Rezept

Der Test startete eine frische Bridge auf zwei lokalen Loopback-Ports. Über ihre API waren Menü, Programmsteuerung, Fernheizen und Rezeptübertragung freigegeben. Die Cloud-Weiterleitung war ausgeschaltet. Der Test verwendete das gleiche Board, Kesselmodell, virtuelle WLAN-Modul und HTTP-Relay wie das Browser-Bedienfeld. Der Testclient bediente die Bridge direkt über ihre HTTP-API. Sämtliche Statusmeldungen stammten von der laufenden HEX. [Quellstand der Bridge im Release v3.4.0](https://github.com/omphteliba/ha-speidel-braumeister/blob/v3.4.0/braumeister_bridge/app/bridge.py)

| Prüfstand | Wert |
| --- | --- |
| Emulator-Commit | `d14f8f2e6d0f7f72ca5863832ba576f2ca9d17d1` |
| Git-Blob der ausgeführten `bridge.py` | `d2bfb673af0edc2c8ac924cb95fa223e0bd34ba3` |
| SHA-256 der HEX-Datei | `c5cea66ff95f62b9e487559d9b2177b84956033854a54ea670a7927731c71847` |
| Testrezept | `Bridge Testsud`, ein Rezeptplatz, Rücklesen durch die Firmware mit `content_verification: matched` |
| Kessel | 10 Liter, Start bei 12 °C, 2.000 W simulierte Heizleistung |
| Maischen | Einmaischen bei 62 °C, eine Rast bei 66 °C für 2 Minuten |
| Kochen | 100 °C für 3 Minuten, eine Hopfengabe 1 Minute vor Ende |

## Bestätigte Befehle

Jede Zeile verbindet drei Beobachtungen aus demselben Lauf. Die Bridge lieferte eine Taste in der Antwort auf einen Firmware-POST, die Firmware meldete den Zielzustand, und `GET /api/control` meldete für diesen Befehl und diese Geräte-ID `confirmed`. Die Temperatur stammt aus der Statusmeldung im Zielzustand.

| Befehl an die Bridge | Taste | Firmware-Bildschirm vorher → nachher | Isttemperatur |
| --- | ---: | --- | ---: |
| `open_recipe_selection` | 3 | 101 → 2015 | 12 °C |
| `select_recipe` | 4 | 2015 → 2030 | 12 °C |
| `confirm_water_filled` | 4 | 2030 → 2300 | 12 °C |
| `acknowledge_mash_temperature` | 4 | 2510 → 2610 | 62 °C |
| `open_malt_confirmation` | 4 | 2610 → 2705 | 62 °C |
| `confirm_malt_added` | 4 | 2705 → 2810 | 62 °C |
| `acknowledge_rest_end` | 4 | 2910 → 2930 | 66 °C |
| `confirm_malt_pipe_removed` | 4 | 2930 → 2960 | 66 °C |
| `start_boil` | 4 | 2960 → 3010 | 66 °C |
| `request_program_pause` | 1 | 3010, `PH/000` → `ph/120` | 66 °C |
| `resume_program` | 4 | 3010, `ph/120` → `PH/000` | 66 °C |
| `confirm_lid_removed` | 4 | 3010, `qH/0D0` → `qH/000` | 96 °C |
| `acknowledge_hop_addition` | 4 | 3080 → 3070 | 100 °C |
| `acknowledge_brew_complete` | 4 | 3450 → 3510 | 100 °C |
| `confirm_whirlpool` | 4 | 3510 → 3610 | 100 °C |
| `finish_brewing` | 4 | 3610 → 101 | 100 °C |

Die Firmware zählte auf dem Rastbildschirm bis 119 von 120 Sekunden und auf dem Kochbildschirm bis 179 von 180 Sekunden, jeweils in der letzten Statusmeldung vor dem Phasenwechsel. Vom bestätigten Wasserstart bis zur bestätigten Rückkehr ins Hauptmenü vergingen **44:13 Minuten im Emulator und 7:35 Minuten Echtzeit**. Vier aufeinanderfolgende Statusmeldungen am Ende zeigten Hauptmenü `101`, Pumpe und Heizung aus (`ph`) sowie keinen Alarm (`000`). Auch der Heizausgang des Kesselmodells war aus.

## Zeitfenster bei der Hopfenquittung

Die Bridge wartet fünf Sekunden Echtzeit darauf, dass die Firmware einen vorgemerkten Befehl abholt. Im vollständigen Lauf lagen zwischen den ersten beiden Statusmeldungen mit Hopfenalarm **16,3 Sekunden Echtzeit**. Der erste Auftrag lief mit `expired` ab. Beim zweiten Auftrag stellte die Bridge nach **2,4 Sekunden** die Taste `$k=4` zu. Die nächste Statusmeldung bestätigte die Rückkehr zum Kochen, und der Alarm war gelöscht. Insgesamt ergaben 17 Aufträge 16 übertragene Tasten und 16 bestätigte Aktionen.

In einem Vorlauf waren vier unmittelbar nach Statusmeldungen eingereihte Hopfenquittungen vor der Zustellung abgelaufen. Die Kochuhr lief weiter und die Firmware meldete auch ohne Quittung das Brauende. Beim Übergang zum Whirlpool brach das erste Testskript beim Lesen einer noch unvollständigen Steuerdatei ab. Ein weiterer Anlauf wurde beim Programmstart wegen eines Initialisierungsfehlers des Testclients beendet. Für den vollständigen Lauf setzte ein separater API-Client die zeitkritischen Anfragen zwischen den Statusmeldungen ab. Er wartete beim Hopfen auf den Ablauf des ersten Auftrags, bevor er ihn erneut sendete. Die Zeitgrenzen der Bridge und die Firmware waren in allen Läufen identisch.

## Vergleich nach der Korrektur am Hopfenalarm

Im Zustand `3080` führte die interaktive Emulation jede wiederholte Abfrage der wartenden Bedienoberfläche einzeln aus. Zwei aufeinanderfolgende Alarmmeldungen lagen dadurch 6,45 simulierte Sekunden und 16,29 Sekunden Echtzeit auseinander. Der Hopfendialog verwendet jetzt dieselbe ereignisbegrenzte Wartefunktion wie der Kochbildschirm `3070`. Bei anstehenden Tasten-, Timer- oder WLAN-Ereignissen läuft die Firmware weiter. Ein Regressionstest prüft die Grenzen für das Zusammenfassen der Wartezeit im Zustand `3080`.

Für den direkten Vergleich lief das gleiche Rezept erneut vom kalten Kessel bis ins Hauptmenü. Der Client stellte `acknowledge_hop_addition` sofort bei der ersten Meldung `3080/qH/010` ein. Die nächste Meldung folgte **1,00 Sekunde Echtzeit** später und holte `$k=4` ab. **2,36 Sekunden nach dem Auftrag** meldete die Bridge `confirmed`, die Firmware `3070/qH/000`. Alle 16 Aufträge wurden beim ersten Versuch bestätigt. Der letzte Zustand war `101/ph/000` mit abgeschalteter Heizung und Pumpe.

Ein zweiter vollständiger Sud lief im lokalen Edge-Bedienfeld. Der Test wählte 16× für das Aufheizen und wechselte rund 29 Sekunden vor dem ersten Hopfenalarm auf **1×**. Die Bridge erhielt **1,18 Sekunden** nach der ersten Alarmmeldung den nächsten Status-POST und lieferte darin die Taste. **3,76 Sekunden nach dem ersten Auftrag** bestätigte sie die Quittung. Danach lief der Sud bei 16× über Brauende, Whirlpool und „Prost!“ ins Hauptmenü. Alle 16 Aktionen hatten genau einen Auftrag und eine Bestätigung.

In einem früheren Browserdurchlauf war die Hopfenquittung bei 1× ebenfalls erfolgreich. Am Brauende hatte der Testclient bereits bei Bildschirm `3450` quittiert, während die Firmware noch `pH` (Heizung an) meldete. Die Bridge lehnte dies mit HTTP 409 ab. Der abschließende Test wartete auf `3450/ph/010`, bevor er die Brauende-Bestätigung sendete.
