; SPDX-License-Identifier: MIT
; 2 MHz, USARTD0 8E1. PD3 transmits, PC0 is the local switch signal.
.text
.global _start
_start:
    ldi r16, 8
    sts 0x661, r16
    ldi r16, 12
    sts 0x9a6, r16
    ldi r16, 0x23
    sts 0x9a5, r16
    ldi r16, 0x18
    sts 0x9a4, r16
    ldi r16, 1
    sts 0x641, r16
; Poll RXCIF before each DATA read.
rx0:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx0
    lds r17, 0x9a0
rx1:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx1
    lds r18, 0x9a0
rx2:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx2
    lds r19, 0x9a0
rx3:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx3
    lds r20, 0x9a0
rx4:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx4
    lds r21, 0x9a0
rx5:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx5
    lds r22, 0x9a0
rx6:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx6
    lds r23, 0x9a0
rx7:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx7
    lds r24, 0x9a0
rx8:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx8
    lds r25, 0x9a0
    ; Check group address in SRAM, routing, length and APDU before driving PC0.
    lds r16, 0x2002
    cp r20, r16
    brne reject
    lds r16, 0x2003
    cp r21, r16
    brne reject
    cpi r22, 225
    brne reject
    cpi r23, 0
    brne reject
    cpi r24, 128
    brne testOn
    rjmp apply
testOn:
    cpi r24, 129
    brne reject
apply:
    andi r24, 1
    sts 0x644, r24
reject:
    rjmp rx0
