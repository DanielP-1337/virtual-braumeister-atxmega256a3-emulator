import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright-core';
import { servePages } from '../../scripts/serve-pages.mjs';

// Opt-in: use the owner's local firmware. Reference PNGs are read by this
// test process. The browser goes offline before it sees the HEX.
const [file, remote] = process.argv.slice(2).filter(v => v !== '--brew');
if (!file) throw new Error('Supply your local BrewControl 1.1.27 HEX, optionally followed by the Pages URL and --brew.');
const local = remote ? null : await servePages({ port: 0, base: '/controller-preview/' });
let browser;
try {
  const channel = process.platform === 'win32' ? 'msedge' : 'chrome';
  browser = await chromium.launch({ channel });
  const context = await browser.newContext();
  const page = await context.newPage();
  const url = new URL(remote ?? local.url);
  url.searchParams.set('board', 'braumeister');
  await page.goto(url.href);
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Keine Firmware');
  await context.setOffline(true);
  const requests = [];
  context.on('request', req => requests.push(req.method() + ' ' + req.url()));
  await page.selectOption('#volume', '10');
  await page.selectOption('#speed', '16');
  await page.locator('#file').setInputFiles(file);
  await page.getByRole('button', { name: 'Starten', exact: true }).click();
  const start = performance.now();
  const key = pin => page.locator('#softkeys button').nth(pin - 1).click();
  const value = async id => parseFloat((await page.locator('#' + id).textContent()).replaceAll('.', '').replace(',', '.'));
  const time = () => value('elapsed');
  const elapsed = () => Math.round((performance.now() - start) / 1000);
  const screens = {
    home: 'brew-screens/cold-start-63c/main-menu', settings: 'menu-screens/pf4-settings',
    manual: 'menu-screens/pf5-manual', recipes: 'menu-screens/pf7-recipe',
    selection: 'menu-screens/pf6-brew-start', water: 'brew-screens/cold-start-63c/water',
    priming: 'brew-screens/cold-start-63c/priming', heating: 'brew-screens/cold-start-63c/heating',
    mashIn: 'brew-screens/five-rests/mash-in', malt: 'brew-screens/five-rests/add-malt',
    confirmMalt: 'brew-screens/five-rests/confirm-malt', rest: 'brew-screens/five-rests/rest-1',
  };
  // Compare entire stable regions of the independent SPI reference. Recipe
  // names, clock digits, measured temperatures and active output icons vary.
  async function screen(name, rects = [[0, 0, 175, 27], [0, 216, 320, 24]], timeout = 90000) {
    const ref = await readFile(new URL('../../docs/results/' + screens[name] + '.png', import.meta.url));
    const reference = await page.evaluate(async ({ bytes, rects }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(320, 240).getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      return rects.map(rect => {
        // The archived PNGs retain SPI byte order. BrewControl selects BGR on the panel.
        const pixels = ctx.getImageData(...rect).data;
        for (let i = 0; i < pixels.length; i += 4) {
          const first = pixels[i];
          pixels[i] = pixels[i + 2];
          pixels[i + 2] = first;
        }
        return [...pixels];
      });
    }, { bytes: [...ref], rects });
    await page.waitForFunction(({ reference, rects }) => {
      const message = document.querySelector('#notice').textContent;
      if (message) throw new Error(message);
      const ctx = document.querySelector('#lcd').getContext('2d');
      return rects.every((rect, i) => ctx.getImageData(...rect).data.every((v, j) => v === reference[i][j]));
    }, { reference, rects }, { timeout, polling: 150 });
    console.log(name, await time(), 'simulated s,', elapsed(), 's elapsed');
  }
  await screen('home');
  // This full framebuffer was decoded independently from the 12 °C reference
  // boot. Only the RTC digits vary.
  await page.waitForFunction(async () => {
    const buf = document.querySelector('#lcd').getContext('2d').getImageData(0, 0, 320, 240).data;
    for (let y = 0; y < 28; y++) buf.fill(0, 4 * (320 * y + 231), 4 * (320 * y + 278));
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    return [...sha].map(v => v.toString(16).padStart(2, '0')).join('') === '16304c603869e87567c8044a5b00f0561fd7e0b2ac3d54c89193e499c3ad0539';
  }, null, { timeout: 10000 });
  assert.ok(Math.abs((await value('water')) - 12) < .3);
  const speeds = [];
  for (const speed of [1, 2, 4, 8, 16]) {
    await page.selectOption('#speed', String(speed));
    const begin = await time(), wall = performance.now();
    await page.waitForTimeout(1800);
    const measured = ((await time()) - begin) * 1000 / (performance.now() - wall);
    assert.ok(measured > 0 && measured < speed * 1.35, 'Unexpected playback rate ' + measured);
    speeds.push(measured);
    console.log('Requested', speed, '×, measured', measured.toFixed(1), '×');
  }
  assert.ok(speeds.at(-1) > 3 * speeds[0], 'High speed must accelerate the actual firmware clock');
  await key(1); await screen('settings'); await key(1); await screen('home');
  await page.keyboard.press('2'); await screen('manual');
  await key(3);
  await page.locator('#heat-status[data-on="true"]').waitFor();
  const hotAt = await time();
  await page.waitForFunction(() => parseFloat(document.querySelector('#water').textContent.replace(',', '.')) >= 13.5);
  console.log('10 L manual heat to 13.5 °C in', ((await time()) - hotAt).toFixed(1), 'simulated s');
  await key(3); await page.locator('#heat-status[data-on="false"]').waitFor();
  await key(1); await screen('home');
  await page.keyboard.press('4'); await screen('recipes'); await key(1); await screen('home');
  await key(3); await screen('selection');
  if (process.argv.includes('--brew')) {
    await key(4); await screen('water', [[20, 100, 265, 50], [0, 216, 320, 24]]);
    await key(4); await screen('priming', [[14, 50, 292, 34], [0, 216, 320, 24]]);
    await page.locator('#heat-status[data-on="true"]').waitFor({ timeout: 90000 });
    const begin = await time();
    // The title contains the editable recipe name. Compare the mash-in prompt
    // inside the display, independently of the recipe name and clock.
    await screen('mashIn', [[124, 101, 111, 32], [200, 178, 120, 62]], 240000);
    console.log('Mash-in reached after', ((await time()) - begin).toFixed(1), 'simulated s of the heating phase');
    await key(4); await screen('malt', [[22, 99, 215, 54], [185, 185, 135, 55]]);
    await key(4); await screen('confirmMalt', [[22, 99, 218, 54], [180, 178, 140, 62]]);
    await key(4); await screen('rest', [[24, 103, 65, 50], [8, 187, 65, 52]], 90000);
    const restStart = await time();
    const digits = () => page.locator('#lcd').evaluate(canvas => [...canvas.getContext('2d').getImageData(194, 104, 57, 34).data].join(','));
    const before = await digits();
    await page.waitForFunction(t => parseFloat(document.querySelector('#elapsed').textContent.replaceAll('.', '').replace(',', '.')) >= t,
      restStart + 65, { timeout: 90000 });
    assert.notEqual(await digits(), before, 'rest time on the firmware LCD must advance');
    console.log('Firmware displayed the first rest and advanced its timer by at least 60 simulated seconds.');
  } else {
    await key(1); await screen('home');
  }
  await page.selectOption('#volume', '20');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Pausiert' && document.querySelector('#water').textContent === '12,0 °C');
  await page.getByRole('button', { name: 'Starten', exact: true }).click();
  await screen('home'); await key(2); await screen('manual'); await key(3);
  await page.locator('#heat-status[data-on="true"]').waitFor();
  const twentyStart = await time(), cold = await value('water');
  await page.waitForFunction(t => parseFloat(document.querySelector('#elapsed').textContent.replaceAll('.', '').replace(',', '.')) >= t,
    twentyStart + 60, { timeout: 60000 });
  const risePerMinute = ((await value('water')) - cold) * 60 / ((await time()) - twentyStart);
  assert.ok(risePerMinute > 1.2 && risePerMinute < 1.6, '20 L warming rate ' + risePerMinute);
  console.log('20 L', risePerMinute.toFixed(2), '°C per simulated minute with the firmware heater on.');
  assert.deepEqual(requests, []);
  console.log('Verified local HEX, LCD, keys, heating and playback offline in', channel, browser.version());
} finally {
  await browser?.close();
  if (local) await new Promise(resolve => local.server.close(resolve));
}
