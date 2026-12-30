import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const output = join(root, 'dist', 'pages');
// This list is also the publishing boundary. The checkout can contain local
// firmware, board captures, and private inputs alongside the public sources.
export const files = [
  'knx-bus.html', 'web/knx-bus.css', 'web/knx-bus.mjs', 'web/knx-bus-link.mjs', 'web/knx-bus-view.mjs',
  'boards/knx/multibus.mjs', 'boards/knx/station.mjs',
  'knx-pair.html', 'web/knx-pair.mjs', 'web/knx-rtc.mjs', 'web/knx-signal.mjs', 'web/knx-qr.mjs',
  'web/vendor/knx-encode.mjs', 'web/vendor/knx-decode.mjs',
  'web/vendor/knx-encode-LICENSE.txt', 'web/vendor/knx-decode-LICENSE.txt', 'boards/knx/pair.mjs',
  'web/knx-start.mjs', 'web/knx-developer.mjs', 'boards/knx/developer.mjs', 'boards/knx/network.mjs',
  'knx.html', 'web/knx.mjs', 'web/knx.css', 'boards/knx/bus.mjs', 'boards/knx/lab.mjs',
  'boards/knx/project.mjs', 'examples/knx/sensor.hex', 'examples/knx/sensor.S',
  'examples/knx/button.hex', 'examples/knx/actuator.hex', 'examples/knx/button.S', 'examples/knx/actuator.S',
  'index.html', 'LICENSE', 'examples/timer-blink/blink.S', 'examples/timer-blink/blink.hex',
  'examples/bluefox/inspect.S', 'examples/bluefox/inspect.hex',
  ...['board', 'camera', 'sensor', 'targets'].map(name => 'boards/bluefox/' + name + '.mjs'),
  ...['watch.hex', 'watch.eep', 'source.zip', 'Build-Watch.ps1'].map(name => 'examples/xproto-watch/' + name),
  ...['board', 'display', 'scope'].map(name => 'boards/xproto-watch/' + name + '.mjs'),
  'web/app.mjs', 'web/scope.mjs', 'web/thermal-plot.mjs', 'web/worker.mjs', 'web/style.css',
  'web/bridge-link.mjs', 'web/wifi-panel.mjs',
  'web/camera-panel.mjs', 'web/camera.css',
  ...['board', 'machine', 'display', 'keys', 'rtc', 'serial', 'calibration-wait', 'quiet-wait', 'counted-wait',
    'kettle', 'brew-profile', 'lcd-transfer', 'idle-panel', 'redpine', 'wifi-uart']
    .map(name => 'boards/braumeister/' + name + '.mjs'),
  ...['hex', 'xmega', 'memory-bus', 'eeprom-storage', 'eeprom-mapping', 'timer-board']
    .map(name => 'src/' + name + '.mjs'),
  ...['ccp', 'gpio', 'mmio-registry', 'pmic', 'tcc0-clock', 'tcc0-counter', 'tcc0-ctrlb',
    'tcc0-intctrla', 'tc0-clock', 'tc0-counter', 'tc0-compare', 'tc0-ctrlb',
    'timer-clock', 'timer-compare', 'timer-registers', 'timer-waveform',
    'adca', 'adca-conversion', 'dacb', 'dfll32m', 'eeprom-page-buffer', 'general-purpose-io',
    'nvm', 'oscillator', 'porte-interrupts', 'spic', 'system-clock', 'tcd1-period', 'twie',
    'usart', 'usart-baud', 'usart-baud-high', 'usart-frame', 'usart-interrupts', 'usartd0']
    .map(name => 'src/peripherals/' + name + '.mjs'),
];

export async function buildPages() {
  await mkdir(output, { recursive: true });
  for (const entry of await readdir(output, { recursive: true, withFileTypes: true })) {
    const name = relative(output, join(entry.parentPath, entry.name)).split(sep).join('/');
    const expected = entry.isDirectory() ? files.some(file => file.startsWith(name + '/')) : entry.isFile() && files.includes(name);
    if (!expected) throw new Error('Unexpected item in Pages output: ' + name);
  }
  for (const file of files) {
    const destination = join(output, file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(root, file), destination);
  }
  console.log('Built ' + files.length + ' public files in dist/pages.');
}
if (import.meta.main) await buildPages();
