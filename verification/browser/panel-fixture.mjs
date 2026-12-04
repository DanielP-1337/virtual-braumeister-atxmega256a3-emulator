// MIT test program for the browser. Draw a pixel on the SPI LCD, then put the
// sampled PF4–PF7 mask in its red channel. It contains no vendor firmware.
export function panelTestHex() {
  const words = [];
  const ldi = value => words.push(0xe000 | (value & 15) | ((value & 0xf0) << 4)); // R16
  const store = address => words.push(0x9300, address); // STS address,R16
  function write(address, value) { ldi(value); store(address); }
  function transfer() {
    store(0x08c3);
    for (let i = 0; i < 32; i++) words.push(0); // Eight bits at CLK/4
  }
  function send(value) { ldi(value); transfer(); }
  function command(index) {
    write(0x0644, 0); // CS low, PC3 selects index
    send(0); send(index);
    write(0x0644, 8);
  }
  write(0x0640, 0xb8); // PORTC DIR, including MOSI, SCK, CS and D/C
  write(0x08c0, 0x50); // SPIC master
  command(0x22); send(0); send(0x22); send(0x33);
  const poll = words.length;
  words.push(0x9110, 0x06a8, 0x7f10); // LDS R17,PORTF.IN; ANDI R17,0xf0
  words.push(0xf001 | (((poll - words.length - 1) & 127) << 3)); // BREQ poll
  command(0x4f); send(0); send(0); // Reset the one-pixel window cursor
  command(0x22);
  words.push(0x2f01); // MOV R16,R17
  transfer(); send(0x88); send(0x44);
  words.push(0xc000 | ((poll - words.length - 1) & 0xfff));
  const bytes = words.flatMap(word => [word & 255, word >>> 8]);
  const lines = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const data = bytes.slice(offset, offset + 16);
    const record = [data.length, offset >>> 8, offset & 255, 0, ...data];
    record.push(-record.reduce((sum, byte) => sum + byte, 0) & 255);
    lines.push(':' + record.map(b => b.toString(16).padStart(2, '0')).join(''));
  }
  return lines.join('\n') + '\n:00000001FF\n';
}
