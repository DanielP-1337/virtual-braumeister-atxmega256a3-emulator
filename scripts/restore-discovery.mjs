// Restore local regression assertions from a user-supplied image. The image is read only.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { parseHex } from '../src/hex.mjs';

const sha256 = data => createHash('sha256').update(data).digest('hex');
const snapshots = {
  ldd: '96935a2682818960c5f0c7744a66dbd3fe9e435f3e3e4d15aeb8fe5b439ac554',
  nvm: 'b24b366085976750621e9a9c2b88468669f3731a4228faea20a282f48ba37e14',
  skip: 'f45928d90d45201910f466cd6c530539a0092bb99efc26fb9e7f25b8cb8159a6',
  logical: 'abcf6510a03ca68993438406b3a8e91b82d62debafb2d2e68354f6f5336ad7e0',
  eeprom: '93d9a0dfe1e1094e366d0d0308f24e9208fc4ced8ec702d5cacb32e3516fe9d6',
};
const previousEepromRunners = new Set([
  '904d814134cd5d06e448ad3f08767c7bd07dd20dc509bea58780cbf5c4d3817f',
  '0063f4259c7070734ce694e2570ad0b4bc7292b97985890aeec54651aa164848',
  'd8177cfb5de510cc3adc2a8d5720f0fc0fcdd87a27820315f4f49c049fdfd1ee',
  'a8a2483aea709e8f1e4eb3f7bdc451852c5301088be0dbb778101e668d734578',
  '8c245e1c440b9372b69372b6ac0cc33a1c988e85c7457ac74eeb08e2c91d3753',
  '5f902dd71f53477a2551f4bb06f4483443411b4d945551e45e4e158206e5d30c',
  '7b983fe500becdd61960dee3e1895901ebdbe803154e035560540838a1e2a703',
  '8b6e289f10c17079eefcf2b8a70cc135790fb0afb170c662a033eeb6968a00e8',
  '0f38ab326858d7214734c672c1cb55fc8bd19a51359e59229f02cd9d4c10aba9',
  'ce2cae47f71afcf42a2a734ab530900c0924361ee79baa43fcebb46e78affdfa',
  '742c2671ab10e3d6dd0bd787fd7abdd692c36318b160168015eed4f5174310ef',
  '9f419bb61304e3e28526a951f3859054923dd27e677fcbc19b0f4af72d8d73b7',
  '57aeb582b0d3395d55951c59b90ccdcb89984dd6354192430dcf0b9e171a0daa',
  'e94e428036f06eaf8a43c537bb6fb40afa0ea164e3de38094ac7540b4fb82587',
  'f18b22ff67faae8153ffab22dd78dfe1000df33f10551b4d2f932cfa7b9c5d16',
  'c2e21a4b49049cd1c064a12356047d289da50c4ff35e99e742c9a901abd12dd0',
]);

if (process.argv.length !== 3) throw new Error('Usage: node scripts/restore-discovery.mjs PATH_TO_LOCAL_FIRMWARE.hex');
const firmware = readFileSync(process.argv[2]);
if (sha256(firmware) !== 'c5cea66ff95f62b9e487559d9b2177b84956033854a54ea670a7927731c71847') {
  throw new Error('Expected the original BrewControl 1.1.27 Intel HEX file');
}
const { present, flash } = parseHex(firmware.toString('utf8'));
const pending = [];
for (const [name, digest] of Object.entries(snapshots)) {
  const target = new URL('./discover-' + name + '.mjs', import.meta.url);
  const template = new URL('./discovery-templates/discover-' + name + '.mjs.in', import.meta.url);
  const restored = readFileSync(template, 'utf8').replace(/@FLASH_WORD\(([0-9a-f]{6})\)@/g, (_, hexWord) => {
    const offset = 2 * Number.parseInt(hexWord, 16);
    if (!present[offset] || !present[offset + 1]) throw new Error('Unmapped flash at word ' + hexWord);
    return '0x' + (flash[offset] | (flash[offset + 1] << 8)).toString(16).padStart(4, '0');
  });
  if (sha256(restored) !== digest) throw new Error('Restored source digest mismatch for ' + name);
  const existing = existsSync(target) ? sha256(readFileSync(target)) : null;
  if (existing !== null) {
    if (existing === digest) continue;
    if (name !== 'eeprom' || !previousEepromRunners.has(existing)) {
      throw new Error('Existing local script differs: ' + target.pathname);
    }
  }
  pending.push({ target, restored, existing });
}
for (const { target, restored, existing } of pending) {
  if (existing === null) {
    writeFileSync(target, restored, { flag: 'wx' });
    continue;
  }
  const temporary = new URL(target.href + '.' + process.pid + '.tmp');
  writeFileSync(temporary, restored, { flag: 'wx' });
  try {
    if (sha256(readFileSync(target)) !== existing) throw new Error('Local runner changed during restore');
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
}
console.log('Verified all five source digests. Updated ' + pending.length + ' local discovery scripts.');
