# Den Emulator als zweiten Braumeister in Home Assistant verwenden

Der virtuelle Braumeister bekommt eine eigene, 16-stellige Geräte-ID mit `02` am Anfang. Die Firmware sendet Temperatur, Bildschirm und Rezeptplätze an den Geräteeingang der Braumeister Bridge. In der Antwort erhält sie Menütasten und Rezeptaufträge. Die HEX-Datei bleibt im Browser.

## WLAN am Notebook ausprobieren

Im Bedienfeld unter **WLAN-Modul** die Option **Virtuelles WLAN** auswählen, die eigene HEX laden und **Starten** drücken. Läuft bereits ein Sud, übernimmt **Reset** die Auswahl beim Neustart. Das simulierte Netz heißt **BrewLab**. Für diesen Modus genügt der Browser. [Bedienfeld öffnen](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/?board=braumeister)

## Die Firmware mit einer Bridge verbinden

1. Für einen isolierten Probelauf eine lokale Test-Bridge mit `forward_to_cloud: false` verwenden. Die im Paralleltest verwendete Beta-Bridge `0.5.1-beta.16` unterstützt eigene Einstellungen je Geräte-ID. Die Adresse ihres **HTTP-Geräteeingangs** bereithalten. Der Standardport dafür ist 80. [Bridge-Konfiguration](https://github.com/DanielP-1337/ha-speidel-braumeister/blob/beta/braumeister_bridge/DOCS.md#several-braumeisters-on-one-bridge)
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

   Öffne die vom Relay ausgegebene Adresse, starte deine HEX und warte auf **Bridge antwortet**. Kopiere die **Virtuelle Geräte-ID** aus dem Bedienfeld. Wenn deine Bridge `device_settings` anbietet, trage dort die ID mit `forward_to_cloud: false` ein und starte die Bridge-App nach dem Speichern neu. Weitere Kessel erben die globalen Einstellungen, bis sie einen eigenen Eintrag erhalten. Bei Bridge-Versionen mit nur einem globalen Cloud-Schalter gilt dieser für alle Geräte.
2. **Einstellungen → Geräte & Dienste → Speidel Braumeister → Add device** öffnen. **Local Bridge only (no cloud)** aktivieren, **Username** und **Password** leer lassen und **Submit** wählen.
3. Im Dialog **Local Braumeister** bei **Name** beispielsweise **Braumeister Emulator** eingeben und unter **Device ID / existing Machine UUID** die oben angezeigte virtuelle ID auswählen. Steht dort nur der vorhandene Kessel, den Dialog schließen und nach dem ersten erfolgreichen Statusbericht erneut öffnen. Die Version `3.2.1-beta.17` lädt die Liste beim Öffnen und prüft die gewählte ID beim Speichern. [Geräteauswahl in 3.2.1-beta.17](https://github.com/DanielP-1337/ha-speidel-braumeister/blob/3.2.1-beta.17/custom_components/speidel_braumeister/config_flow.py)
4. Im HA-Dashboard die Entitäten dieses zweiten Geräts auswählen. Die Speidel-Integration liefert unter anderem Isttemperatur, Solltemperatur, Heizung, Pumpe und Prozessstatus. Für die Braumeister-Ansicht und die interaktiven Menütasten die Display Card und den Local Menu Companion auf den Emulator konfigurieren. Die Bridge-Option `control_enabled` aktiviert lokale Menütasten. [Speidel-Integration](https://github.com/omphteliba/ha-speidel-braumeister) · [Display Card](https://github.com/DanielP-1337/braumeister-display-card) · [Menu Companion](https://github.com/DanielP-1337/braumeister-menu-companion)

## Zwei Emulatoren parallel betreiben

Öffne dieselbe Relay-Adresse in zwei getrennten Browserprofilen und lade die HEX in beiden. Vergleiche unter **WLAN-Modul** die beiden virtuellen Geräte-IDs. Pro ID sollte genau ein Tab laufen. Zwei aktive Tabs mit derselben ID können verschiedene Teile eines Rezeptauftrags empfangen. Beim Test brach ein solcher Auftrag nach dem Leeren einer Liste ab. [Tastenmessungen, Rezeptbestände und Wiederherstellung](results/HA-BRIDGE-PARALLEL-EMULATORS.md)

## Rezepte mit HBAC übertragen

In der Bridge `recipe_write_enabled` aktivieren. Den Emulator im Hauptmenü mit ausgeschalteter Heizung und Pumpe laufen lassen. In HBAC **Braumeister Emulator** als Ziel wählen, die gewünschten Rezeptplätze zusammenstellen, die Bereitschaft prüfen und den Upload bestätigen. **Jeder Upload ersetzt alle Rezeptplätze des ausgewählten Geräts.** Die ID vor dem Bestätigen mit der Anzeige im Emulator vergleichen.

Die Bridge meldet zuerst die bestätigte Rezeptanzahl. `content_verification: matched` folgt, wenn die Firmware die geschriebenen Rezepte zurückgesendet hat und der Inhaltsvergleich übereinstimmt. Unter **Rezept** und **Braustart** sind die neuen Namen auf dem virtuellen Display verfügbar. [HBAC in Home Assistant](https://github.com/DanielP-1337/Homebrew-as-Code/blob/main/HBAC-HA.de.md)

## Den Test am Notebook wiederholen

Der Browsertest startet eine frische Original-Bridge auf zwei freien Loopback-Ports. Er prüft Status und Menütasten, schreibt ein Testrezept, wartet auf den Inhaltsvergleich und lädt die Seite erneut. Anschließend öffnet er **WiFi Setup** und prüft das angezeigte WLAN **BrewLab**. Ein zweites Browserprofil startet einen weiteren Kessel. Die Bridge muss beide Geräte mit eigenen IDs und ihren jeweiligen Rezepten auflisten.

Dafür die eigene HEX, das öffentliche `bridge.py` aus `braumeister_bridge/app/`, Python mit `aiohttp`, Node.js und Edge unter Windows bzw. Chrome unter Linux bereitstellen. Optional lässt sich als drittes Argument eine HBAC-JSON-Datei mit einem `recipes`-Array übergeben.

```powershell
npm ci --prefix verification/browser
node verification/browser/bridge.mjs "Pfad/zur/BrewControl-1-1-27.hex" "Pfad/zur/bridge.py"
```

Für den Hintergrundtest zusätzlich `BRIDGE_TEST_BACKGROUND_CHROME` auf den Pfad zu Chrome setzen. Der Test startet ein temporäres Browserprofil, lässt die Firmware bei **1×** fünf Minuten in einem verdeckten Tab laufen und misst alle vier Hauptmenütasten samt Rückweg bis zur Bestätigung durch die Bridge.
