import { verifyBus } from './knx-bus.mjs';
import { verifyPair } from './knx-pair.mjs';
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
    page.on('websocket', () => errors.push('Unexpected WebSocket'));
    page.on('request',req => {
      if (req.method() !== 'GET' || !req.url().startsWith(local.url)) errors.push(req.url());
    });
    const checkWidth = async () => assert.ok(await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth), 'Overflow at '+width+'px');
    await page.goto(new URL('knx.html', local.url).href);
    assert.equal(await page.locator('.modes a').count(),3);
    const lan = await readFile(new URL('../../knx-network.html',import.meta.url),'utf8');
    assert.equal(await page.textContent('#knx-version'),lan.match(/id="knx-version">([^<]+)</)[1]);
    await checkWidth();
    await page.waitForSelector('#bench:not([hidden])',{state:'attached'});
    await context.setOffline(true);
    await page.click('[href="#netzwerk"]');
    await page.waitForSelector('#netzwerk:visible');
    await page.click('#netzwerk summary');
    assert.match(await page.getAttribute('#netzwerk article .download','href'),/\/main\/scripts\/knx\/Start-KNX-Lab\.ps1$/);
    await checkWidth();
    await page.goBack();
    await page.click('[href="#labor"]');
    await page.waitForSelector('#lab:visible');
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
      assert.deepEqual(await page.locator('#lab output').allTextContents(), [value, value]);
      assert.equal(await page.locator('#lab tbody tr:first-child td:nth-child(7)').textContent(), '2');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.fill('#lab input[type=number]','-10');
    await send('sensor');
    await page.selectOption('#dpt','9.001');
    await page.fill('#query','2/0/1');
    assert.equal(await page.locator('#lab tbody tr').count(),1);
    const data = await download('#csv');
    assert.match(data,/-10 °C/);
    assert.equal(data.trim().split('\r\n').length,2);
    const project = await download('#save');
    assert.equal(JSON.parse(project).devices.length,4);
    await page.locator('.edit').last().click();
    await page.click('#remove');
    assert.equal(await page.locator('#lab article').count(),3);
    const load = text => page.setInputFiles('#file',{
      name:'project.json', mimeType:'application/json', buffer:Buffer.from(text),
    });
    await load('{}');
    await page.waitForSelector('#status:not(:empty)');
    assert.equal(await page.locator('#lab article').count(),3);
    await load(project);
    await page.waitForSelector('article:nth-child(4)');
    assert.equal(await page.inputValue('#lab input[type=number]'),'-10');
    await send('button');
    assert.deepEqual(await page.locator('#lab output').allTextContents(), ['EIN','EIN']);
    await page.click('#restart');
    assert.equal(await page.locator('#lab tbody tr').count(), 0);
    assert.deepEqual(await page.locator('#lab output').allTextContents(), ['AUS','AUS']);
    await page.click('#back');
    await page.click('[href="#entwickler"]');
    await page.waitForSelector('#step:enabled');
    assert.equal(await page.textContent('#steps'),'0');
    await page.click('#step');
    assert.equal(await page.textContent('#steps'),'1');
    assert.match(await page.textContent('#general'),/R1608/);
    await page.click('[data-panel="ports"]');
    await checkWidth();
    await page.click('[data-panel="serial"]');
    await page.click('#run');
    for (const value of ['EIN','AUS']) {
      await page.click('#send');
      await page.locator('#peer-pin').filter({hasText:value}).waitFor();
    }
    await page.waitForFunction(() => document.querySelector('#uart').textContent.includes('TX  0xBC'));
    await page.click('#back');
    await page.click('[href="#entwickler"]');
    assert.equal(await page.textContent('#cpu-state'),'Pausiert');
    await page.selectOption('#profile','actuator');
    await page.click('#send');
    assert.equal(await page.textContent('#steps'),'0');
    assert.match(await page.textContent('#cpu-note'),/9 Bytes/);
    await page.click('#run');
    await page.locator('#pin').filter({hasText:'EIN'}).waitFor();
    await page.waitForFunction(() => document.querySelector('#uart').textContent.includes('RX  0xBC'));
    await page.selectOption('#profile','sensor');
    await page.fill('#temperature','-10');
    await page.click('#run');
    await page.click('#send');
    await page.locator('#bench tbody tr').filter({hasText:'-10 °C'}).waitFor();
    await page.click('#pause');
    const loadHex = text => page.setInputFiles('#hex-file',{
      name:'private.hex', mimeType:'text/plain', buffer:Buffer.from(text),
    });
    await loadHex('bad');
    await page.waitForSelector('#cpu-error:visible');
    await loadHex(':080000000AE200931020FFCF7B\n:00000001FF');
    await page.locator('#image-name').filter({hasText:'private.hex'}).waitFor();
    await page.click('#step');
    await page.click('#step');
    await page.click('[data-panel="memory"]');
    assert.match(await page.textContent('#dump'),/2010  2A/);
    await checkWidth();
    await page.click('#reset');
    assert.equal(await page.textContent('#steps'),'0');
    assert.match(await page.textContent('#image-name'),/private.hex/);
    await page.click('#develop');
    assert.match(await page.textContent('#image-name'),/sensor.hex/);
    await page.click('#back');
    await page.click('[href="#labor"]');
    assert.equal(await page.locator('#devices article').count(),4);
    assert.deepEqual(errors, []);
    await context.close();
  }
  await verifyPair(browser,local.url);
  await verifyBus(browser,local.url);
} finally {
  await browser?.close();
  await new Promise(resolve => local.server.close(resolve));
}
