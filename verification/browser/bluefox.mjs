import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { servePages } from '../../scripts/serve-pages.mjs';

// Use the same checks for the staged site and for a deployed project URL.
const target = process.argv[2];
const local = target ? null : await servePages({ port: 0, base: '/project-preview/' });
const url = new URL(target ?? local.url);
url.searchParams.set('board', 'bluefox');
let browser;
try {
  const channel = process.platform === 'win32' ? 'msedge' : 'chrome';
  browser = await chromium.launch({ channel });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'de-DE' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', r => { if (!r.ok()) errors.push(r.status() + ' ' + r.url()); });
  const field = name => page.locator('#camera-' + name);
  const match = (selector, text) => page.waitForFunction(([selector, text]) =>
    document.querySelector(selector).textContent === text, [selector, text]);
  const shot = async expected => {
    const time = await page.locator('#elapsed').textContent();
    await field('next').click();
    await page.waitForFunction(before => document.querySelector('#elapsed').textContent !== before &&
      document.querySelector('#status').textContent === 'Pausiert', time);
    assert.equal(await field('decision').textContent(), expected);
    assert.ok(await page.locator('#notice').isHidden());
  };
  const pixel = (x, y) => field('image').evaluate((canvas, [x, y]) =>
    [...canvas.getContext('2d').getImageData(x, y, 1, 1).data], [x, y]);
  const checkLayout = async (width, name) => {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(() => {
      const elements = [document.documentElement, ...document.querySelectorAll('.card, .camera-pair, .camera-readings')];
      return elements.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.id || e.className || e.tagName);
    });
    assert.deepEqual(overflow, [], 'horizontal overflow at ' + width + ' px in ' + overflow.join(', '));
    const image = await field('image').boundingBox(), overlay = await field('target').boundingBox();
    assert.ok(Math.abs(image.width * .75 - image.height) < 1);
    assert.deepEqual(image, overlay);
    if (process.env.XMEGA_SCREENSHOT_DIR) {
      await mkdir(process.env.XMEGA_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: join(process.env.XMEGA_SCREENSHOT_DIR, name + '.png'), fullPage: true });
    }
  };
  assert.equal((await page.goto(url.href)).status(), 200);
  await match('#filename', 'inspect.hex');
  assert.equal(await page.locator('#board-model').inputValue(), 'bluefox');
  assert.equal(await page.locator('#board-model option:checked').textContent(), 'mvBlueFOX · Virtuelle Kamera');
  await match('#camera-decision', 'Freigabe');
  assert.equal(await field('mean').textContent(), '25 / 100');
  await page.locator('#run').click();
  await match('#status', 'Pausiert');
  for (const width of [1280, 900, 670, 375, 320]) await checkLayout(width, 'bluefox-' + width);
  await page.setViewportSize({ width: 1280, height: 900 });
  // Edge opens its own edge://downloads-hub/ panel for the PNG. Observe
  // network traffic across the entire context, including the worker.
  context.on('request', r => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
  page.on('websocket', socket => requests.push(socket.url()));
  await context.setOffline(true);
  await page.locator('#reset').click();
  await match('#elapsed', '0,000 s');
  assert.ok(await field('empty').isVisible());
  await page.locator('#step').click();
  await page.waitForFunction(() => document.querySelector('#pc').textContent !== '0x00000');
  await field('offset').fill('96');
  await shot('Gesperrt');
  assert.equal(await field('mean').textContent(), '188 / 100');
  await field('threshold').fill('189');
  await shot('Freigabe');
  await field('threshold').fill('100');
  await field('connected').uncheck();
  await shot('Zeitüberschreitung');
  assert.ok(await field('save').isDisabled());
  assert.equal(await page.locator('#pin-label').textContent(), 'PD0 = 0 · PD1 = 1');
  await field('connected').check();
  await field('exposure').fill('40');
  await shot('Zeitüberschreitung');
  await field('exposure').fill('4');
  await field('source').selectOption('bars');
  await field('mode').selectOption('bayer');
  await field('binning').selectOption('1');
  await shot('Gesperrt');
  assert.deepEqual(await pixel(520, 200), [255, 0, 0, 255]);
  await match('#camera-format', '640 × 480 px');
  const box = await field('target').boundingBox();
  await field('target').click({ position: { x: box.width * .94, y: box.height * .25 } });
  await shot('Freigabe');
  assert.equal(await field('mean').textContent(), '0 / 100');
  const before = await field('position').textContent();
  await field('target').press('ArrowLeft');
  await page.waitForFunction(old => document.querySelector('#camera-position').textContent !== old, before);
  await field('center').click();
  await match('#camera-position', 'Mitte · 320 / 240');
  await checkLayout(1280, 'bluefox-bars');
  const download = page.waitForEvent('download');
  await field('save').click();
  assert.equal((await download).suggestedFilename(), 'bluefox-simulation.png');

  // Generate fixtures in memory. The test never opens private image files.
  const files = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 16; canvas.height = 12;
    const ctx = canvas.getContext('2d');
    return ['png', 'jpeg'].map((type, i) => {
      ctx.fillStyle = i ? '#fff' : '#000';
      ctx.fillRect(0, 0, 16, 12);
      return canvas.toDataURL('image/' + type).split(',')[1];
    });
  });
  await field('files').setInputFiles(files.map((base64, i) => ({
    name: i ? 'white.jpg' : 'black.png', mimeType: i ? 'image/jpeg' : 'image/png', buffer: Buffer.from(base64, 'base64'),
  })));
  await page.waitForFunction(() => document.querySelector('#camera-source').value === 'sequence');
  await shot('Freigabe');
  assert.deepEqual(await pixel(320, 240), [0, 0, 0, 255]);
  await shot('Gesperrt');
  assert.deepEqual(await pixel(320, 240), [255, 255, 255, 255]);
  await field('files').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken') });
  await page.locator('#camera-file-hint[data-error=true]').waitFor();
  await shot('Freigabe');
  await page.locator('#reset').click();
  await match('#elapsed', '0,000 s');
  await shot('Freigabe');
  await page.locator('#file').setInputFiles({ name: 'idle.hex', mimeType: 'text/plain', buffer: Buffer.from(':02000000FFCF30\n:00000001FF\n') });
  await match('#filename', 'idle.hex');
  assert.ok(await field('next').isHidden());
  await field('demo').click();
  await match('#filename', 'inspect.hex');
  await match('#status', 'Läuft');
  await page.selectOption('#board-model', 'braumeister');
  await match('#status', 'Keine Firmware');
  assert.equal(new URL(page.url()).searchParams.get('board'), 'braumeister');
  assert.ok(await field('stage').isHidden());
  await page.selectOption('#board-model', 'bluefox');
  await match('#camera-decision', 'Freigabe');
  assert.equal(new URL(page.url()).searchParams.get('board'), 'bluefox');
  assert.equal(await field('source').inputValue(), 'part');
  assert.deepEqual(requests, [], 'all camera operations after initial load stay offline');
  assert.deepEqual(errors, []);
  console.log('Verified virtual camera in ' + channel + ' ' + browser.version() + ' at ' + url.href +
    ' including board selection, local images, PNG export, offline operation and layout.');
} finally {
  await browser?.close();
  if (local) await new Promise(resolve => local.server.close(resolve));
}
