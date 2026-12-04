// USARTF0 receives the Redpine module's 8N2 frames. A two-byte hardware FIFO
// holds them until the AVR reads DATA in its RX-complete interrupt handler.
export function attachWifiReceiver(machine, peer) {
  const { cpu, pmic, usart } = machine;
  const io = cpu.bus.mmio.handlers;
  const fifo = [];
  let overflow = false;
  function advance(cycle) {
    while (peer.next() <= cycle) {
      const byte = peer.take();
      if (!(usart.ctrlb & 0x10)) continue;
      if (fifo.length < 2) fifo.push(byte);
      else overflow = true;
    }
  }
  const idle = pmic.sourcesIdle;
  if (idle) pmic.sourcesIdle = cycle => !fifo.length && cycle < peer.next() && idle(cycle);
  pmic.sources.push(cycle => {
    advance(cycle);
    if (!fifo.length) return null;
    const level = io.get(0x0ba3).read(cycle) >>> 4 & 3;
    return level ? { peripheral: 'USARTF0', source: 'rxc', vectorWord: 0xee, level } : null;
  });
  io.get(0x0ba0).read = cycle => {
    advance(cycle);
    overflow = false;
    return fifo.shift() ?? 0;
  };
  cpu.bus.mmio.map(0x0ba1, { read(cycle) {
    advance(cycle);
    return (fifo.length ? 0x80 : 0) | (usart.dataRegisterEmptyAt(cycle) ? 0x20 : 0) | (overflow ? 8 : 0);
  } });
  return advance;
}
