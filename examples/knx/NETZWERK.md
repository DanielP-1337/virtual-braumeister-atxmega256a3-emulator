# KNX Virtual Lab v0.3 im lokalen Netzwerk

Das Notebook stellt eine lokale Webseite und einen WebSocket-Bus bereit. Pro Tab
läuft eine eigene ATxmega256A3-Instanz mit Taster-, Aktor- oder Sensor-Firmware.
Der Server verbindet maximal 32 Teilnehmer. Die Offline-Version unter
`knx.html` bleibt unabhängig und benötigt keinen Netzwerkserver.

## Schnellstart mit Windows PowerShell 5.1

Verbinde Notebook und Handy mit demselben privaten WLAN. Du brauchst
Windows mit Desktop, Node.js 24 und Python ab 3.11. Git für Windows übernimmt
den ersten Klon und die Updates. Für die Ersteinrichtung brauchst du Zugriff
auf GitHub und eine Python-Paketquelle.

Öffne Windows PowerShell im Projektordner und starte den
[Launcher](../../scripts/knx/Start-KNX-Lab.ps1) ohne Administratorrechte.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\knx\Start-KNX-Lab.ps1
```

1. Bestätige bei der ersten Einrichtung die Installation in `.venv-knx`.
   Der Launcher ermittelt die WLAN-Adresse. Bei mehreren Adressen wählst du eine aus.
2. Falls die Firewallregel fehlt, entscheidest du, ob der Launcher sie anlegt.
   Die zusätzliche Windows-Abfrage betrifft die Prüfung und Freigabe des
   eingehenden TCP-Ports (Standard 4174) für WLAN im privaten Profil aus dem
   lokalen Subnetz. Die Regel bleibt nach dem Beenden bestehen. Bei **Nein**
   startet der Server ohne Änderung der Firewall.
3. Klicke am Notebook auf **Labor im Browser öffnen**. Der Schaltaktor
   `1.1.2` verbindet sich automatisch mit Gruppe `1/0/1`.
4. Scanne am Handy den QR-Code und öffne den Link. Der Taster `1.1.1` verbindet
   sich mit derselben Gruppe. Tippe auf **Drücken**. Am Notebook wechselt PC0
   auf **EIN**, beim nächsten Tippen auf **AUS**.

Die Reihenfolge der beiden Geräte ist egal. Zum Ändern der Adresse wähle
**Trennen**. Für zusätzliche Teilnehmer öffne die angezeigte Basisadresse,
kopiere den Sitzungscode und wähle eine freie Adresse. **Server beenden**
oder Schließen des Launcher-Fensters beendet die Sitzung.

**Zugang zum Labor.** Der QR-Code und der Link der Schaltfläche enthalten den
Sitzungscode im URL-Fragment. Der Browser entfernt das Fragment nach der
Übernahme. Teile weder den QR-Code noch Screenshots davon. Verwende nur
ein vertrauenswürdiges WLAN, da HTTP und WebSocket unverschlüsselt sind.
Nach einem Serverneustart öffne das Labor erneut und scanne den neuen QR-Code.

**Erststart mit nur einer Datei.** Lege `Start-KNX-Lab.ps1` in einen sonst
leeren Ordner namens `virtual-braumeister-atxmega256a3-emulator`. Prüfe eine
heruntergeladene Datei vor dem Freigeben. Starte im Ordner einmalig

```powershell
Unblock-File -LiteralPath .\Start-KNX-Lab.ps1
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Start-KNX-Lab.ps1
```

Das Skript klont `main` in den Ordner. Auch eine bisherige Kopie im
Hauptordner bleibt beim Update erhalten. Verwende künftig die Version unter
`scripts\knx`, damit du beim nächsten Start die per Git aktualisierte
Fassung ausführst.

**Updates und Offline-Betrieb.** Vor dem Start prüft der Launcher `origin/main`
und aktualisiert einen sauberen `main` per `git pull --ff-only`. Bei
fehlender Verbindung zu GitHub verwendet er den vorhandenen Stand.
Mit `-SkipUpdate` entfällt der Git-Zugriff, mit `-SkipFirewallCheck` die
Firewallprüfung. `-Port 4175` wählt bei Bedarf einen anderen Port.

## Manueller Start unter Windows

Verwende Node.js 24 und Python 3.11 oder neuer. Öffne PowerShell im Stammverzeichnis
des ausgecheckten Projekts. Für die einmalige Installation von aiohttp braucht pip
eine Paketquelle. Danach kann das Labor ohne Internet laufen.

```powershell
py -3 -m venv .venv-knx
.\.venv-knx\Scripts\python.exe -m pip install -r scripts\knx\requirements.txt
.\.venv-knx\Scripts\python.exe scripts\knx\server.py
```

Der Server zeigt die URL und einen zufälligen Sitzungscode an. Öffne
[http://127.0.0.1:4174/](http://127.0.0.1:4174/) in zwei Tabs auf dem Notebook.
Trage denselben Code in beiden Tabs ein. Unter **Gerät** wählst du zuerst den
Gerätetyp und passt anschließend bei Bedarf die vorgeschlagenen Adressen an.

| Tab | Gerät | Physikalische Adresse | Gruppe |
| --- | --- | --- | --- |
| 1 | Taster | 1.1.1 | 1/0/1 |
| 2 | Schaltaktor | 1.1.2 | 1/0/1 |
| 3 (optional) | Temperatursensor | 1.1.3 | 2/0/1 |

Klicke in jedem Tab auf **Verbinden**. Drücke den Taster zweimal. Im zweiten Tab
sollte PC0 zuerst EIN und dann AUS anzeigen. Ein Sensor sendet seinen Messwert
auf **Senden**. Alle Teilnehmer sehen das Telegramm im Gruppenmonitor.

## Smartphone und Notebook ohne Launcher

1. Beende den lokalen Testserver mit Strg+C. Ermittle mit `ipconfig` die IPv4-Adresse
   des aktiven WLAN-Adapters.
2. Ersetze die Beispieladresse im folgenden Befehl durch die Adresse des Notebooks.

```powershell
.\.venv-knx\Scripts\python.exe scripts\knx\server.py --host 192.168.1.42
```

3. Öffne auf **beiden** Geräten die jetzt angezeigte HTTP-Adresse, z. B.
   `http://192.168.1.42:4174/`. Verwende den neuen Sitzungscode. Das Smartphone
   muss das Notebook im lokalen Netz erreichen können. Gast-WLAN mit Client-Isolation
   oder eine Firewall kann dies verhindern.
