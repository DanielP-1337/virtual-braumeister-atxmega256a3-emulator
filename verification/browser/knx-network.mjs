import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { start } from '../knx/relay.mjs';

test('phone button and desktop actuator share a network bus', {timeout:60000}, async t => {
  const {url,token} = await start(t);
  const browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chrome'});
  t.after(() => browser.close());
  const errors = [];
  const sockets = new Map();
  async function join(width,type,address) {
    const page = await browser.newPage({viewport:{width,height:844},hasTouch:width < 500});
    page.setDefaultTimeout(8000);
    page.on('websocket',socket => sockets.set(page,socket));
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (!r.ok()) errors.push(r.status() + ' ' + r.url()); });
    await page.goto(url);
    await page.selectOption('#type',type);
    if (address) await page.fill('#address',address);
    await page.fill('#code',token);
    await page.click('#connect');
    await page.waitForSelector('#active:visible');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    return page;
  }
  const lamp = await join(1280,'actuator');
  const key = await join(390,'button');
  const feedback = (page,state) => page.locator('#outputs').getByText('1.1.2 · PC0 '+state,{exact:true}).waitFor();
  await feedback(key,'AUS');
  await key.tap('#send');
  await lamp.getByText('PC0 · EIN',{exact:true}).waitFor();
  await feedback(key,'EIN');
  await lamp.click('#leave');
  await key.waitForFunction(() => document.querySelectorAll('#members li').length === 1);
  await key.getByText('Kein Schaltaktor in dieser Gruppe.',{exact:true}).waitFor();
  await lamp.click('#connect');
  await lamp.getByText('PC0 · EIN',{exact:true}).waitFor();
  await feedback(key,'EIN');
  await key.tap('#send');
  await lamp.getByText('PC0 · AUS',{exact:true}).waitFor();
  await feedback(key,'AUS');
  const second = await join(390,'button','1.1.4');
  await Promise.all([key.tap('#send'),second.tap('#send')]);
  // The rejoined actuator first received a snapshot and then a switch-off.
  await lamp.waitForFunction(() => document.querySelectorAll('tbody tr').length === 4);
  const sources = await lamp.locator('tbody tr td:nth-child(2)').allTextContents();
  assert.deepEqual(sources.slice(0,2).sort(),['1.1.1','1.1.4']);
  assert.equal(await lamp.textContent('#pin'),'PC0 · AUS');
  for (const page of [key,second]) {
    await feedback(page,'AUS');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.waitForSelector('#send:enabled');
    assert.ok(await page.isVisible('#active'));
  }
  // A mobile online event asks the relay for state without creating a write.
  const snapshot = sockets.get(key).waitForEvent('framereceived', {
    predicate: event => JSON.parse(event.payload).kind === 'sync', timeout:5000,
  });
  await key.evaluate(() => window.dispatchEvent(new Event('online')));
  assert.equal(JSON.parse((await snapshot).payload).frame.seq,4);
  const sensor = await join(390,'sensor');
  await sensor.fill('#temperature','-10');
  await sensor.tap('#send');
  await lamp.getByText('-10 °C',{exact:true}).waitFor();
  assert.equal(await lamp.textContent('#pin'),'PC0 · AUS');
  await key.getByText('-10 °C',{exact:true}).waitFor();
  assert.equal(await key.locator('tbody tr').count(),5);
  assert.equal(await lamp.locator('tbody tr').count(),5);
  assert.deepEqual(errors,[]);
});
