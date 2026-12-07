/* SPDX-License-Identifier: MIT */
#include <avr/io.h>
#include <avr/interrupt.h>
#include <stdint.h>

static uint8_t tick_count;
/* Keep the SRAM reads visible when compiling this startup example with -Os. */
static volatile char tick_prefix[] = "TICK ";

static void send_byte(uint8_t byte)
{
    while (!(USARTD0.STATUS & USART_DREIF_bm)) {
    }
    USARTD0.DATA = byte;
}

static uint8_t hex_digit(uint8_t nibble)
{
    return nibble < 10 ? '0' + nibble : 'A' + nibble - 10;
}

ISR(TCC0_OVF_vect)
{
    uint8_t tick = ++tick_count;
    for (uint8_t i = 0; i < sizeof tick_prefix - 1; ++i) {
        send_byte(tick_prefix[i]);
    }
    send_byte(hex_digit(tick >> 4));
    send_byte(hex_digit(tick & 0x0f));
    send_byte('\r');
    send_byte('\n');
}

int main(void)
{
    PORTD.OUTSET = PIN3_bm;  /* TX idle level */
    PORTD.DIRSET = PIN3_bm;
    USARTD0.BAUDCTRLB = 0;   /* BSCALE = 0, upper BSEL bits = 0 */
    USARTD0.BAUDCTRLA = 12;
    USARTD0.CTRLC = USART_CMODE_ASYNCHRONOUS_gc | USART_PMODE_DISABLED_gc | USART_CHSIZE_8BIT_gc;
    USARTD0.CTRLB = USART_TXEN_bm;  /* CLK2X = 0 */

    TCC0.CTRLB = TC_WGMODE_NORMAL_gc;
    TCC0.PER = 15624;  /* 15,625 counts at 2 MHz / 64 */
    TCC0.INTCTRLA = TC_OVFINTLVL_LO_gc;
    PMIC.CTRL = PMIC_LOLVLEN_bm;
    sei();
    TCC0.CTRLA = TC_CLKSEL_DIV64_gc;
    for (;;) {
    }
}
