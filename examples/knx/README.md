# KNX Virtual Lab v0.2 · Offline mode

For the separate v0.4 LAN mode with per-tab firmware debugging see [Netzwerkbetrieb](NETZWERK.md).

Start `node scripts/serve-pages.mjs` from the repository root and open
[the local lab](http://127.0.0.1:4173/knx.html). Once the page loads, it works offline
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
