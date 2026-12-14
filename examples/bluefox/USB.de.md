# USB-Test der virtuellen mvBlueFOX

Für den ersten Test zu Hause genügen Node.js 24 und der Projektordner. Der USB/IP-Server und ein Testhost laufen dabei nur für die Dauer des Tests auf dem eigenen Rechner.

```powershell
node examples/bluefox/usb.mjs --self-test --save
```

Der Testhost fragt die Geräteliste ab, importiert das USB-Gerät, liest Deskriptoren und konfiguriert die Kamera. Er liest jedes Bild über den Bulk-Endpunkt und berechnet aus den empfangenen Bytes den Mittelwert im Messfeld. Die vier PNG-Dateien liegen anschließend im angezeigten Unterordner von `private/`. Ohne `--save` schreibt der Test keine Bilddateien.

| Aufnahme | Bilddaten | Grauwert | Entscheidung der AVR-Firmware |
| --- | --- | ---: | --- |
| mittig | 320 × 240 Mono8 | 25 | PD0 gibt frei |
| versetzt | 320 × 240 Mono8 | 188 | PD0 sperrt |
| farbe | 640 × 480 RGB24 | 126 | PD0 sperrt |
| spaet | 320 × 240 Mono8 | 238 | PD1 meldet Timeout vor Bildfertigstellung |

Der [ATxmega256A3](../../boards/bluefox/board.mjs) führt das mitgelieferte [Prüfprogramm](inspect.S) aus. Jede Anforderung lässt die Simulation bis zum nächsten Timer-Trigger, zum Ergebnis an PD2 und gegebenenfalls bis zum Ende einer verspäteten Aufnahme laufen. Die Bilddaten durchlaufen den virtuellen USB-Endpunkt. Der AVR bekommt seinen Messwert über das simulierte GPIO-Interface. Die [Browserdemo](README.de.md) hat eine eigene Kamera und einen eigenen Zustand.

## Was ist damit belegt?

