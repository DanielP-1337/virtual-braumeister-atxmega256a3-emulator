# TCC0 und USARTD0 in AVR-C

[English (US)](README.md) · **Deutsch (DE)**

Dieses Beispiel für den ATxmega256A3 sendet alle 500 ms eine Zeile über PD3 (USARTD0 TX). Auf Hardware den Reset-Takt von 2 MHz verwenden und PD3 mit dem RX-Eingang eines UART-Adapters mit passendem Logikpegel verbinden. Beide Geräte brauchen eine gemeinsame Masse. Das Terminal auf 9600 Baud, 8 Datenbits, keine Parität und ein Stoppbit einstellen.

## Im Terminal starten

Mit Node.js 24 lässt sich das Beispiel direkt aus der Repository-Wurzel starten.

```sh
node examples/timer-usart-c/run.mjs
```

Der Aufruf lädt das beiliegende `tick.hex` mit `parseHex`, startet das neutrale `TimerBoard` am Resetvektor und führt 1,6 simulierte Sekunden aus. Die Standardausgabe enthält 27 Bytes, jeweils mit CRLF am Zeilenende.

```text
TICK 01
TICK 02
TICK 03
```

Die Firmware zählt fortlaufend hexadezimal von `01` über `FF` nach `00`. Im Normalmodus zählt TCC0 bei 2 MHz und Vorteiler 64 von 0 bis einschließlich 15624. Aufeinanderfolgende Overflow-Ereignisse liegen damit genau 1.000.000 CPU-Takte auseinander.

Die ISR wartet vor jedem DATA-Schreibzugriff auf `DREIF`. Sobald das Schieberegister das Zeichen übernimmt, ist der Datenpuffer für das nächste Zeichen frei. Bei `BSEL=12`, `BSCALE=0` und `CLK2X=0` dauert ein Bit `16 × (12 + 1) = 208` Takte. Das ergibt rund 9615 Baud. Der Beobachter `onTransmit(cycle, byte)` erhält jedes 8N1-Zeichen nach seinem Stoppbit, also nach 2080 Takten. Ist zu diesem Zeitpunkt der Datenpuffer leer, setzt die USART `TXCIF`.

## Firmware bauen

Für den Build werden avr-gcc, avr-libc und die AVR-Binutils benötigt.

```sh
cd examples/timer-usart-c
avr-gcc -mmcu=atxmega256a3 -DF_CPU=2000000UL -std=gnu11 -Os -Wall -Wextra -o tick.elf main.c
avr-objcopy -O ihex -j .text -j .data tick.elf tick.hex
node run.mjs
```

`tick.hex` ist auch das Flash-Image für den Mikrocontroller. Der Linker verwendet die Vektortabelle des ATxmega256A3, den avr-libc-Startcode und das Standard-Linkerskript.

## ELF und Ausführung prüfen

Die folgenden Befehle verwenden das gebaute ELF im Beispielverzeichnis.

```sh
avr-nm -n -S tick.elf
avr-objdump -h -s -j .data tick.elf
avr-objdump -d tick.elf
node --test ../../tests/timer-usart-c.test.mjs ../../tests/usartd0.test.mjs
```

Beim beiliegenden Build mit avr-gcc 14.2.0, avr-libc 2.2.1 und GNU Binutils 2.43.90.20250122 ergaben sich folgende Adressen. Die Flash-Adressen in der Tabelle sind Byte-Adressen wie bei `avr-objdump`.

| Prüfung | Beobachtung |
| --- | --- |
| Resetpfad | Der `JMP` bei `0x0000` erreicht `__init` bei `0x01E8`. Nach `__do_copy_data` und `__do_clear_bss` ruft `CALL` bei `0x0222` die Funktion `main` bei `0x02EA` auf. |
| `tick_prefix` | `avr-nm` meldet Typ `d` und Größe 6. Der Startcode kopiert `54 49 43 4B 20 00` von Flash `0x0330` nach SRAM `0x2000`. Diese sechs Ladebytes stehen im HEX. Die ISR liest das Präfix im SRAM mit `LD`. |
| `tick_count` | Typ `b`, Größe 1, SRAM `0x2006`. Der Startcode setzt das Byte vor `main` auf null. |
| Timer-ISR | Vektor 14 bei `0x0038` springt zu `__vector_14` bei `0x023C`. Der Compiler erzeugt die Registersicherung und `RETI` bei `0x02E0`. |

Beim ersten Lauf fehlte auf dem TimerBoard die Zuordnung für `BAUDCTRLB` (Wort-PC `0x017A`, Opcode `0x9210`, Schreibadresse `0x09A7`). Nach der Anbindung erreichte die ISR beim Lesen von `STATUS` das noch ungetaktete Schieberegister (Wort-PC `0x0117`, Opcode `0x9190`, Leseadresse `0x09A1`).

Mit getaktetem Sender quittierte der PMIC die ersten drei TCC0-Interrupts bei Takt 1.000.002, 2.000.003 und 3.000.002. Der Eintritt wartet auf das Ende des laufenden `RJMP`, daher können die gemessenen Abstände um einen Takt variieren. Das letzte LF war bei Takt 3.018.770 vollständig übertragen. Nach einem frischen Reset war die erste Zeile wieder `TICK 01\r\n`.

Der Node-Test prüft die empfangenen Bytes ab Reset. Mit der AVR-Toolchain im `PATH` baut er zusätzlich aus `main.c`, prüft die ELF-Symbole und die Ladebytes und führt das neu erzeugte HEX aus. Für den Überlauftest ändert er nach der C-Initialisierung das erste Präfixbyte im SRAM zu `X` und setzt den Zähler auf `FE`. Die beiden folgenden Interrupts müssen `XICK FF` und `XICK 00` liefern.

Der Beispielquelltext steht unter MIT. Das mitgelieferte HEX enthält den Startcode von avr-libc. [MIT-Lizenz](../../LICENSE) · [Lizenzhinweis zum Startcode](avr-libc-notice.txt)
