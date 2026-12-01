// ATxmega256A3 GPIO.GPIOR0–GPIORF. XMEGA A manual, sections 4.8.1 and 4.18.1.
// This bank shares the I/O address space with IN/OUT and ordinary data accesses.
export function registerGeneralPurposeIO(registry) {
  const bytes = new Uint8Array(16);
  for (let address = 0; address < bytes.length; address++) {
    if (registry.handlers.has(address)) throw new Error('General purpose I/O registration collision');
  }
  for (let address = 0; address < bytes.length; address++) {
    registry.map(address, {
      read: () => bytes[address],
      write: value => { bytes[address] = value; return bytes[address]; },
    });
  }
  return bytes;
}
