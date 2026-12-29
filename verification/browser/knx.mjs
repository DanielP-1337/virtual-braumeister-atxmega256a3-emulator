import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
    await page.waitForSelector('#lab:visible');
    await context.setOffline(true);
    const send = async type => {
      await page.locator('article[data-type="'+type+'"] .primary').first().click();
      await page.waitForSelector('#lab:not([inert])');
    };
    const download = async id => {
      const [file] = await Promise.all([page.waitForEvent('download'),page.click(id)]);
      return readFile(await file.path(),'utf8');
    };
    await page.click('#add');
    await page.selectOption('#type','actuator');
    await page.fill('#address','1.1.1');
    await page.click('#editor .primary');
    assert.match(await page.textContent('#error'),/belegt/);
    await page.fill('#address','1.1.4');
    await page.click('#editor .primary');
    for (const value of ['EIN','AUS']) {
      await send('button');
      assert.deepEqual(await page.locator('output').allTextContents(), [value, value]);
      assert.equal(await page.locator('tbody tr:first-child td:nth-child(7)').textContent(), '2');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.fill('input[type=number]','-10');
    await send('sensor');
    await page.selectOption('#dpt','9.001');
    await page.fill('#query','2/0/1');
    assert.equal(await page.locator('tbody tr').count(),1);
    const data = await download('#csv');
    assert.match(data,/-10 °C/);
    assert.equal(data.trim().split('\r\n').length,2);
    const project = await download('#save');
    assert.equal(JSON.parse(project).devices.length,4);
    await page.locator('.edit').last().click();
    await page.click('#remove');
    assert.equal(await page.locator('article').count(),3);
    const load = text => page.setInputFiles('#file',{
      name:'project.json', mimeType:'application/json', buffer:Buffer.from(text),
    });
    await load('{}');
    await page.waitForSelector('#status:not(:empty)');
    assert.equal(await page.locator('article').count(),3);
    await load(project);
    await page.waitForSelector('article:nth-child(4)');
    assert.equal(await page.inputValue('input[type=number]'),'-10');
    await send('button');
    assert.deepEqual(await page.locator('output').allTextContents(), ['EIN','EIN']);
    await page.click('#reset');
    assert.equal(await page.locator('tbody tr').count(), 0);
    assert.deepEqual(await page.locator('output').allTextContents(), ['AUS','AUS']);
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser?.close();
  await new Promise(resolve => local.server.close(resolve));
}
