import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// A synthetic calibration and two named recipes for offline sensitivity tests.
export function createBrewTestEeprom(firstTarget = 63, layout = 'unmarked38') {
  if (!Number.isInteger(firstTarget) || firstTarget < 0 || firstTarget > 100) throw new RangeError('Expected a first recipe target from 0 to 100 degrees');
  if (!['unmarked38','current38','legacy32'].includes(layout)) throw new RangeError('Expected the unmarked38, current38 or legacy32 recipe layout');
  const image = Buffer.alloc(4096,0xff);
  image.writeUInt16LE(0,0);
  image.writeUInt16LE(2,2);
  if (layout === 'current38') image[0x0c] = 0xaa;
  for (let row = 0; row < 17; row++) {
    const at = 0x100 + 8*row;
    image.writeInt16LE(-30 + 10*row,at);
    image.writeUInt16LE(128 + 200*row,at+2);
    image.writeFloatLE(20,at+4);
  }
  for (const [slot,target] of [firstTarget,72].entries()) {
    const stride = layout === 'legacy32' ? 32 : 38;
    const name = 0x60 + 16*slot, record = 0x200 + stride*slot;
    image.fill(0,name,name+16);
    image.write('Testrezept '+target+'C',name,'latin1');
    const words = [target,5,65,10,72,5,75,0,78,0,100,60,67,0,0,0,0,0,0];
    words.slice(0,stride/2).forEach((value,i) => image.writeUInt16LE(value,record+2*i));
  }
  return image;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , output, target = '63', layout = 'unmarked38', ...extra] = process.argv;
  if (!output || extra.length || !/^\d+$/.test(target)) throw new Error('Usage: node brew-test-eeprom.mjs NEW_OUTPUT.bin [FIRST_TARGET_DEGREES] [unmarked38|current38|legacy32]');
  writeFileSync(output,createBrewTestEeprom(Number(target),layout),{flag:'wx'});
}
