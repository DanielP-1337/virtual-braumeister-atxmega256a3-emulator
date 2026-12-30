# KNX Virtual Lab v0.7 im lokalen Netzwerk

## Multiplayer-Bus mit bis zu acht Geräten

1. Verbinde die Geräte mit demselben privaten WLAN. Öffne am Notebook das
   [Netzwerk-Labor](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html#netzwerk)
   und wähle **Multiplayer-Bus starten**. Das Notebook ist jetzt Gastgeber und
   Schaltaktor `1.1.2`. Lass den Tab geöffnet. Du brauchst keinen PowerShell-Launcher.
2. Wähle **+ Teilnehmer einladen** und **QR-Code erstellen**. Scanne den Code
   innerhalb von zwei Minuten mit dem Handy und öffne den Link. Tippe auf
   **Licht 01**. Auf dem Notebook schaltet Ausgang 01 über `1/0/1` ein.
3. Erstelle für das zweite Handy oder Tablet eine neue Einladung. Wechsle dort
   zu **Ebene 2** und tippe auf **Licht 12**. Am Notebook leuchtet Ausgang 24.
   Im Monitor siehst du die Quelladresse, den sendenden Kanal und `1/0/24`.
4. Probiere einen zweiten Schaltaktor mit der ersten Gruppe `1/0/1` aus.
   Der zuletzt geschaltete Wert kommt beim Beitritt an. Beide Ausgänge
   reagieren auf den nächsten Tastendruck. Die Statusleuchten in der
   Bus-Topologie zeigen die Rückmeldungen der einzelnen AVR-Kanäle.

| Standardgerät | Adresse | Gruppen |
| --- | --- | --- |
| Notebook mit 24 Schaltausgängen | `1.1.2` | `1/0/1` bis `1/0/24` |
| Erster Touch-Taster | `1.1.1` | `1/0/1` bis `1/0/12` |
| Zweiter Touch-Taster | `1.1.3` | `1/0/13` bis `1/0/24` |

### Räume und Kanäle einrichten

Wähle **Bearbeiten** auf dem jeweiligen Gerät. Vergib eine freie physikalische
Adresse und benenne Tasten und Ausgänge etwa „Küche“ oder „Flur“. Du kannst
Gruppen einzeln ändern oder ab **Erste Gruppe** mit **Fortlaufend zuweisen**
füllen. Verwende dieselbe Gruppe für alle zusammengehörigen Kanäle.
Für eine Wechselschaltung gib beiden Tastern etwa `1/0/1`. Mehrere Finger
können unterschiedliche Tasten bedienen. Zur Wahl stehen zwei Ebenen mit
je sechs oder drei Ebenen mit je vier Funktionen und einzelne Taster oder
Aktoren. Ein Temperatursensor sendet DPT 9.001 auf einer eigenen Gruppe,
z. B. `2/0/1`. Für Schalten gilt DPT 1.001.

Die Profile simulieren Schaltfunktionen. Jalousien, Dimmen, ETS-Parameter,
Herstellerfirmware und ein Anschluss an die Hausinstallation sind nicht enthalten.
Ein Mehrfachgerät hat eine physikalische Adresse und **eine eigene emulierte
ATxmega256A3-CPU pro Kanal**. Unter **AVR · Entwicklermodus** wählst du den
Kanal, öffnest **Entwicklermodus** und kannst eine passende lokale HEX-Datei
laden. Beim Kanalwechsel pausiert das laufende eigene Programm. Speichern
im Geräteeditor lädt die Demos für dieses Gerät neu.

### Verbindungen und Grenzen

Jeder Gast hat einen eigenen direkten Datenkanal zum Gastgeber. Dieser ordnet
Telegramme, verteilt sie an alle und hält die letzten 100 Einträge sowie den
letzten Wert jeder noch belegten Gruppe im Speicher. Bei gleichzeitigen
Schaltversuchen korrigiert die Demo einen veralteten Gruppenwert mit bis zu
drei Wiederholungen. Bei eigener Firmware musst du nach einem Konflikt selbst
erneut drücken. **Bus beenden** oder ein Neuladen des Gastgebers beendet die
Sitzung. Einstellungen und Protokoll bleiben nur bis zum Sitzungsende erhalten.

Lade nur vertraute Teilnehmer ein. Alle sehen auch die Kanalnamen und den
bisherigen Gruppenmonitor. Verwende für jedes Gerät einen frischen QR-Code.
Für **Ein Scan · mit EMQX** gelten die Datenschutzhinweise unten.
Die Verbindung eines einzelnen Gasts kann sich bis zu dreimal neu aufbauen.
Eigene Firmware pausiert dabei. Nach der Rückkehr gleicht der Gast die Gruppen
ab. Bei **Zwei Scans · ohne Vermittlung** übernimmt der Gastgeber den
Antwortcode wie unten beschrieben. Nach einem Abbruch ist in diesem Modus
eine neue Einladung erforderlich. Andere Teilnehmer können weiterarbeiten.

## Zwei Geräte per WebRTC

1. Verbinde Notebook und Handy mit demselben privaten WLAN. Öffne am Notebook
   das [Netzwerk-Labor](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html#netzwerk).
2. Wähle **Sitzung erstellen**. Scanne innerhalb von zwei Minuten den QR-Code
   mit dem Handy und öffne den Link im Browser. Die Rollen sind fest vergeben.
3. Sobald beide Seiten **WebRTC direkt** zeigen, tippe auf dem Handy auf
   **Drücken**. Der Taster `1.1.1` sendet über `1/0/1` an den Schaltaktor
   `1.1.2` auf dem Notebook. Prüfe PC0 und die Gruppenmonitore. Ein zweiter
   Tastendruck schaltet wieder aus.
4. Über **Entwicklermodus** kannst du auf beiden Seiten eigene HEX-Dateien
   laden und die CPUs einzeln starten. Ein pausierter Aktor verarbeitet das
   Telegramm erst beim Weiterlaufen. **Sitzung beenden** trennt beide Seiten.

**Ein Scan.** Zur Vermittlung öffnet jeder Browser vorübergehend eine
Verbindung zum [öffentlichen EMQX-Testbroker](https://www.emqx.com/en/mqtt/public-mqtt5-broker)
über `wss://broker.emqx.io:8084/mqtt`. Dafür ist Internetzugang nötig. Der
Dienst kann IP-Adressen, zufällige Topic-Namen, Zeitpunkte und Größen sehen.
Die Anwendung verschlüsselt die Signalisierung im Browser mit AES-GCM.
Der Schlüssel steht im URL-Fragment der Einladung. Der Browser entfernt das
Fragment beim Öffnen. Behandle QR-Code, Link und Zwischenablage vertraulich.
Wer die Einladung vor dir öffnet, kann sich als zweites Gerät verbinden.
Der Broker kann ausfallen oder gesperrt sein. Die Anwendung fordert keine
Speicherung der Nachrichten an und schließt die Brokerverbindung nach der Kopplung.

**Zwei Scans ohne Vermittlungsdienst.** Wähle **Ohne Vermittlung**. Scanne
den ersten Code am Handy. Es zeigt jetzt eine Antwort. Wähle am Notebook
**Antwort scannen**, erlaube die Kamera und halte den Handybildschirm davor.
Alternativ kopiere die Antwort vertraulich aufs Notebook und wähle **Übernehmen**.
Die Codes enthalten die lokalen WebRTC-Verbindungsdaten. Bilder verarbeitet
der Browser lokal. Der Kamera-Zugriff endet beim Scannen, Abbruch oder Ablauf.
Beide Browser müssen die Seite und die benötigten Dateien laden können.

**Grenzen.** Verwende aktuelle Browser mit HTTPS oder localhost. Der direkte
Datenkanal überträgt Schalttelegramme (DPT 1.001), Gruppenstand und PC0,
keine HEX-Dateien. Es gibt keine externen STUN- oder TURN-Server. Gastnetze,
Geräteisolation, blockiertes UDP oder mDNS und Energiesparfunktionen können
die Verbindung verhindern. Halte die Tabs geöffnet und das Handy wach.
Bei einem kurzen Aussetzer versucht WebRTC die Verbindung wiederherzustellen.
Beim Ein-Scan-Verfahren folgen bei einem Kanalabbruch bis zu drei neue
Kopplungsversuche mit einem über den Datenkanal geteilten Schlüssel.
Der Aktor liefert seinen letzten Gruppenstand. Offene Tastendrücke werden
nicht erneut gesendet. Eine laufende Entwickler-CPU pausiert bei der Trennung.
Nach einem Neuladen oder bei endgültigem Abbruch erstelle eine neue Sitzung.
Bei Problemen mit der direkten Verbindung verwende den LAN-Server unten.

## LAN-Server für bis zu 32 Geräte

Das Notebook stellt eine lokale Webseite und einen WebSocket-Bus bereit. Pro Tab
läuft eine eigene ATxmega256A3-Instanz mit Taster-, Aktor- oder Sensor-Firmware.
Der Server verbindet maximal 32 Teilnehmer. Auf der [gemeinsamen Startseite](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html)
laufen Einzelplatz-Labor und Entwicklermodus auch ohne LAN-Server. Für den LAN-Modus
öffnest du die lokale Adresse des Notebooks über den Launcher.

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

Fenstertitel, Überschrift und Konsole zeigen nach der Updateprüfung die
Version aus der lokalen `knx-network.html`. So stimmt die Anzeige auch offline
mit der Netzwerkseite überein. Die lokale Version lässt sich ohne Update,
Firewallprüfung oder Serverstart abfragen.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\knx\Start-KNX-Lab.ps1 -ShowVersion
```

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

## Entwicklermodus

Verbinde zuerst den Tab als Taster, Aktor oder Sensor. Unter dem Gerät stehen
der Prozessortyp und die geladene Firmware. **Entwicklermodus** startet eine
frische CPU mit der Firmware dieser Rolle und hält bei PC 0. Die Busverbindung
und der Gruppenmonitor bleiben erhalten. Jeder Tab hat eigene Register,
eigenes SRAM und einen unabhängigen Laufzustand.

### Erster Versuch mit zwei Tabs

1. Verbinde den Taster `1.1.1` und den Schaltaktor `1.1.2` mit Gruppe `1/0/1`.
   Öffne in beiden Tabs den **Entwicklermodus**.
2. Wähle am Taster **Einzelschritt**. Das erste `LDI` schreibt `08` nach R16.
   Der PC zählt 16-Bit-Wörter, der SRAM-Inspektor verwendet Byteadressen.
3. Starte den Taster und tippe auf **Drücken**. Der pausierte Aktor sieht das
   Telegramm im Gruppenmonitor. Seine CPU bleibt stehen, neun Bytes warten
   im RX-Puffer und der Taster zeigt **Rückmeldung ausstehend**.
4. Wähle am Aktor **Start**. Die Firmware liest die neun Bytes über USARTD0
   und schaltet PC0 ein. Prüfe **GPIO** und **USARTD0**. Der zweite Tastendruck
   schaltet PC0 aus.
5. Mit **Pause** hältst du nur die lokale CPU an. **Reset** verwirft den
   Prozessorzustand, behält die gewählte Datei und stellt dem Aktor das letzte
   Gruppentelegramm erneut zum Empfang bereit. **Zur Demo** wechselt zurück
   zur mitgelieferten, ereignisgesteuerten Firmware.

### Eigene Firmware

Wähle **HEX-Datei öffnen** und lade eine Intel-HEX-Datei für den ATxmega256A3
(maximal 4 MiB Dateigröße, Flash 256 KiB plus 8 KiB Bootbereich). Der Import
prüft u. a. Prüfsummen, Überlappungen und das erste Wort am Resetvektor.
Bei einem Lesefehler bleibt die vorherige CPU erhalten und pausiert.
Dateiname und HEX-Datei bleiben im Tab. Von deiner Firmware erzeugte
KNX-Telegramme sind für die Teilnehmer sichtbar. Verwende nur vertrauenswürdige
Dateien und ein privates Netz.

Als Einstieg eignen sich `examples/knx/button.hex` und `actuator.hex`.
Die zugehörigen Assemblerquellen und die [Build-Befehle](README.md#rebuild-and-verify)
zeigen das verwendete Protokoll. Ein normales Blinkprogramm lässt sich ebenfalls
untersuchen. Es sendet nur dann KNX-Telegramme, wenn es das TP-UART-Protokoll
implementiert. Der Emulator unterstützt einen Teil der AVR-Befehle und
Peripherie. Bei einer nicht unterstützten Operation hält er mit einer
Fehlermeldung und PC-Adresse an.

| Ansicht | Inhalt |
| --- | --- |
| Register | R0–R31, SP, SREG, RAMPZ und EIND in Hex |
| SRAM | 64 Bytes ab gewünschter Adresse, Bereich `0x2000–0x5FFF` |
| GPIO | Port A–F, Richtung, Ausgangsregister und externe Eingangspegel in Bitreihenfolge 7 bis 0 |
| USARTD0 | Die letzten 128 TX- und RX-Bytes mit Zyklusnummer. Leeren betrifft nur die Anzeige. |
| Gruppenmonitor | Die letzten 100 Bustelegramme, unabhängig von der lokalen CPU-Pause |

### Schnittstelle und Grenzen

- Der simulierte Takt beträgt 2 MHz. Der Browser rechnet in begrenzten
  Zeitabschnitten. Die reale Geschwindigkeit hängt von Gerät, Auslastung und
  Tab-Sichtbarkeit ab. Es gibt keine Echtzeitgarantie.
- Bei Reset stehen Quelladresse und Gruppe im SRAM ab `0x2000` bzw. `0x2002`,
  jeweils High-Byte zuerst. Beim Auslösen setzt das Labor `0x2004` auf
  `0x80` oder `0x81` für den letzten bestätigten Schaltwert bzw. legt den
  Messwert in `0x2005–0x2006` ab. Reserviere diesen Bereich auch im eigenen
  Programm. Ein Tastendruck setzt PC0 für 200 simulierte Takte auf High.
- USARTD0 verwendet im Beispiel 8E1 und BSEL 12. Der virtuelle TP-UART prüft
  die Bytes lokal. Eine lokale Bestätigung und die Rückmeldung des entfernten
  Aktors sind getrennte Vorgänge. Der Server akzeptiert nur zur angemeldeten
  Adresse, Gruppe und Rolle passende Telegramme. Ein Taster muss umschalten.
  Bei einer konkurrierenden Änderung pausiert die Entwickler-CPU, damit
  die Firmware keinen zweiten, unbeabsichtigten Impuls erhält. Die Entwickler-CPU
  hält bei mehr als zehn ausgehenden Telegrammen pro Sekunde an.
- Ein pausierter Aktor puffert bis zu 32 Schalttelegramme. Ist der Puffer
  voll, führt **Reset** zum letzten Gruppenwert zurück. Der Taster erhält
  die Bestätigung erst nach Verarbeitung und passender PC0-Ausgabe.
- Bei automatischer Wiederverbindung bleibt die gewählte Firmware im Tab.
  Die Entwickler-CPU startet erneut pausiert am Resetvektor. **Trennen**
  und Neuladen der Seite verwerfen die Auswahl. Die Offline-Seite `knx.html`
  bleibt ein eigenständiges Labor ohne diesen Netzwerk-Inspektor.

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