| Ebene | Stand |
| --- | --- |
| [USB/IP 1.1.1](https://docs.kernel.org/usb/usbip_protocol.html) auf TCP | Geräteliste, exklusiver Import, Steuertransfers, Bulk IN, Abbruch und Wiederanmeldung sind mit einem separaten [Testhost](usb-host.mjs) im Benutzerprozess getestet. |
| [USB 2.0](https://www.usb.org/document-library/usb-20-specification) | High-Speed-Gerät mit EP0, einer Konfiguration und einem herstellerspezifischen Interface. Die Simulation modelliert Transfers. Elektrische Signale, Mikroframes, Bandbreite und reale Latenz sind offen. |
| Windows und WinUSB | Das Testgerät liefert [Microsoft-OS-Deskriptoren](https://learn.microsoft.com/en-us/windows-hardware/drivers/usbcon/automatic-installation-of-winusb) für WinUSB. Die tatsächliche Einbindung über einen virtuellen Hostcontroller muss noch geprüft werden. |
| Balluff-Treiber und Impact Acquire | Gerätekennung, Initialisierung und Bildformat der konkreten Kamera fehlen. Das Testprofil verwendet eigene Befehle. [Balluff beschreibt einen FPGA-Download beim Öffnen über die API](https://assets.balluff.com/MV_Manuals/online/mvBlueFOX/mvBF_quickstart_relationship_driver_FW_FPGA.html). Auch bei erfolgreicher Treiberzuordnung bleibt dieser Schritt zu prüfen. |

Das Laborprofil **XBF1** hat die [geteilte Testkennung 1209:0001](https://pid.codes/1209/0001/). Sie ist nicht eindeutig und ausschließlich für private Tests vorgesehen. Keine Geräte mit dieser Kennung ausliefern. Für die spätere Kamera gibt es einen getrennten Deskriptormodus.

## Server und Testhost getrennt ausführen

Im ersten Terminal starten und mit Strg+C beenden.

```powershell
node examples/bluefox/usb.mjs --trace
```

Im zweiten Terminal die vier Aufnahmen anfordern. Nach dem Test ist der Server wieder frei.

```powershell
node examples/bluefox/usb.mjs --probe --block-kib 64 --save
```

Der Server lauscht ausschließlich auf `127.0.0.1:3240` und bietet Bus-ID `1-1` an. Andere Programme auf demselben Rechner können den freien Server ebenfalls ansprechen. Nur ein Host kann das Gerät gleichzeitig importieren. Für einen abweichenden Port in beiden Befehlen etwa `--port 43240` ergänzen. Der Selbsttest wählt automatisch einen freien Port. `--trace` zeigt Sequenznummer, Endpunkt, gegebenenfalls das acht Byte lange Setup-Paket, Länge und Status. Bilddaten und OUT-Nutzdaten erscheinen dort nicht.

Die Testhost-Option `--block-kib` akzeptiert 16, 32, 64, 128, 256, 512, 1024 oder 2048. Diese Größen stammen aus [Balluffs TBlueFOXTransferSize](https://assets.balluff.com/documents/DRF_957351_AA_000/group__DeviceSpecificInterface.html). Die USB-Paketgröße bleibt bei High-Speed Bulk 512 Byte. Das letzte Stück eines XBF1-Bildes kann kürzer als der Leseblock sein.

## Optional unter Windows einbinden

Windows benötigt einen USB/IP-**Client** mit virtuellem Hostcontroller, beispielsweise [usbip-win2](https://github.com/vadimgrn/usbip-win2). Der Server allein erzeugt keinen Eintrag im Geräte-Manager. Im Projekt sind keine Treiber enthalten. Kein Skript installiert Treiber oder ändert die Windows-Sicherheitseinstellungen.

Wenn ein passender freigegebener Client bereits eingerichtet ist, den Server im ersten Terminal mit dem Testprofil starten. Für den folgenden Versuch den Standardport 3240 verwenden. Den Testhost `--probe` währenddessen geschlossen lassen.

```powershell
usbip.exe list -r 127.0.0.1
usbip.exe attach -r 127.0.0.1 -b 1-1
./examples/bluefox/Read-BlueFoxDescriptors.ps1 -VendorId '1209' -ProductId '0001' -DriverStatus
./examples/bluefox/Test-BlueFoxWinUsb.ps1 -CheckOnly
./examples/bluefox/Test-BlueFoxWinUsb.ps1
```

Die Statusabfrage sollte den Dienst WinUSB und ein gestartetes Gerät melden. Der Schalter `-CheckOnly` prüft die für XBF1 vorgesehene Schnittstellen-GUID. Der letzte Aufruf öffnet ausschließlich diese Schnittstelle über WinUSB, prüft zusätzlich die Testkennung und die Antwort XBF1 und fordert ein Mono8-Bild an. Erwartet werden 76.800 Byte, Grauwert 25 und PD0 gleich 1. Das ist der Test über den Windows-USB-Stack. Die PowerShell-Helfer sind für eine Umgebung mit zulässiger Skriptausführung vorgesehen, hier PowerShell 7.

Zum Trennen die beim Einbinden gemeldete **Portnummer** einsetzen. Beispiel für Port 1.

```powershell
usbip.exe detach -p 1
```

## Am Arbeitsplatz die Deskriptoren ermitteln

1. Nur für eine Kamera mit Freigabe am Testplatz ausführen. Modellbezeichnung und Version von Impact Acquire separat notieren. Für den Export genügen [Read-BlueFoxDescriptors.ps1](Read-BlueFoxDescriptors.ps1) und [WindowsUsb.cs](WindowsUsb.cs) im Ordner `examples/bluefox` unter einem beschreibbaren Projektordner. Node.js und ein USB/IP-Client werden dafür nicht benötigt.
2. Die Kamera anschließen. Mit dem ersten Befehl nach passenden Gerätenamen suchen. Falls der Name abweicht, VID und PID im Geräte-Manager unter **Eigenschaften → Details → Hardware-IDs** ablesen. Beide Werte sind vierstellige Hexzahlen.
3. Für die Statusabfrage und den Export die Platzhalter durch die angezeigten Werte ersetzen. Es muss genau ein Gerät mit diesem Kennungspaar angeschlossen sein.

```powershell
./examples/bluefox/Read-BlueFoxDescriptors.ps1 -List
./examples/bluefox/Read-BlueFoxDescriptors.ps1 -VendorId 'VVVV' -ProductId 'PPPP' -DriverStatus
$datei = ./examples/bluefox/Read-BlueFoxDescriptors.ps1 -VendorId 'VVVV' -ProductId 'PPPP'
$datei
```

Der Helfer ermittelt den übergeordneten Hub und prüft Anschluss, VID, PID und High-Speed-Verbindung. Er liest Geräte- und Konfigurationsdeskriptoren, soweit verfügbar auch Qualifier und Konfiguration der anderen Geschwindigkeit. Dabei verwendet er [Windows-Hubabfragen](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/usbioctl/ni-usbioctl-ioctl_usb_get_descriptor_from_node_connection) wie [USBView](https://github.com/microsoft/Windows-driver-samples/tree/main/usb/usbview). Der Geräte-Deskriptor enthält den **Index** des Seriennummernstrings. Das Skript fordert keine String-Deskriptoren, Bilder oder FPGA-Daten an und speichert keine Windows-Instanzpfade. Die JSON-Datei unter `private/` vor einer eventuellen Übertragung prüfen und nur im erlaubten Rahmen verwenden.

Für die **Offlineprüfung** den gemeldeten Dateipfad angeben. Auf einem anderen Rechner die Variable auf den lokalen Pfad setzen. Der erste Befehl startet keinen Server.

```powershell
node examples/bluefox/usb.mjs --check-profile $datei
```

Erst für einen bewussten Versuch mit der Treiberzuordnung auf einem Testsystem die Deskriptoren per USB/IP anbieten. In diesem Modus können die Kennungen beim Einbinden die Treiberauswahl von Windows auslösen. Keine echte Kamera mit derselben Kennung parallel verwenden.

```powershell
node examples/bluefox/usb.mjs --descriptors $datei --trace
```

Nach dem Einbinden erneut `-DriverStatus` mit den Kennungen der Kamera aufrufen. Dienst, INF-Datei, Anbieter und Version lassen sich mit der echten Kamera vergleichen. `DriverLoaded` und `Started` lesen die [Windows-Statusbits des Geräts](https://learn.microsoft.com/en-us/windows-hardware/drivers/install/devpkey-device-devnodestatus). Bei einem Problem den `ProblemCode` und den ersten fehlgeschlagenen Transfer im Trace festhalten. Selbst ein gestartetes Gerät garantiert noch keine Aufnahme in Impact Acquire.

Das Profilformat `bluefox-usb-hs-1` erwartet die Felder `device` und `configuration`, optional `qualifier` und `otherSpeed`, jeweils als zusammenhängende Hexzeichen. Der Import unterstützt USB 2.0 mit einer Konfiguration, herstellerspezifischen Interfaces, alternativen Einstellungen und einfachen Bulk- oder Interrupt-Endpunkten. Abweichende Deskriptoren führen zu einer Diagnose. USB-Strings werden durch lokale Platzhalter ersetzt. Die erste unbekannte Initialisierungsanfrage im Trace ist ein Anhaltspunkt für den nächsten Abgleich mit der realen Kamera. Herstellerbefehle und Bildtransfers liefern im Deskriptormodus STALL. Es werden keine Firmware- oder FPGA-Daten verarbeitet.

## Eigenes Testprotokoll XBF1

Nach `SET_CONFIGURATION(1)` verwenden die folgenden Control-Transfers auf EP0 jeweils `wIndex = wValue = 0`. Mehrbytefelder der Kamera sind Little Endian. Der USB/IP-Transport verpackt die USB-Anfragen in Netzwerk-Bytefolge.

| bmRequestType | bRequest | Daten | Funktion |
| --- | --- | --- | --- |
| 0xC0 | 0x40 | 24 Byte IN | Status und letzte Entscheidung lesen |
| 0x40 | 0x41 | 6 Byte OUT | Kanäle (1 oder 3), Binning (1 oder 2), Belichtung in ms (1–40), Motiv (0 Werkstück, 1 Farbbalken), Versatz (0–96), Grenzwert (0–255) |
| 0x40 | 0x42 | keine | Nächste AVR-Prüfung anfordern |

**Statusdaten**

| Byte | Inhalt |
| --- | --- |
| 0–3 | ASCII `XBF1` |
| 4–7 | Breite und Höhe, jeweils UInt16 |
| 8–13 | Aktuelle Einstellungen in der Reihenfolge von 0x41 |
| 14 | 0 frei, 1 Aufnahme läuft, 2 Bild noch nicht vollständig gelesen |
| 15 | Bit 0 ist PD0, Bit 1 ist PD1 des letzten Berichts |
| 16–19 | Bildzähler als UInt32, 0 unmittelbar nach der Konfiguration |
| 20–21 | Grauwert des letzten Bilds und Grenzwert der letzten Prüfung |
| 22–23 | Reserviert |

Bulk IN `0x81` liefert das Bild zeilenweise von links oben ohne Header oder Padding, wahlweise als Mono8 oder als RGB nach GRBG-Rekonstruktion. Die Länge ist Breite × Höhe × Kanäle. Die nächste Aufnahme und neue Einstellungen sind erst nach vollständigem Lesen möglich. Bereits eingereichte Leseanforderungen warten auf das Bild und lassen sich per USB/IP UNLINK abbrechen. Eine neue Konfiguration setzt die Kamera zurück. Pro Verbindung sind bis zu 64 wartende Leseanforderungen und maximal 2 MiB pro Transfer zulässig.

Die [Tests](../../tests/bluefox-usb.test.mjs) laufen mit `node --test "tests/bluefox*.test.mjs"`. Die [Gerätelogik](../../boards/bluefox/usb/device.mjs), das [Testprotokoll](../../boards/bluefox/usb/lab.mjs) und der [USB/IP-Server](../../boards/bluefox/usb/usbip.mjs) liegen getrennt vom Browser-Build.
