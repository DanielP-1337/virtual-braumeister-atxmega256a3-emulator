import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { servePages } from '../../scripts/serve-pages.mjs';

const local = await servePages({ port: 0, base: '/project-preview/' });
let browser;
try {
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome' });
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 870 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(new URL('knx.html', local.url).href);
    await page.waitForSelector('#press:enabled');
    await context.setOffline(true);
    await page.click('#add');
    for (const value of ['EIN', 'AUS']) {
      await page.click('#press');
      await page.waitForSelector('#press:enabled');
      assert.deepEqual(await page.locator('output').allTextContents(), [value, value]);
      assert.equal(await page.locator('tbody tr:first-child td:nth-child(6)').textContent(), '2');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.click('#reset');
    assert.equal(await page.locator('tbody tr').count(), 0);
    assert.ok(await page.isVisible('#add'));
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser?.close();
  await new Promise(resolve => local.server.close(resolve));
}