4. Verbinde den Aktor am Notebook und den Taster am Smartphone. Tippe auf
   **Drücken**. Am Handy sollte **1.1.2 · PC0 EIN** erscheinen, beim zweiten
   Tippen **1.1.2 · PC0 AUS**. Vergleiche die Anzeige mit dem Aktor am Notebook.
5. Trenne nur den Aktor. Das Handy zeigt **Kein Schaltaktor in dieser Gruppe**.
   Schalte einmal und verbinde den Aktor wieder. Er übernimmt den letzten Wert
   und meldet seinen Ausgang zurück. Zum Beenden beide Tabs mit **Trennen**
   abmelden und den Server mit Strg+C stoppen.

Der Server bindet standardmäßig nur an Loopback. Verwende den LAN-Modus nur in
einem vertrauenswürdigen privaten Netz. HTTP und WS übertragen den Sitzungscode
und die Daten im Klartext. Jeder Teilnehmer im selben Bus sieht alle Telegramme.
Keine Portweiterleitung ins Internet einrichten. Der Server greift weder auf einen
physischen KNX-Bus noch auf Home Assistant zu.

## Wenn das WLAN kurz ausfällt

Beim Wechsel zurück in den Tab und bei einer Online-Meldung des Browsers erscheint
**Zustand wird abgeglichen …**. Der Tab blendet alte Ausgangswerte aus und sperrt
**Drücken** und **Senden**, bis der Server den aktuellen Gruppenwert geliefert hat.
Tippen während der Sperre wird verworfen. Ein bereits gesendetes Telegramm wartet
zunächst auf seine Bestätigung.

Solange keine Sendebestätigung aussteht, prüft der Tab die Verbindung zusätzlich
alle 15 Sekunden im Hintergrund. Die Abfrage erzeugt kein Schalttelegramm.
Ein bereits bekannter Wert erscheint nicht erneut im Monitor.
Bleibt die Antwort fünf Sekunden lang aus, startet der Tab die Wiederverbindung.
Im Hintergrund kann das Handy die Timer anhalten oder verzögern.

