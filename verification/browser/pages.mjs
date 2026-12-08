import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { servePages } from '../../scripts/serve-pages.mjs';
import { panelTestHex } from './panel-fixture.mjs';

// Use the system browser. The default tests the staged site under a project
// subpath. An optional URL runs the same checks against a live deployment.
const target = process.argv[2];
const local = target ? null : await servePages({ port: 0, base: '/project-preview/' });
let browser;
try {
  const channel = process.platform === 'win32' ? 'msedge' : 'chrome';
  browser = await chromium.launch({ channel });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'de-DE' });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) problems.push(response.status() + ' ' + response.url());
  });
  const status = text => page.waitForFunction(value => document.querySelector('#status').textContent === value, text);
  const upload = (name, records) => page.locator('#file').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(records + '\n:00000001FF\n'),
  });
  const filename = name => page.waitForFunction(value => document.querySelector('#filename').textContent === value, name);
  const button = name => page.getByRole('button', { name, exact: true });
  const snapshot = () => page.locator('#machine-title + span, .registers dd, #pin-label').allTextContents();
  async function checkLayout(width, name) {
    await page.setViewportSize({ width, height: width < 500 ? 840 : 900 });
    const sizes = await page.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
    assert.ok(sizes[1] <= sizes[0], 'horizontal overflow at ' + width + 'px');
    if (process.env.XMEGA_SCREENSHOT_DIR) {
      await mkdir(process.env.XMEGA_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: join(process.env.XMEGA_SCREENSHOT_DIR, name + '.png'), fullPage: true });
    }
  }

  const url = target ?? local.url;
  assert.equal((await page.goto(url)).status(), 200);
  await status('Läuft');
  assert.ok(await page.locator('#brew-controls').isHidden());
  await page.locator('#lamp[data-drive=high]').waitFor();
  await page.locator('#lamp[data-drive=low]').waitFor();
  await page.waitForFunction(() => Number(document.querySelector('#interrupts').textContent) >= 3);
  await checkLayout(1280, 'desktop');
  await checkLayout(375, 'mobile');
  await checkLayout(320, 'narrow');
  await button('Pause').click();
  await status('Pausiert');
  const paused = await snapshot();
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.deepEqual(await snapshot(), paused);
  await button('Reset').click();
  await page.waitForFunction(() => document.querySelector('#pc').textContent === '0x00000');
  assert.equal(await page.locator('#elapsed').textContent(), '0,000 s');
  await button('Einzelschritt').click();
  await page.waitForFunction(() => document.querySelector('#pc').textContent !== '0x00000');

  const requests = [];
  context.on('request', req => requests.push([req.method(), req.url()]));
  await context.setOffline(true);
  await upload('local-idle.hex', ':02000000FFCF30');
  await filename('local-idle.hex');
  await status('Pausiert');
  await button('Starten').click();
  await page.waitForFunction(() => document.querySelector('#elapsed').textContent !== '0,000 s');
  await button('Pause').click();
  await status('Pausiert');
  assert.equal(await page.locator('#pc').textContent(), '0x00000');
  assert.equal(await page.locator('#pin-label').textContent(), 'PC0 hochohmig');
  assert.equal(await page.locator('#interrupts').textContent(), '0');
  const idle = await snapshot();
  await upload('bad-checksum.hex', ':02000000FFCF31');
  await page.getByRole('alert').filter({ hasText: 'checksum' }).waitFor();
  assert.deepEqual(await snapshot(), idle);
  await upload('missing-reset.hex', ':02000200FFCF2E');
  await page.getByRole('alert').filter({ hasText: 'Resetvektor' }).waitFor();
  assert.equal(await page.locator('#filename').textContent(), 'local-idle.hex');
  await upload('fault.hex', ':02000000FFFF00');
  await filename('fault.hex');
  await button('Einzelschritt').click();
  await status('Angehalten');
  assert.match(await page.getByRole('alert').textContent(), /PC \(Wort\) 0x00000 · Opcode 0xFFFF/);
  assert.equal(await button('Starten').isDisabled(), true);
  await button('Reset').click();
  await status('Pausiert');
  await button('Demo laden').click();
  await filename('blink.hex');
  await status('Läuft');
  await page.locator('#lamp[data-drive=high]').waitFor();
  await page.selectOption('#board-model', 'braumeister');
  await filename('fault.hex'); // Last local image is available when switching boards.
  await status('Pausiert');
  await page.selectOption('#volume', '10');
  await page.selectOption('#speed', '16');
  await page.waitForFunction(() => document.querySelector('#fill').textContent === '10 L · 2.000 W');
  assert.equal(await page.locator('#water').textContent(), '12,0 °C');
  await page.locator('#file').setInputFiles({ name: 'free-panel-test.hex', mimeType: 'text/plain', buffer: Buffer.from(panelTestHex()) });
  await filename('free-panel-test.hex');
  await button('Starten').click();
  const pixel = rgba => page.waitForFunction(expected => {
    const data = document.querySelector('#lcd').getContext('2d').getImageData(0, 0, 1, 1).data;
    return expected.every((value, i) => value === data[i]);
  }, rgba);
  await pixel([0, 0x22, 0x33, 255]);
  await checkLayout(320, 'panel');
  for (let i = 0; i < 4; i++) {
    if (i % 2) await page.keyboard.press(String(i + 1));
    else await page.locator('#softkeys button').nth(i).click();
    await pixel([1 << (i + 4), 0x88, 0x44, 255]);
  }
  await button('Pause').click();
  await status('Pausiert');
  const stoppedAt = await page.locator('#elapsed').textContent();
  await page.selectOption('#speed', '2');
  await page.selectOption('#volume', '20');
  await page.waitForFunction(() => document.querySelector('#fill').textContent === '20 L · 2.000 W');
  assert.equal(await page.locator('#elapsed').textContent(), stoppedAt);
  await button('Reset').click();
  await status('Pausiert');
  await pixel([0, 0, 0, 0]);
  assert.equal(await page.locator('#speed').inputValue(), '2');
  assert.equal(await page.locator('#water').textContent(), '12,0 °C');
  await page.selectOption('#board-model', 'timer');
  await filename('blink.hex');
  await status('Läuft');
  assert.deepEqual(requests, [], 'file selection, execution and demo restore must work without network traffic');
  await context.setOffline(false);
  const direct = new URL(url);
  direct.searchParams.set('board', 'braumeister');
  await page.goto(direct.href);
  await status('Keine Firmware');
  assert.equal(await page.locator('#board-model').inputValue(), 'braumeister');
  assert.equal(await page.locator('#filename').textContent(), '–');
  await page.selectOption('#board-model', 'xproto-watch');
  await status('Läuft');
  await page.waitForFunction(() => Number(document.querySelector('#divider').textContent) >= 1);
  const watchImage = () => page.locator('#watch-lcd').evaluate(canvas => canvas.toDataURL());
  const about = await watchImage();
  await button('KML, Mitte links').click();
  await page.waitForFunction(previous => document.querySelector('#watch-lcd').toDataURL() !== previous, about);
  for (const width of [1280, 320]) {
    await checkLayout(width, 'watch-' + width);
    const lcd = await page.locator('#watch-lcd').boundingBox();
    const stage = await page.locator('#watch-stage').boundingBox();
    assert.ok(Math.abs(lcd.width - lcd.height) < 1, 'watch pixels stay square');
    const keys = {};
    for (const [pin, name] of ['KBR', 'K3', 'K2', 'K1', 'KBL', 'KML', 'KUR', 'KUL'].entries()) {
      const key = page.locator('[data-watch-pin="' + pin + '"]');
      assert.equal((await key.textContent()).trim(), name);
      keys[name] = await key.boundingBox();
      const { x, width: keyWidth } = keys[name];
      assert.ok(x >= stage.x && x + keyWidth <= stage.x + stage.width, name + ' fits');
      await key.click({ trial: true });
    }
    for (const name of ['K1', 'K2', 'K3']) assert.ok(keys[name].y >= lcd.y + lcd.height, name + ' below LCD');
    assert.ok(keys.K1.x < keys.K2.x && keys.K2.x < keys.K3.x);
    assert.ok(keys.KUL.y < keys.KML.y && keys.KML.y < keys.KBL.y && keys.KUR.y < keys.KBR.y);
    for (const name of ['KUL', 'KML', 'KBL']) assert.ok(keys[name].x + keys[name].width <= lcd.x);
    for (const name of ['KUR', 'KBR']) assert.ok(keys[name].x >= lcd.x + lcd.width);
  }
  await button('Pause').click();
  await status('Pausiert');
  await button('Reset').click();
  await page.waitForFunction(() => document.querySelector('#divider').textContent === '0');
  assert.deepEqual(problems, []);
  console.log('Verified in ' + channel + ' ' + browser.version() + ' at ' + url +
    ' — LED, board selection, SPI LCD, panel keys, eight watch keys, pause/step/reset, responsive layout and offline HEX import.');
} finally {
  await browser?.close();
  if (local) await new Promise(resolve => local.server.close(resolve));
}
