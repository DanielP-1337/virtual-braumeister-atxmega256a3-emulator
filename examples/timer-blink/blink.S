/* SPDX-License-Identifier: MIT
 * ATxmega256A3, reset clock 2 MHz. Connect an active-high LED to PC0.
 * The low-level TCC0 overflow interrupt toggles the output every 500 ms.
 */
#include <avr/io.h>

.equ period, (2000000 / 64 / 2) - 1
.section .text
.global _start
_start:
    rjmp reset
    .org 4 * TCC0_OVF_vect_num, 0xff
    rjmp timer_overflow
    .org _VECTORS_SIZE, 0xff

reset:
    ldi r17, 1
    sts PORTC_DIRSET, r17
    ldi r16, lo8(period)
    sts TCC0_PER, r16
    ldi r16, hi8(period)
    sts TCC0_PER + 1, r16
    sts TCC0_INTCTRLA, r17       /* Low-level overflow interrupt */
    sts PMIC_CTRL, r17           /* Enable low-level interrupts */
    ldi r16, 5                   /* TC_CLKSEL_DIV64 */
    sts TCC0_CTRLA, r16
    sei
idle:
    rjmp idle

timer_overflow:
    sts PORTC_OUTTGL, r17        /* r17 is constant; STS preserves SREG */
    reti
