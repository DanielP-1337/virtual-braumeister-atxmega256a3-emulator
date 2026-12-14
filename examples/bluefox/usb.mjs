import { parseArgs } from 'node:util';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { lab, describe, readProfile } from '../../boards/bluefox/usb/descriptors.mjs';
import { serveUsb } from '../../boards/bluefox/usb/usbip.mjs';
import { blockSizes, probe } from './usb-host.mjs';

// Lossless preview of the payload returned by the host, without overlays.
function png({ width, height, channels, bytes }) {
  const chunk = (name, data) => {
    const b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length);
    b.write(name, 4);
    b.set(data, 8);
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
    return b;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, channels === 1 ? 0 : 2], 8);
  const stride = width * channels, rows = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) bytes.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

async function main() {
  const { values: args } = parseArgs({ options: {
    'self-test': { type: 'boolean' }, probe: { type: 'boolean' }, save: { type: 'boolean' },
    port: { type: 'string' }, trace: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    'check-profile': { type: 'string' }, descriptors: { type: 'string' }, 'block-kib': { type: 'string' },
  } });
  if (args.help) {
    console.log([
      'node examples/bluefox/usb.mjs [Optionen]',
      '  ohne Modus           Lokaler USB/IP-Server mit privatem Testgerät 1209:0001',
      '  --self-test          Temporärer Server und vier Testaufnahmen über TCP',
      '  --probe              Vier Aufnahmen am freien lokalen Testserver',
      '  --save               Testaufnahmen als PNG unter private/ speichern',
      '  --block-kib N        Leseblock in KiB (' + blockSizes.join(', ') + ')',
      '  --check-profile FILE Lokale USB-Deskriptoren offline prüfen',
      '  --descriptors FILE   Nur die Deskriptoren anbieten, keine Kamerabefehle',
      '  --port PORT          TCP-Port (Standard 3240, Selbsttest automatisch)',
      '  --trace              Transfer-Metadaten des Servers ausgeben',
    ].join('\n'));
    return;
  }
  const self = args['self-test'], check = args['check-profile'];
  const port = args.port === undefined ? (self ? 0 : 3240) : Number(args.port);
  if ([self, args.probe, check, args.descriptors].filter(v => v !== undefined).length > 1 ||
      (args.save && !self && !args.probe) || ((args.probe || check) && args.trace) ||
      (check !== undefined && args.port !== undefined)) throw new Error('Unvereinbare Optionen. Siehe --help.');
  if (!Number.isInteger(port) || port < (args.port === undefined ? 0 : 1) || port > 65535) throw new Error('Ungültiger Port.');
  const block = Number(args['block-kib'] ?? 16);
  if (!blockSizes.includes(block) || (args['block-kib'] && !self && !args.probe)) {
    throw new Error('Ungültiger Leseblock oder fehlender Testmodus. Siehe --help.');
  }
  const file = check ?? args.descriptors;
  let profile = lab;
  if (file !== undefined) {
    const entry = await stat(file);
    if (!entry.isFile() || entry.size > 300000) throw new Error('Erwartet wird eine kleine JSON-Datei.');
    profile = readProfile(JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')));
  }
  console.log(describe(profile));
  console.log(profile.lab ? 'Privates Testprofil XBF1 für WinUSB. Keine Balluff-Treiberkennung.' :
    'Nur Deskriptoren. Herstellerbefehle und Bilddaten sind in diesem Profil gesperrt.');
  if (check !== undefined) return;
  const trace = args.trace ? event => console.log(JSON.stringify(event)) : undefined;
  const server = args.probe ? null : await serveUsb({ port, profile, trace });
  if (server) console.log('USB/IP 1.1.1 · 127.0.0.1:' + server.port + ' · Bus 1-1');
  if (!self && !args.probe) {
    console.log('Bereit. Zum Beenden Strg+C drücken.');
    process.once('SIGINT', () => server.close());
    process.once('SIGTERM', () => server.close());
    return;
  }
  try {
    let output;
    if (args.save) {
      const base = fileURLToPath(new URL('../../private/', import.meta.url));
      await mkdir(base, { recursive: true });
      output = await mkdtemp(join(base, 'bluefox-usb-'));
    }
    await probe(server?.port ?? port, async frame => {
      const { name, width, height, channels, bytes, mean, pins } = frame;
      console.log([name, width + '×' + height, channels === 1 ? 'Mono8' : 'RGB24', bytes.length + ' Bytes',
        'Grauwert ' + mean, ['gesperrt', 'Freigabe', 'AVR-Timeout'][pins]].join(' · '));
      if (output) await writeFile(join(output, name + '.png'), png(frame), { flag: 'wx' });
    }, block);
    console.log('USB/IP-Test bestanden. Vier Bilder über EP 0x81 empfangen und geprüft.');
    if (output) console.log(resolve(output));
  } finally {
    await server?.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
