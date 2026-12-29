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
    ldi r18, 128
    ldi r19, 1
; Toggle r18 once per press. Send indexed data pairs, then the XOR check byte.
press:
    lds r16, 0x648
    sbrs r16, 0
    rjmp press
    eor r18, r19
tx0a:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx0a
    ldi r17, 128
    sts 0x9a0, r17
tx0b:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx0b
    ldi r17, 188
    sts 0x9a0, r17
tx1a:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx1a
    ldi r17, 129
    sts 0x9a0, r17
tx1b:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx1b
    ldi r17, 17
    sts 0x9a0, r17
tx2a:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx2a
    ldi r17, 130
    sts 0x9a0, r17
tx2b:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx2b
    ldi r17, 1
    sts 0x9a0, r17
tx3a:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx3a
    ldi r17, 131
    sts 0x9a0, r17
tx3b:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx3b
    ldi r17, 8
    sts 0x9a0, r17
tx4a:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx4a
    ldi r17, 132
    sts 0x9a0, r17
tx4b:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx4b
    ldi r17, 1
    sts 0x9a0, r17
tx5a:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx5a
    ldi r17, 133
    sts 0x9a0, r17
tx5b:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx5b
    ldi r17, 225
    sts 0x9a0, r17
tx6a:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx6a
    ldi r17, 134
    sts 0x9a0, r17
tx6b:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx6b
    ldi r17, 0
    sts 0x9a0, r17
tx14:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx14
    ldi r17, 135
    sts 0x9a0, r17
tx15:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx15
    sts 0x9a0, r18
tx16:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx16
    ldi r17, 72
    sts 0x9a0, r17
    ldi r20, 187
    eor r20, r18
tx17:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp tx17
    sts 0x9a0, r20
; Poll RXCIF before each DATA read.
rx0:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp rx0
    lds r16, 0x9a0
    cpi r16, 139
    brne undo
    rjmp release
undo:
    eor r18, r19
release:
    lds r16, 0x648
    sbrc r16, 0
    rjmp release
    rjmp press
