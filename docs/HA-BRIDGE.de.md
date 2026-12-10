# Den Emulator als zweiten Braumeister in Home Assistant verwenden

Diese Anleitung gilt für die stabile **Braumeister Bridge 0.7.0** und die Home-Assistant-Integration **Speidel Braumeister 3.4.0**. [Upstream-Release v3.4.0](https://github.com/omphteliba/ha-speidel-braumeister/releases/tag/v3.4.0)

Der virtuelle Braumeister bekommt eine eigene, 16-stellige Geräte-ID mit `02` am Anfang. Die Firmware sendet Temperatur, Bildschirm und Rezeptplätze an den Geräteeingang der Braumeister Bridge. In der Antwort erhält sie Menütasten und Rezeptaufträge. Die HEX-Datei bleibt im Browser.

Auch BrewControl 1.1.31 hat im Emulator Rezeptdaten und den Hauptmenüstatus an die Bridge 0.7.0 gemeldet. Bei dieser Firmware vergingen auf dem Testrechner 20 Sekunden zwischen zwei Statusmeldungen. Mit der regulären Fünf-Sekunden-Frist lief der Menüauftrag vor der Zustellung ab. Mit 90 Sekunden in der Testinstanz bestätigte die Bridge das Öffnen und Schließen der Einstellungen. Der Test am physischen Braumeister steht aus. [Messwerte und Vergleich mit 1.1.27](results/BREWCONTROL-1.1.31-BRIDGE.md)

## WLAN am Notebook ausprobieren

Im Bedienfeld unter **WLAN-Modul** die Option **Virtuelles WLAN** auswählen, die eigene HEX laden und **Starten** drücken. Läuft bereits ein Sud, übernimmt **Reset** die Auswahl beim Neustart. Das simulierte Netz heißt **BrewLab**. Für diesen Modus genügt der Browser. [Bedienfeld öffnen](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/?board=braumeister)

## Die Firmware mit einer Bridge verbinden

Die Bridge leitet Gerätemeldungen standardmäßig an MySpeidel weiter. Die Cloud-Weiterleitung und die Freigaben für Steuerung und Rezeptübertragung gelten für alle Geräte derselben Bridge. Soll ein echter Kessel weiter an MySpeidel melden, für den rein lokalen Emulatortest eine separate Bridge verwenden. [Bridge-Optionen in 0.7.0](https://github.com/omphteliba/ha-speidel-braumeister/blob/v3.4.0/braumeister_bridge/config.yaml)

1. Für einen rein lokalen Betrieb vor der ersten Statusmeldung des Emulators in der Bridge-App `forward_to_cloud: false` setzen, speichern und die App neu starten. Die Adresse ihres **HTTP-Geräteeingangs** bereithalten (`http_port`, standardmäßig 80).
2. Im Emulator-Checkout auf dem Notebook den folgenden Befehl mit Node.js 24 ausführen. In diesem Beispiel läuft die Test-Bridge auf Port 8080 desselben Rechners. Für die spätere HA-Anbindung dort den tatsächlichen Geräteeingang der HA-Bridge einsetzen.

   ```powershell
   node scripts/serve-pages.mjs --bridge http://127.0.0.1:8080
   ```

3. Die ausgegebene lokale URL öffnen. **Mit HA-Bridge verbinden** ist bereits ausgewählt. Alternativ auf GitHub Pages im Bedienfeld dieselbe Option wählen und dem Browser bei Bedarf den Zugriff auf das lokale Netzwerk erlauben. Das Relay lauscht ausschließlich auf dem Notebook an `127.0.0.1`, standardmäßig auf Port 4173. `--port` und das Feld **Relay-Port am Notebook** erlauben einen anderen Port.
4. Die HEX laden und starten. Unter **WLAN-Modul** auf **Bridge antwortet** warten. Die dort angezeigte Geräte-ID stammt aus der Anfrage der laufenden Firmware. Browserprofil und Seitenadresse bei späteren Sitzungen beibehalten, damit Gerätekennung und virtuelles EEPROM einschließlich der hochgeladenen Rezepte wieder zur Verfügung stehen.

## Zweites Gerät in Home Assistant hinzufügen

1. Der Emulator muss zuerst seine Statusdaten an die Bridge **auf deinem HA-System** schicken. Eine separate Test-Bridge auf dem Notebook führt ihre eigene Geräteliste. Läuft die HA-Bridge auf `homeassistant.local` mit dem Standard-Geräteport 80, starte das Relay am Notebook so. Bei einem abweichenden `http_port` ergänze diesen am Hostnamen. Port 8123 öffnet die HA-Oberfläche.

   ```powershell
   node scripts/serve-pages.mjs --bridge http://homeassistant.local
   ```

   Öffne die vom Relay ausgegebene Adresse, starte deine HEX und warte auf **Bridge antwortet**. Kopiere die **Virtuelle Geräte-ID** aus dem Bedienfeld.
2. Unter **Einstellungen → Geräte & Dienste → Speidel Braumeister** einen weiteren Eintrag hinzufügen. Für das klassische WLAN-Modul des Emulators **Nur lokale Bridge (ohne Cloud)** wählen, **Benutzername** und **Passwort** leer lassen und bestätigen.
3. Im Dialog **Lokaler Braumeister** bei **Name** beispielsweise **Braumeister Emulator** eingeben und unter **Geräte-ID / vorhandene Machine UUID** die kopierte ID auswählen. Fehlt sie, den Dialog nach dem ersten erfolgreichen Statusbericht an die HA-Bridge erneut öffnen. Die Integration liest die Geräteliste beim Öffnen und prüft die Auswahl beim Speichern. [Lokale Einrichtung in 3.4.0](https://github.com/omphteliba/ha-speidel-braumeister/blob/v3.4.0/docs/local-bridge-mode.md)
4. Im HA-Dashboard die Entitäten dieses zweiten Geräts auswählen. Die Speidel-Integration liefert unter anderem Isttemperatur, Solltemperatur, Heizung, Pumpe und Prozessstatus. Für die Braumeister-Ansicht und die interaktiven Menütasten die Display Card und den Local Menu Companion auf den Emulator konfigurieren. [Speidel-Integration](https://github.com/omphteliba/ha-speidel-braumeister/tree/v3.4.0) · [Display Card](https://github.com/DanielP-1337/braumeister-display-card) · [Menu Companion](https://github.com/DanielP-1337/braumeister-menu-companion)

## Einen Sud über die Bridge steuern

Mit `control_enabled: true` lassen sich über die lokale Bridge-API Menüs bedienen und Hopfenalarme quittieren. Für den Programmstart, das Fortsetzen nach einer Pause und den Start des Kochens zusätzlich `program_control_enabled: true` und `allow_remote_heating: true` setzen. Alle drei Optionen sind standardmäßig ausgeschaltet. Änderungen in der Bridge-App speichern und die App neu starten. [Programmsteuerung in Bridge 0.7.0](https://github.com/omphteliba/ha-speidel-braumeister/blob/v3.4.0/braumeister_bridge/app/bridge.py#L817-L865)

Beim vollständigen Testsud mit BrewControl 1.1.27 lief der auf GitHub Pages veröffentlichte Emulator vom Kochbeginn bis zur Hopfenquittung bei **1×**. Die Bridge lieferte die Taste **2,80 s** nach Eingang des Auftrags. **2,64 s** später bestätigte sie die Hopfengabe beim ersten Versuch, insgesamt **5,44 s** nach dem Auftrag. [Testbericht mit den Messzeiten des 1×-Laufs auf GitHub Pages](results/HA-BRIDGE-0.7.0-TESTSUD.de.md#hopfenquittung-auf-github-pages-bei-1)

## Zwei Emulatoren parallel betreiben

Öffne dieselbe Relay-Adresse in zwei getrennten Browserprofilen und lade die HEX in beiden. Vergleiche unter **WLAN-Modul** die beiden virtuellen Geräte-IDs. Pro ID sollte genau ein Tab laufen. Zwei aktive Tabs mit derselben ID können verschiedene Teile eines Rezeptauftrags empfangen. Im früheren Paralleltest mit einer Beta-Bridge brach ein solcher Auftrag nach dem Leeren einer Liste ab. [Tastenmessungen, Rezeptbestände und Wiederherstellung](results/HA-BRIDGE-PARALLEL-EMULATORS.md)

## Rezepte mit HBAC übertragen

In der Bridge-App `recipe_write_enabled: true` setzen, speichern und die App neu starten. Den Emulator im Hauptmenü mit ausgeschalteter Heizung und Pumpe laufen lassen. In HBAC **Braumeister Emulator** als Ziel wählen, die gewünschten Rezeptplätze zusammenstellen, die Bereitschaft prüfen und den Upload bestätigen. **Jeder Upload ersetzt alle Rezeptplätze des ausgewählten Geräts.** Die ID vor dem Bestätigen mit der Anzeige im Emulator vergleichen.

Die Bridge meldet zuerst die bestätigte Rezeptanzahl. `content_verification: matched` folgt, wenn die Firmware die geschriebenen Rezepte zurückgesendet hat und der Inhaltsvergleich übereinstimmt. Unter **Rezept** und **Braustart** sind die neuen Namen auf dem virtuellen Display verfügbar. [HBAC in Home Assistant](https://github.com/DanielP-1337/Homebrew-as-Code/blob/main/HBAC-HA.de.md)

## Menütasten und Rezeptübertragung am Notebook testen

Der Browsertest startet eine frische Original-Bridge auf zwei freien Loopback-Ports. Er prüft Status und Menütasten, schreibt ein Testrezept, wartet auf den Inhaltsvergleich und lädt die Seite erneut. Anschließend öffnet er **WiFi Setup** und prüft das angezeigte WLAN **BrewLab**. Ein zweites Browserprofil startet einen weiteren Kessel. Die Bridge muss beide Geräte mit eigenen IDs und ihren jeweiligen Rezepten auflisten.

Dafür die eigene HEX, `bridge.py` aus der stabilen Bridge-Version, Python mit `aiohttp`, Node.js und Edge unter Windows bzw. Chrome unter Linux bereitstellen. Optional lässt sich als drittes Argument eine HBAC-JSON-Datei mit einem `recipes`-Array übergeben. [bridge.py für 0.7.0](https://github.com/omphteliba/ha-speidel-braumeister/blob/v3.4.0/braumeister_bridge/app/bridge.py)

```powershell
npm ci --prefix verification/browser
node verification/browser/bridge.mjs "Pfad/zur/BrewControl-1-1-27.hex" "Pfad/zur/bridge.py"
```

Für den Hintergrundtest zusätzlich `BRIDGE_TEST_BACKGROUND_CHROME` auf den Pfad zu Chrome setzen. Der Test startet ein temporäres Browserprofil, lässt die Firmware bei **1×** fünf Minuten in einem verdeckten Tab laufen und misst alle vier Hauptmenütasten samt Rückweg bis zur Bestätigung durch die Bridge.
