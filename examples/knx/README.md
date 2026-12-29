# KNX Virtual Lab v0.1

Run `node scripts/serve-pages.mjs` from the repository root and open
[the local lab](http://127.0.0.1:4173/knx.html). No ETS, hardware or external service is required.
After the initial load, all interaction stays in this tab.

1. Select **Drücken**. Button PC0 goes high for 200 clocks. The AVR sends a write to 1/0/1.
2. Check **Schaltaktor A** and the newest row. ON is `BC 11 01 08 01 E1 00 81 3A`.
3. Select **+ Verbinden**. A third CPU starts with PC0 low and receives future writes.
4. Press twice more. Both outputs go low, then high. **Reset** discards all state.

Each TimerBoard runs at 2 MHz. USARTD0 polls RXCIF and DREIF at 8E1 with BSEL 12.
The button firmware uses 1.1.1 as source. The receive-only actors share an image.
Their 1.1.2 and 1.1.3 labels identify slots in the UI. Neither transmits an address.
The monitor timestamps the last outgoing serial byte in simulated time.
A confirmation indicates a matching subscription, not proof of output state.
The indicators read the actual emulated GPIO outputs.

The byte-level TP-UART2 model accepts reset and indexed start/continue/end pairs
for nine-byte standard DPT 1.001 GroupValueWrite frames. It validates the XOR
check byte before routing. Receive queues serialize bytes without overrun modeling.
No TP1 wire timing, arbitration, RX interrupts, commissioning, KNXnet/IP, physical
bus access or cross-tab networking is implemented. Use the supplied programs for simulation only.

## Rebuild and verify

From the repository root with GNU AVR tools installed, run the following for
both `button` and `actuator` (replace the name in both commands).

```sh
avr-gcc -mmcu=atxmega256a3 -nostdlib -Wl,-e,_start -o button.elf examples/knx/button.S
avr-objcopy -j .text -O ihex button.elf examples/knx/button.hex
node --test tests/knx.test.mjs tests/timer-board.test.mjs tests/usartd0.test.mjs
```

For the offline browser check, install the existing verification dependencies with
`npm ci --prefix verification/browser --ignore-scripts` and run `node verification/browser/knx.mjs`.
