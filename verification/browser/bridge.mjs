import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { servePages } from '../../scripts/serve-pages.mjs';

// All command/recipe writes go to a fresh upstream Bridge on anonymous local
// ports. No HA installation, persisted Bridge state, or cloud account is used.
const [hex, source, recipeFile, published] = process.argv.slice(2);
if (!hex || !source) throw new Error('Supply a local HEX and upstream bridge.py. Optionally add an HBAC recipes JSON and Pages URL.');
const { recipes } = recipeFile ? JSON.parse(await readFile(recipeFile, 'utf8')) : {
  recipes: [{ name: 'Browser Pils', mash_in_temperature: 62, rests: [
    { temperature: 63, minutes: 12 }, { temperature: 72, minutes: 8 },
  ], boil_minutes: 15, boil_temperature: 100, hop_additions: [10] }],
};
const fixture = fileURLToPath(new URL('./bridge-fixture.py', import.meta.url));
const child = spawn(process.env.BRIDGE_TEST_PYTHON || 'python', [fixture, source], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: child.stdout });
const exited = once(child, 'close');
let site, browser;
try {
  const ports = await Promise.race([
    once(lines, 'line').then(([value]) => JSON.parse(value)),
    exited.then(([code]) => { throw new Error('Local Bridge fixture exited ' + code); }),
  ]);
  site = await servePages({ port: 0, bridge: ports.device });
  const url = new URL(published ?? site.url);
  url.searchParams.set('board', 'braumeister');
  url.searchParams.set('wlan', 'bridge');
  url.searchParams.set('relayPort', new URL(site.url).port);
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome' });
  async function openPanel() {
    const context = await browser.newContext();
    if (published) await context.grantPermissions(['local-network-access'], { origin: url.origin });
    const panel = await context.newPage();
    await panel.goto(url.href);
    return panel;
  }
  async function startFirmware(panel) {
    await panel.locator('#file').setInputFiles(hex);
    await panel.selectOption('#speed', '16');
    await panel.getByRole('button', { name: 'Starten', exact: true }).click();
  }
  const page = await openPanel();
  await startFirmware(page);

  async function api(endpoint, data) {
    const response = await fetch(new URL(endpoint, ports.api), data ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    } : {});
    if (!response.ok) throw new Error('Test Bridge ' + endpoint + ': HTTP ' + response.status + ' ' + await response.text());
    return response.json();
  }
  async function until(label, read, timeout = 90000) {
    const end = Date.now() + timeout;
    do {
      if (await page.locator('#notice').isVisible()) throw new Error(await page.locator('#notice').textContent());
      const value = await read();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 150));
    } while (Date.now() < end);
    throw new Error(label + ': ' + await page.locator('#wifi-status').textContent());
  }
  const devices = async () => (await api('api/status')).devices;
  const home = await until('first real status', async () => (await devices()).find(d => d.bm_stat?.split(';')[3]?.split('X')[3] === '101'));
  const id = home.device_id;
  assert.match(id, /^02[0-9a-f]{14}$/i);
  assert.equal((await devices()).length, 1);
  assert.equal(Number(home.bm_stat.split(';')[3].split('X')[5]), 12);
  await until('visible virtual device identity', async () => (await page.locator('#wifi-device').textContent()).includes(id));
  console.log('Real firmware reports main menu, 12 °C and its own device ID through the Bridge.');
  for (const action of ['open_settings', 'close_settings']) {
    // Let the firmware finish the previous key transition and send another
    // idle status before queuing the next key on the upstream Bridge.
    const previous = (await devices())[0].bm_stat_received;
    const sourceScreen = action === 'open_settings' ? '101' : '8101';
    await until('fresh screen before ' + action, async () => {
      const [device] = await devices();
      return device.bm_stat_received > previous && device.bm_stat?.split(';')[3]?.split('X')[3] === sourceScreen;
    });
    await api('api/control', { action, device_id: id });
    await until(action, async () => {
      const command = await api('api/control');
      if (['expired', 'unconfirmed', 'state_changed'].includes(command.result)) throw new Error(action + ' ' + command.result);
      return command.action === action && command.result === 'confirmed';
    });
  }
  console.log('The Bridge confirmed remote open/close of Settings.');
  const readiness = await api('api/recipes/readiness?device_id=' + id);
  assert.equal(readiness.ready_for_upload, true, JSON.stringify(readiness.blocking_reasons));
  const job = await api('api/recipes', { device_id: id, recipes });
  await until('firmware recipe readback', async () => {
    const result = await api('api/recipes?job_id=' + job.job_id);
    if (['unconfirmed', 'state_changed'].includes(result.result) || result.content_verification === 'mismatch') {
      throw new Error(JSON.stringify(result));
    }
    return result.result === 'confirmed' && result.written === recipes.length && result.content_verification === 'matched';
  });
  console.log('Recipe upload confirmed with matching content in a fresh firmware readback.');
  const [before] = await devices();
  await page.reload();
  await startFirmware(page);
  await until('persistent virtual recipe', async () => {
    const [device] = await devices();
    return device.device_id === id && device.rz_received > before.rz_received && device.rz?.includes(recipes[0].name);
  });
  console.log('The same device reported its uploaded recipe again after a reload.');

  // The actual LCD must also expose the WLAN module to the operator. Wait for
  // each yellow menu selection before sending the next physical softkey pulse.
  await until('main menu after reload', async () => {
    const [device] = await devices();
    return device.bm_stat_received > before.bm_stat_received && device.bm_stat?.split(';')[3]?.split('X')[3] === '101';
  });
  const key = index => page.locator('#softkeys button').nth(index - 1).click();
  await key(1);
  for (let row = 0; row <= 6; row++) {
    if (row > 0) await key(2);
    await until('settings selection ' + row, () => page.locator('#lcd').evaluate((canvas, y) => {
      const [r, g, b] = canvas.getContext('2d').getImageData(10, y, 1, 1).data;
      return r > 170 && g > 170 && b < 80;
    }, 46 + row * 18));
  }
  await key(4);
  // Digest only the native WiFi Setup title and BrewLab SSID. The firmware
  // draws both over SPI; the time, IP address and identity are outside them.
  await until('native WiFi Setup and BrewLab SSID on the LCD', () => page.locator('#lcd').evaluate(async canvas => {
    const ctx = canvas.getContext('2d');
    const bytes = Uint8Array.from([...ctx.getImageData(0, 0, 85, 24).data, ...ctx.getImageData(13, 33, 63, 12).data]);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('') ===
      'c23f6794aa29b71e36db145b8f54e4d0f8cfc60d5924d1ffd5a7048d834a07c5';
  }));
  console.log('The firmware drew WiFi Setup and its BrewLab network on the browser LCD.');
  for (const screen of ['8101', '101']) {
    const previous = (await devices())[0].bm_stat_received;
    await key(1);
    await until('return from WiFi Setup to screen ' + screen, async () => {
      const [device] = await devices();
      return device.bm_stat_received > previous && device.bm_stat?.split(';')[3]?.split('X')[3] === screen;
    });
  }
  console.log('The firmware returned from WiFi Setup through Settings to the main menu.');

  // A second browser profile models another controller on the same Bridge.
  // Its initial EEPROM must still contain the example recipe.
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const secondPanel = await openPanel();
  await startFirmware(secondPanel);
  await until('two distinct controllers on the same Bridge', async () => {
    const list = await devices();
    const second = list.find(device => device.device_id !== id);
    if (!second?.rz?.includes('Beispielsud') || !second.bm_stat) return false;
    assert.match(second.device_id, /^02[0-9a-f]{14}$/i);
    assert.equal(list.length, 2);
    assert.ok(list.find(device => device.device_id === id).rz.includes(recipes[0].name));
    return true;
  });
  console.log('The Bridge listed both virtual controllers by separate IDs with their own recipes.');
  if (process.env.BRIDGE_TEST_BACKGROUND_CHROME) {
    await secondPanel.getByRole('button', { name: 'Pause', exact: true }).click();
    const { verifyBackgroundKeys } = await import('./background-keys.mjs');
    await verifyBackgroundKeys(process.env.BRIDGE_TEST_BACKGROUND_CHROME, url.href, hex, api);
  }
} finally {
  await browser?.close();
  if (site) await new Promise(resolve => site.server.close(resolve));
  lines.close();
  child.stdin.end();
  await exited;
}
