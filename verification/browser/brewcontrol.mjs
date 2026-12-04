import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright-core';
import { servePages } from '../../scripts/serve-pages.mjs';

// Opt-in local test. Hashes come from the independent power-on SPI decoder
// and the four reference screens. Exclude only the clock digits (synthetic RTC).
const home = '4dc38db18fa64fb17e1d983f380b9d868f5682a912ec936621cad27c85df76e0';
const menus = [
  ['Einstellungen', '7bf662e9efb8b422484522a7428de00c13cbadd870571dcb65eae9099258efbf'],
  ['Manuell', 'f99546e36dc1cd8f60653604991b59e05fc2b703a02ac228fce21d4b2c79314d'],
  ['Braustart', 'a90fb9ea673dddaaa5f2da4402ab4d13788199a38844e5db201a5b83ed51f2fb'],
  ['Rezept', '7a0cfd28fc35cfffcfd5b61e530392e753fe8ca68ef84236f33e18c957515744'],
];
const [file, url] = process.argv.slice(2);
if (!file) throw new Error('Supply your local BrewControl 1.1.27 HEX, optionally followed by the Pages URL.');
const local = url ? null : await servePages({ port: 0, base: '/controller-preview/' });
let browser;
try {
  const channel = process.platform === 'win32' ? 'msedge' : 'chrome';
  browser = await chromium.launch({ channel });
  const context = await browser.newContext();
  const page = await context.newPage();
  const requests = [];
  await page.goto(url ?? local.url);
  if (await page.locator('#board-model').inputValue() === 'timer') {
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Läuft');
    await page.selectOption('#board-model', 'braumeister');
  }
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Keine Firmware');
  await context.setOffline(true);
  context.on('request', req => requests.push(req.method() + ' ' + req.url()));
  await page.locator('#file').setInputFiles(file);
  await page.getByRole('button', { name: 'Starten', exact: true }).click();
  const start = performance.now();
  async function waitForScreen(name, expected) {
    let reportAt = performance.now() + 60000;
    const deadline = performance.now() + 15 * 60000;
    let last;
    while (performance.now() < deadline) {
      last = await page.evaluate(async () => {
        const get = id => document.getElementById(id).textContent;
        const data = document.querySelector('#lcd').getContext('2d').getImageData(0, 0, 320, 240).data;
        for (let y = 0; y < 28; y++) data.fill(0, 4 * (320 * y + 231), 4 * (320 * y + 278));
        const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
        return { hash: Array.from(sha, v => v.toString(16).padStart(2, '0')).join(''),
          instructions: Number(get('counter').replaceAll('.', '')), seconds: get('elapsed'), error: get('notice') };
      });
      assert.equal(last.error, '');
      if (last.hash === expected) {
        console.log(name + ' · ' + last.seconds + ' simulated · ' + Math.round((performance.now() - start) / 1000) + ' s elapsed');
        // Allow the firmware to finish the dispatch and sample key release.
        await page.waitForFunction(min => Number(document.querySelector('#counter').textContent.replaceAll('.', '')) >= min, last.instructions + 700000, { timeout: 60000 });
        return;
      }
      if (performance.now() > reportAt) {
        console.log('Waiting for ' + name + ' · ' + last.seconds + ' simulated');
        reportAt += 60000;
      }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    throw new Error('Unexpected framebuffer for ' + name + ': ' + JSON.stringify(last));
  }
  await waitForScreen('Hauptmenü', home);
  for (const [i, [name, hash]] of menus.entries()) {
    if (i % 2 === 0) await page.locator('#softkeys button').nth(i).click();
    else await page.keyboard.press(String(i + 1));
    await waitForScreen(name, hash);
    await page.locator('#softkeys button').first().click();
    await waitForScreen('Hauptmenü', home);
  }
  assert.deepEqual(requests, []);
  console.log('Verified four softkeys and return paths offline in ' + channel + ' ' + browser.version());
} finally {
  await browser?.close();
  if (local) await new Promise(resolve => local.server.close(resolve));
}
