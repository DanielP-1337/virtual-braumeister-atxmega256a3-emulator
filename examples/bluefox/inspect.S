/* SPDX-License-Identifier: MIT
 * ATxmega256A3 at its 2 MHz reset clock. The virtual PC bridge accepts a
 * rising edge on PC0 and presents the mean intensity on PA when PC1 is high.
 * PB holds the threshold. PD2 marks a valid report, PD1 a timeout, PD0 a pass.
 */
#include <avr/io.h>

.equ period, (2000000 / 8 / 10) - 1
.equ attempts, 12500
.section .text
.global _start
_start:
    rjmp reset
    .org 4 * TCC0_OVF_vect_num, 0xff
    rjmp inspect
    .org _VECTORS_SIZE, 0xff

reset:
    ldi r16, 1
    sts PORTC_DIRSET, r16
    ldi r17, 7
    sts PORTD_DIRSET, r17
    ldi r18, lo8(period)
    sts TCC0_PER, r18
    ldi r18, hi8(period)
    sts TCC0_PER + 1, r18
    sts TCC0_INTCTRLA, r16
    sts PMIC_CTRL, r16
    ldi r18, 4                  /* TC_CLKSEL_DIV8 */
    sts TCC0_CTRLA, r18
    sei
idle:
    rjmp idle

/* The foreground only idles. All working registers belong to this ISR. */
inspect:
    sts PORTD_OUTCLR, r17
    sts PORTC_OUTSET, r16
    ldi r24, lo8(attempts)
    ldi r25, hi8(attempts)
    sts PORTC_OUTCLR, r16
poll:
    lds r18, PORTC_IN
    sbrc r18, 1
    rjmp measure
    sbiw r24, 1
    brne poll                   /* 8 clocks per failed poll, about 50 ms total */
    ldi r19, 6                  /* Valid, timeout, no pass */
    rjmp report
measure:
    lds r20, PORTA_IN
    lds r21, PORTB_IN
    ldi r19, 4
    cp r20, r21
    brsh report
    ldi r19, 5
report:
    sts PORTD_OUT, r19
    reti