Nach einer erfolgreichen Anmeldung verbindet sich der Tab bei einem erkannten
Verbindungsabbruch automatisch wieder. Währenddessen ist die Bedienung gesperrt.
Der Tab wartet vor den sechs Versuchen jeweils 1, 2, 4, 8, 12 und 16 Sekunden.
Das gibt dem Server Zeit, eine noch belegte Adresse freizugeben. Über
**Verbindungsaufbau abbrechen** beendest du die Versuche. Nach **Trennen**
bleibt der Tab getrennt.

Der Server liefert den letzten vorhandenen Gruppenwert. Ein Tastendruck ohne
Bestätigung wird dabei nicht erneut gesendet. Prüfe nach einem Abbruch den
Ausgang im Aktor-Tab, bevor du erneut schaltest.

## Wenn der Server neu startet

Ein Serverneustart beendet die bisherige Sitzung, auch wenn die URL gleich bleibt.
Öffne mit dem Launcher den Notebook-Link und scanne den neuen QR-Code.
Beim manuellen Start gib auf **beiden Geräten** den neuen Code aus dem Terminal
ein und wähle jeweils **Verbinden**. Alle Gruppenwerte sind gelöscht.
Ohne neuen Schaltbefehl startet der Aktor mit **PC0 AUS**. Der erste Tastendruck
schaltet ihn auf **EIN**.

Bei einer bereits belegten Adresse während der ersten Anmeldung wähle eine
freie physikalische Adresse oder trenne den anderen Tab. Bei einem falschen
Sitzungscode korrigiere die Eingabe und wähle erneut **Verbinden**.

## Zustände und Grenzen

- Der Server prüft physikalische Adressen, Gruppen, Gerätetyp, Rahmen und Prüfsumme.
  Ein Gruppenwert bleibt im Arbeitsspeicher, solange mindestens ein Teilnehmer der
  Gruppe verbunden ist. Ein neu verbundener Aktor empfängt diesen Wert über USARTD0.
- Mehrere Taster dürfen dieselbe Gruppe schalten. Zum Testen öffne einen weiteren
  Tab als Taster mit Adresse **1.1.4** und Gruppe **1/0/1**. Drücke beide Taster
  gleichzeitig. Im Monitor erscheinen zwei Schalttelegramme mit verschiedenen
  Quellen. Der Aktor kehrt zum Ausgangszustand zurück.
- Der Server verarbeitet Tastendrücke pro Gruppe in Eingangsreihenfolge. Hat sich
  der Gruppenwert inzwischen geändert, erzeugt die AVR-Firmware des Tasters das
  passende Telegramm neu. Dabei wartet der Server bis zu zwei Sekunden auf die
  Antwort. Ein nicht antwortender Taster wird getrennt, andere Gruppen laufen weiter.
- Der lokale TP-UART sieht im Netzwerkmodus keine lokalen Empfänger. Die
  Netzwerkbestätigung erfolgt separat über das vom Server zurückgesendete Telegramm.
  Die Spalte **Aktoren** zählt angemeldete Empfänger zum Sendezeitpunkt.
- Der Taster zeigt für jeden Aktor seiner Gruppe den gemeldeten PC0-Pegel an.
  **Rückmeldung ausstehend** bedeutet, dass für den aktuellen Schaltvorgang
  noch keine Bestätigung der Aktor-Firmware vorliegt. Der Aktor-Tab liest den
  emulierten Ausgang aus und meldet ihn separat über WebSocket. Das erzeugt
  kein weiteres KNX-Telegramm. Ein schlafender Tab kann die Meldung verzögern.
- Das lokale Labor behält JSON-Projekte und CSV-Export. Im Netzwerkmodus nimmt
  jeder Tab mit einem Gerät teil. Eine Sitzung führt keine Projektdateien zusammen.

## Automatischer Test

```powershell
$env:PYTHON = (Resolve-Path .\.venv-knx\Scripts\python.exe).Path
node --test verification/knx/network.test.mjs
```

Unter Linux und macOS verwende `python3 -m venv .venv-knx` und
`.venv-knx/bin/python -m pip install -r scripts/knx/requirements.txt`.
Starte `.venv-knx/bin/python scripts/knx/server.py` oder teste mit
`PYTHON=.venv-knx/bin/python node --test verification/knx/network.test.mjs`.
