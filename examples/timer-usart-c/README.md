# TCC0 and USARTD0 in AVR C

**English (US)** · [Deutsch (DE)](README.de.md)

This ATxmega256A3 example sends one line every 500 ms on PD3 (USARTD0 TX). On hardware, use the 2 MHz reset clock. Connect PD3 to the RX input of a UART adapter with compatible logic levels and connect the grounds. Set the terminal to 9600 baud, 8 data bits, no parity, and one stop bit.

## Run the demo

From the repository root, run the example with Node.js 24.

```sh
node examples/timer-usart-c/run.mjs
```

The runner loads the included `tick.hex` with `parseHex`, starts the `TimerBoard` at the reset vector, and runs for 1.6 seconds of simulated time. It writes 27 bytes to standard output, including a CRLF at the end of each line.

```text
TICK 01
TICK 02
TICK 03
```

The firmware counts in hexadecimal from `01` through `FF`, wraps to `00`, and keeps counting. In normal mode, with a 2 MHz clock and a divide-by-64 prescaler, TCC0 counts from 0 through 15,624. Overflows occur exactly 1,000,000 CPU cycles apart.

Before each write to the USART `DATA` register, the interrupt service routine (ISR) waits for `DREIF`. When the shift register takes a byte, the transmit buffer is ready for the next one. With `BSEL=12`, `BSCALE=0`, and `CLK2X=0`, each bit takes `16 × (12 + 1) = 208` cycles, yielding about 9,615 baud. The `onTransmit(cycle, byte)` callback receives each 8N1 character at the end of its stop bit, 2,080 cycles per character. If the transmit buffer is empty at that point, the USART sets `TXCIF`.

## Build the firmware

Install avr-gcc, avr-libc, and the AVR binutils. Run these commands from the repository root.

```sh
cd examples/timer-usart-c
avr-gcc -mmcu=atxmega256a3 -DF_CPU=2000000UL -std=gnu11 -Os -Wall -Wextra -o tick.elf main.c
avr-objcopy -O ihex -j .text -j .data tick.elf tick.hex
node run.mjs
```

You can also flash `tick.hex` to the microcontroller. The linker uses the ATxmega256A3 vector table, the standard avr-libc startup code, and the default linker script.

## Inspect the ELF and verify execution

Run these commands from the example directory after building `tick.elf`.

```sh
avr-nm -n -S tick.elf
avr-objdump -h -s -j .data tick.elf
avr-objdump -d tick.elf
node --test ../../tests/timer-usart-c.test.mjs ../../tests/usartd0.test.mjs
```

The addresses below are from the included build with avr-gcc 14.2.0, avr-libc 2.2.1, and GNU Binutils 2.43.90.20250122. Flash addresses are byte addresses, as shown by `avr-objdump`.

| Check | Observation |
| --- | --- |
| Reset path | The `JMP` at `0x0000` reaches `__init` at `0x01E8`. After `__do_copy_data` and `__do_clear_bss`, the `CALL` at `0x0222` invokes `main` at `0x02EA`. |
| `tick_prefix` | `avr-nm` reports type `d` and a size of 6 bytes. The startup code copies `54 49 43 4B 20 00` from flash at `0x0330` to SRAM at `0x2000`. The HEX file contains all six load bytes. The ISR reads the prefix from SRAM with `LD`. |
| `tick_count` | Type `b`, size 1 byte, at SRAM address `0x2006`. The startup code clears this byte before `main`. |
| Timer ISR | Vector 14 at `0x0038` jumps to `__vector_14` at `0x023C`. The compiler generates the register save sequence and the `RETI` at `0x02E0`. |

During the first run, `TimerBoard` lacked a register mapping for `BAUDCTRLB` (word PC `0x017A`, opcode `0x9210`, write address `0x09A7`). Once that register was mapped, the ISR reached the `STATUS` read while the shift register still lacked a clock model (word PC `0x0117`, opcode `0x9190`, read address `0x09A1`).

With the transmit clock in place, the PMIC accepted the first three TCC0 interrupts at CPU cycles 1,000,002, 2,000,003, and 3,000,002. Interrupt entry waits for the current `RJMP` instruction to finish, so the measured intervals can vary by one cycle. The final LF finished transmitting at cycle 3,018,770. After a fresh reset, the first line was `TICK 01\r\n` again.

The Node.js test checks the bytes received starting at reset. With the AVR toolchain on `PATH`, it also builds `main.c`, checks the ELF symbols and load bytes, and runs the newly generated HEX file. To test counter wraparound, it changes the first byte of the prefix in SRAM to `X` and sets the counter to `FE` after C startup. The next two interrupts must produce `XICK FF` and `XICK 00`.

The example source uses the MIT License. The included HEX file contains startup code from avr-libc. [MIT license](../../LICENSE) · [avr-libc startup code license notice](avr-libc-notice.txt)
