# Virtuelle mvBlueFOX am ATxmega256A3

Die Simulation läuft zu Hause ohne Kamera und ohne installierten Kameratreiber. Der Browser erzeugt ein Prüfteil oder liest Bilder aus Dateien. Der emulierte ATxmega löst die Aufnahme aus, liest den mittleren Grauwert im Messfeld und entscheidet über die Freigabe. Die [AVR-Firmware](inspect.S) startet am Resetvektor.

Für den **USB-Test** gibt es ein separates [USB/IP-Gerät mit Windows-Anleitung](USB.de.md). Der Befehl `node examples/bluefox/usb.mjs --self-test --save` startet einen lokalen Testhost und speichert vier über USB/IP gelesene Bilder. Browser und USB-Test verwenden dasselbe Modell, laufen aber unabhängig voneinander.

## In zwei Minuten ausprobieren

[Virtuelle Kamera auf GitHub Pages öffnen](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/?board=bluefox) oder im XMEGA-Labor unter **Platinenmodell** die Option **mvBlueFOX · Virtuelle Kamera** wählen.

Für den lokalen Betrieb im Projektverzeichnis mit Node.js 24 starten.

```powershell
node scripts/serve-pages.mjs
```

[Kamera im lokalen XMEGA-Labor öffnen](http://127.0.0.1:4173/?board=bluefox). Bei abweichendem Port die vom Server ausgegebene Adresse aufrufen und **mvBlueFOX · Virtuelle Kamera** auswählen. Die Demo startet automatisch, wenn der Tab sichtbar ist.

1. Lass **Werkstück**, **Mono8**, **2 × 2** und **4 ms** eingestellt. Das Quadrat liegt über der dunklen Bohrung. Der Grauwert beträgt 25 und die Firmware gibt das Werkstück frei.
2. Stell **Bohrungsversatz** auf **96 px**. Das Quadrat liegt jetzt auf Metall. Bei Grauwert 188 und Grenze 100 sperrt die Firmware. Bei Grenze 188 bleibt sie gesperrt. Ab 189 gibt sie das Teil frei.
3. Wähle **Pause**, ändere einen Parameter und drücke **Einzelaufnahme**. Die Demo läuft bis zum Ergebnis des nächsten neu ausgelösten Bildes. **Einzelschritt** führt dagegen genau einen AVR-Schritt aus. Eine bereits laufende Aufnahme behält ihre bisherigen Einstellungen.
4. Entferne den Haken bei **Verbunden** und löse eine Einzelaufnahme aus. Nach etwa 50 ms simulierter Zeit setzt die Firmware PD1. Ein alter Messwert führt zu keiner neuen Freigabe. Setze den Haken wieder und löse erneut aus.
5. Für einen zweiten Fehlerfall wähle **40 ms** Belichtungszeit. Die Kamera antwortet zu spät. Bei **4 ms** ist das Ergebnis wieder rechtzeitig verfügbar.

Die Anzeige **Letztes Ergebnis** hält die zuletzt an PD2 gemeldete Entscheidung fest. Das Bild zeigt die letzte fertige Aufnahme. Im Einzelschritt oder nach einer Zeitüberschreitung können beide zu unterschiedlichen Triggern gehören. Die Demo verwendet die Uhr des emulierten Prozessors. Auf langsamen Rechnern kann der Ablauf länger dauern. Ein ausgeblendeter Tab pausiert das Kameraboard.

## Eigene Aufnahmen und Farbtest

- **Bilder öffnen** liest 1 bis 16 PNG- oder JPEG-Dateien mit höchstens 12 MiB je Datei. Die Dateien werden in der vom Browser gelieferten Reihenfolge abgespielt. Pro akzeptiertem Trigger wird ein Bild gewählt. Auf das letzte folgt wieder das erste. Die Bilder bleiben im Tab. Ein Wechsel zu einem anderen Board oder das Schließen des Tabs verwirft die Bildfolge. **Reset** erhält die Einstellungen und beginnt wieder mit dem ersten Bild.
- Das Bild wird proportional in 640 × 480 Pixel eingepasst. Freie Ränder und Transparenz werden schwarz hinterlegt und zählen bei der Messung mit. Für eine vergleichbare Prüfung zu Hause und am Arbeitsplatz eignen sich freigegebene Testbilder mit demselben Ausschnitt und gleichbleibender Beleuchtung.
- Ein Klick setzt das Messfeld. Die Pfeiltasten bewegen es um zwei Sensorpixel, mit Umschalt um 16. Eingabe oder **Zentrieren** setzt es zurück. Das Feld ist 48 × 48 Sensorpixel groß und liegt unabhängig vom Binning über demselben Bildausschnitt. **PNG speichern** exportiert das letzte verarbeitete Bild ohne Markierung.
- Mit **Farbbalken** und **Bayer GRBG → RGB** werden die Farben sichtbar. Wechsle zwischen **1 × 1** und **2 × 2**, um die Ausgabemaße von 640 × 480 und 320 × 240 zu vergleichen. Bei importierten RGB-Bildern erzeugt das Modell ein neues Bayer-Mosaik. Ein bereits aufgezeichnetes Sensor-Rohbild mit eigener Bayer-Phase benötigt eine separate Dekodierung.

## Schnittstelle für eigene Firmware

**HEX-Datei öffnen** lädt eigene ATxmega256A3-Firmware im Intel-HEX-Format und hält sie zunächst an. **Demo laden** stellt `inspect.hex` wieder her. Die Einzelaufnahme ist an die Ergebnisleitung der mitgelieferten Demo gebunden und deshalb nur für diese verfügbar.

| Port | Aus Sicht des AVR | Bedeutung im virtuellen Aufbau |
| --- | --- | --- |
| PC0 | Ausgang | Eine steigende Flanke startet die Aufnahme und löscht die Bereitschaft. Ein weiterer Trigger während einer Aufnahme wird verworfen. |
| PC1 | Eingang | High signalisiert einen neuen Messwert. Die Leitung bleibt bis zum nächsten angenommenen Trigger oder bis zur Trennung aktiv. |
| PA0–PA7 | Eingang | Mittlerer Grauwert von 0 bis 255 bei aktivem PC1. Vorher ist der Bus null. |
| PB0–PB7 | Eingang | Grenzwert, den der virtuelle Aufbau bei der Auslösung übernimmt. |
| PD0 | Ausgang | Freigabe bei Grauwert kleiner als Grenzwert. |
| PD1 | Ausgang | Zeitüberschreitung. Die Demo setzt in diesem Fall PD0 auf Low. |
| PD2 | Ausgang | Die steigende Flanke übernimmt PD0 und PD1 in die Ergebnisanzeige. |

Die Pinbelegung gehört zum [virtuellen Board](../../boards/bluefox/board.mjs). Sie beschreibt keine Verdrahtung der realen USB-Kamera. Die Bildverarbeitung übernimmt ein simulierter PC. Die Firmware erhält nur den Messwert. Für eigene Programme stehen die Funktionen der [Timer-Platine](../../src/timer-board.mjs) zur Verfügung. Nicht modellierte Zugriffe halten die Ausführung mit Diagnose an.

## Welche Kamerafunktionen nachgebildet werden

Als Beispiel dient die **mvBlueFOX-220** mit 640 × 480 Pixeln. Balluff führt unter der Bezeichnung **IGC** auch Kameras mit CMOS-Sensor. Das Typenschild entscheidet, welche Sensordaten für das reale Gerät gelten. [Balluff-Modellübersicht](https://assets.balluff.com/MV_Manuals/online/mvBlueFOX/mvBF_page_introduction.html)

- Das [Sensormodell](../../boards/bluefox/sensor.mjs) verwendet 8 Bit je Kanal. Die Helligkeit steigt linear mit der Belichtungszeit, bei 4 ms entspricht sie dem Eingang. Werte oberhalb von 255 werden begrenzt. Das Farbmodell rekonstruiert ein GRBG-Mosaik durch bilineare Interpolation mit geglättetem Grünkanal. Das optionale Binning mittelt digital je vier Nachbarpixel pro Kanal nach der Rekonstruktion. Die Ladungssummierung auf einem realen CCD, Rauschen und Objektivfehler sind nicht modelliert. [Balluff-Sensorübersicht](https://assets.balluff.com/MV_Manuals/online/mvBlueFOX/mvBC_page_sensors.html)
- Das [Zeitmodell](../../boards/bluefox/camera.mjs) nimmt sequenzielle Aufnahmen mit 24 MHz Pixeltakt an. Es addiert 10 µs Triggerzeit, 32 µs Transfer, 480 aktive Zeilen zu 32 µs, 30 weitere Zeilen zu 1,6 µs und 32 µs Wartezeit. Damit wird PC1 nach der eingestellten Belichtungszeit plus 15,482 ms aktiv. Bei 4 ms Belichtung folgt der Bericht der Demo an PD2 nach etwa 19,49 ms. USB-Übertragung, Treiber und die Rechenzeit eines realen PCs sind ausgeklammert. [Balluff-Timing der Baureihe 220](https://assets.balluff.com/MV_Manuals/online/mvBlueFOX/CCD640_section_1_1.html)
- Die Demo löst bei 2 MHz CPU-Takt über TCC0 alle 100 ms aus. Im Dauerlauf fasst das Board die Sprünge der leeren Hauptschleife bis zum nächsten Timerereignis zusammen. Interrupts, Abfragen und Portzugriffe durchlaufen den AVR-Interpreter. Eigene HEX-Dateien und Einzelschritte verwenden durchgehend den Interpreter.

Die Browserdemo meldet sich weder am Windows-USB-Bus noch bei **Impact Acquire** als Kamera an. Wer zusätzlich eine Anwendung gegen das Balluff-SDK testen möchte, kann dessen [mvVirtualDevice](https://assets.balluff.com/MV_Manuals/online/SDK_CPP/CommonCases.html) mit generierten Bildern oder einem Bildverzeichnis verwenden. Dieses separate SDK-Gerät hat eigene Eigenschaften. Bei einem späteren Hardwaretest zuerst Modell, Farbvariante, Auslösemodus und Pixelreihenfolge erfassen und die Zeit vom Trigger bis zum verfügbaren Messwert messen.

## Tests und Firmware-Build

Ohne Browser oder Entwicklungsumgebung lassen sich die vier Beispielfälle und die Tests mit Node.js ausführen.

```powershell
node examples/bluefox/run.mjs
node --test tests/bluefox.test.mjs
```

Für den Browsertest werden die in `verification/browser` festgelegten Abhängigkeiten sowie Edge unter Windows oder Chrome unter Linux benötigt. Der Test verwendet selbst erzeugte Bilder.

```powershell
npm ci --prefix verification/browser --ignore-scripts
node verification/browser/bluefox.mjs
```

Für den Neubau der MIT-Demo mit GNU AVR und avr-libc genügen die folgenden Befehle. Die Anführungszeichen um die Linkeroption sind für PowerShell wichtig.

```powershell
New-Item -ItemType Directory -Force private | Out-Null
avr-gcc -mmcu=atxmega256a3 -nostdlib '-Wl,-e,_start' -o private/inspect.elf examples/bluefox/inspect.S
avr-objcopy -j .text -O ihex private/inspect.elf private/inspect.hex
```
