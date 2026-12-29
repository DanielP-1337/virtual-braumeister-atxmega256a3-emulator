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
; SRAM 0x2000..3 holds source and destination, high byte first.
; PC0 triggers one write. r20 accumulates the inverted XOR.
press:
    lds r16, 0x648
    sbrs r16, 0
    rjmp press
    ldi r20, 255
    ; Toggle the last confirmed group value (APDU byte).
    lds r18, 0x2004
    ldi r19, 1
    eor r18, r19
cmd0:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd0
    ldi r17, 128
    sts 0x9a0, r17
data0:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data0
    ldi r17, 188
    eor r20, r17
    sts 0x9a0, r17
cmd1:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd1
    ldi r17, 129
    sts 0x9a0, r17
data1:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data1
    lds r17, 0x2000
    eor r20, r17
    sts 0x9a0, r17
cmd2:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd2
    ldi r17, 130
    sts 0x9a0, r17
data2:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data2
    lds r17, 0x2001
    eor r20, r17
    sts 0x9a0, r17
cmd3:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd3
    ldi r17, 131
    sts 0x9a0, r17
data3:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data3
    lds r17, 0x2002
    eor r20, r17
    sts 0x9a0, r17
cmd4:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd4
    ldi r17, 132
    sts 0x9a0, r17
data4:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data4
    lds r17, 0x2003
    eor r20, r17
    sts 0x9a0, r17
cmd5:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd5
    ldi r17, 133
    sts 0x9a0, r17
data5:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data5
    ldi r17, 225
    eor r20, r17
    sts 0x9a0, r17
cmd6:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd6
    ldi r17, 134
    sts 0x9a0, r17
data6:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data6
    ldi r17, 0
    eor r20, r17
    sts 0x9a0, r17
cmd7:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd7
    ldi r17, 135
    sts 0x9a0, r17
data7:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data7
    eor r20, r18
    sts 0x9a0, r18
cmd8:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp cmd8
    ldi r17, 72
    sts 0x9a0, r17
data8:
    lds r16, 0x9a1
    sbrs r16, 5
    rjmp data8
    sts 0x9a0, r20
confirm:
    lds r16, 0x9a1
    sbrs r16, 7
    rjmp confirm
    lds r16, 0x9a0
    cpi r16, 139
    brne release
    sts 0x2004, r18
release:
    lds r16, 0x648
    sbrc r16, 0
    rjmp release
    rjmp press
