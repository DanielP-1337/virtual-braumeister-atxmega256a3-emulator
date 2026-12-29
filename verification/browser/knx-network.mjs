import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { start } from '../knx/relay.mjs';

test('phone button and desktop actuator share a network bus', {timeout:60000}, async t => {
  const {url,token} = await start(t);
  const browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chrome'});
  t.after(() => browser.close());
  const errors = [];
  async function join(width,type) {
    const page = await browser.newPage({viewport:{width,height:844},hasTouch:width < 500});
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (!r.ok()) errors.push(r.status() + ' ' + r.url()); });
    await page.goto(url);
    await page.selectOption('#type',type);
    await page.fill('#code',token);
    await page.click('#connect');
    await page.waitForSelector('#active:visible');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    return page;
  }
  const lamp = await join(1280,'actuator');
  const key = await join(390,'button');
  await key.tap('#send');
  await lamp.getByText('PC0 · EIN',{exact:true}).waitFor();
  await lamp.click('#leave');
  await key.waitForFunction(() => document.querySelectorAll('#members li').length === 1);
  await lamp.click('#connect');
  await lamp.getByText('PC0 · EIN',{exact:true}).waitFor();
  await key.tap('#send');
  await lamp.getByText('PC0 · AUS',{exact:true}).waitFor();
  const sensor = await join(390,'sensor');
  await sensor.fill('#temperature','-10');
  await sensor.tap('#send');
  await lamp.getByText('-10 °C',{exact:true}).waitFor();
  assert.equal(await lamp.textContent('#pin'),'PC0 · AUS');
  assert.deepEqual(errors,[]);
});
