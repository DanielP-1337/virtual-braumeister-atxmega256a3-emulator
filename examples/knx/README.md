# KNX Virtual Lab v0.7

[Startseite](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html) · [Einzelplatz-Labor](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html#labor) · [Entwicklermodus](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html#entwickler) · [Netzwerk-Labor](https://danielp-1337.github.io/virtual-braumeister-atxmega256a3-emulator/knx.html#netzwerk)

## Schnellstart

Öffne die Startseite oder starte im Projektordner mit Node.js 24
`node scripts/serve-pages.mjs` und rufe [das Labor](http://127.0.0.1:4173/knx.html) auf.
Nach dem Laden funktionieren die ersten beiden Betriebsarten im offenen Tab auch offline.

1. **Einzelplatz-Labor** – Drücke den Taster 1.1.1. Der Schaltaktor 1.1.2
   wechselt über die Gruppe 1/0/1 seinen Ausgang PC0. Speichere das Projekt
   vor dem Schließen als JSON. Bestehende Projekte im Format 0.2 bleiben lesbar.
2. **Entwicklermodus** – Wähle Taster, Schaltaktor oder Temperatursensor.
   Teste die Demo oder wähle **HEX-Datei öffnen** für dein ATxmega256A3-Programm
   (Intel HEX, maximal 4 MiB Text). **Einzelschritt** führt einen Befehl aus.
   Mit **Start** läuft die CPU weiter. Betätige den Taster und prüfe unter
   **USARTD0** die gesendeten bzw. empfangenen Bytes. Beim Sensor kannst du
   z. B. −10 °C senden. Prüfe den Gruppenmonitor und den SRAM ab 0x2000.
3. **Netzwerk-Labor** – Wähle **Multiplayer-Bus starten** für bis zu acht Browser.
   Lade pro QR-Code ein Gerät ein. Zwei Touch-Taster bedienen zusammen alle
   24 Ausgänge des Gastgebers. Für den einfachen Zweier-Test wähle
   **Sitzung erstellen** und öffne den QR-Link
   am Handy. WebRTC verbindet beide Browser direkt. Die [WLAN-Anleitung](NETZWERK.md)
   erklärt den zweiten QR-Code ohne Vermittlungsdienst und den LAN-Server für größere Gruppen.

Die lokalen Betriebsarten haben getrennte Busse. Beim Wechsel zur Startseite
bleibt das Projekt im Tab erhalten und die Entwickler-CPU pausiert. **Reset**
setzt den Debugger samt Gegenstelle zurück und behält die geladene Datei.
**Demo laden**, Gerätewechsel und Neuladen verwerfen die eigene Firmware.

Der Debugger nutzt die gleichen festen Adressen wie das Beispielprojekt unten.
Für Taster und Aktor läuft jeweils die andere Demo als zweiter AVR mit eigener
Uhr im Tab. Beim Sensor zeigt der Monitor den Messwert. Wie beim LAN-Debugger
erfolgt die Zustellung zwischen den CPUs über vollständige Telegramme. Der
lokale TP-UART jeder CPU sieht keinen direkten Empfänger. Für eigene Firmware
gelten die [Hinweise zu Adressen, SRAM und USARTD0](NETZWERK.md#entwicklermodus).
Diese Simulation erreicht keine realen KNX-Geräte.

## Single-tab lab

Start `node scripts/serve-pages.mjs` from the repository root and open
[the local lab](http://127.0.0.1:4173/knx.html#labor). Once the page loads, it works offline
in one tab. No ETS, physical bus, cloud account or additional Node packages are required.

## Try two independent circuits

1. Select **Drücken**. Button 1.1.1 writes to 1/0/1 and the actuator drives PC0 high.
2. Select **+ Gerät** and add a **Taster** and a **Schaltaktor** on 1/0/2 with different
   physical addresses. Each button now controls its own circuit.
3. Use **Bearbeiten** to move the new actuator to 1/0/1. The next write reaches both
   outputs. **Entfernen** disconnects that CPU and its TP-UART port.
4. Enter a temperature and select **Senden**. Try −10 °C and 21.5 °C. Filter by
   **Temperatur** and group 2/0/1. **CSV exportieren** downloads the visible rows
   (UTF-8 BOM, semicolon delimiter, newest first). **Leeren** clears the full log.
5. **JSON speichern** saves the configuration locally. **JSON laden** validates an entire
   file before replacing the running lab. Loading and **Neu starten** reset the CPUs,
   outputs, filters and monitor. Save changes before closing the tab.

## Example project

```json
{
  "version": "0.2",
  "devices": [
    { "type": "button", "address": "1.1.1", "group": "1/0/1" },
    { "type": "actuator", "address": "1.1.2", "group": "1/0/1" },
    { "type": "sensor", "address": "1.1.3", "group": "2/0/1", "temperature": 21.5 }
  ]
}
```

The lab supports up to 32 CPUs, 64 KiB per import and 100 monitor rows. Use unique
addresses (area and line 0–15, device 1–255) and three-level groups (0–31/0–7/0–255,
excluding broadcast 0/0/0). Use separate groups for switching and temperature.
Multiple sensors can share one temperature group. Receive-only actuator addresses
identify nodes and are never transmitted.

## Simulation details

Each TimerBoard runs independent AVR code at 2 MHz. USARTD0 polls RXCIF and DREIF
at 8E1 with BSEL 12. The lab supplies big-endian source and group at SRAM
0x2000–0x2003, the switch APDU byte at 0x2004 and the DPT 9.001 sample at
0x2005–0x2006. Each press pulses PC0. The button uses the first matching output as
its reference so two buttons can toggle one group. Readdressing retains outputs
until another write. The sensor sends on demand. The displayed value reflects the
KNX two-byte float precision.

TP-UART2 supports reset and indexed data commands for nine-byte DPT 1.001 and
eleven-byte DPT 9.001 GroupValueWrite frames. The bus validates the inverted XOR.
Only switch actuators subscribe. Temperature frames appear with zero recipients.
The monitor timestamps the last outgoing serial byte in simulated time. Simulated
time advances during actions. No TP1 wire timing, collisions, RX overrun,
commissioning, KNXnet/IP or cross-tab networking is modeled.

## Rebuild and verify

From the repository root with GNU AVR tools installed:

```sh
for name in button actuator sensor; do
  avr-gcc -mmcu=atxmega256a3 -nostdlib -Wl,-e,_start -o "$name.elf" "examples/knx/$name.S"
  avr-objcopy -j .text -O ihex "$name.elf" "examples/knx/$name.hex"
done
node --test tests/knx.test.mjs tests/timer-board.test.mjs tests/usartd0.test.mjs
```

For offline UI checks at 390 and 1280 pixels, install the existing verification
dependencies with `npm ci --prefix verification/browser --ignore-scripts`
and run `node verification/browser/knx.mjs` with Chrome (Edge on Windows).

## QR libraries

The WebRTC page serves both libraries locally. The files below are unmodified
upstream builds with an .mjs extension. They are used only for QR encoding
and decoding. The decoder loads on demand for the notebook camera.

- [qrcode-generator 2.0.4](https://github.com/kazuhikoarase/qrcode-generator/blob/83b7e8fe3fddd3b0368dbafd6ce56995bd25e3c8/js/dist/qrcode.mjs) by Kazuhiko Arase, [MIT](../../web/vendor/knx-encode-LICENSE.txt).
- [jsQR 1.4.0](https://github.com/cozmo/jsQR/blob/8e6a036beafa7053dd44b1b76ac578d22b1b3311/dist/jsQR.js) by Cosmo Wolfe and contributors, [Apache 2.0](../../web/vendor/knx-decode-LICENSE.txt).
