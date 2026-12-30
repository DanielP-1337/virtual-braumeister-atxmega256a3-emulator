import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { start } from '../knx/relay.mjs';
import { fileURLToPath } from 'node:url';

test('developer mode loads local firmware and clocks two AVR nodes independently', {timeout:60000}, async t => {
  const {url,token} = await start(t);
  const browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chrome'});
  t.after(() => browser.close());
  const errors = [];
  const sent = [];
  async function open(type,width) {
    const page = await browser.newPage({viewport:{width,height:844},hasTouch:true});
    page.setDefaultTimeout(8000);
    page.on('pageerror',err => errors.push(err.message));
    page.on('request',req => { if (req.method() !== 'GET') errors.push(req.method()); });
    page.on('websocket',ws => ws.on('framesent',e => sent.push(e.payload)));
    await page.goto(url);
    await page.selectOption('#type',type);
    await page.fill('#code',token);
    await page.click('#connect');
    await page.click('#develop');
    await page.setInputFiles('#hex-file',fileURLToPath(new URL('../../examples/knx/'+type+'.hex',import.meta.url)));
    await page.waitForSelector('#step:enabled');
    assert.equal(await page.textContent('#pc'),'0x00000');
    assert.equal(await page.textContent('#steps'),'0');
    await page.click('#step');
    assert.equal(await page.textContent('#steps'),'1');
    assert.equal(await page.textContent('#pc'),'0x00001');
    assert.match(await page.textContent('#general'),/R1608/);
    await page.click('[data-panel="memory"]');
    assert.match(await page.textContent('#dump'),/2000  11 0[12] 08 01/);
    await page.fill('#address-hex','5FFF');
    await page.click('#jump');
    assert.match(await page.textContent('#dump'),/5FF8/);
    await page.click('[data-panel="ports"]');
    assert.match(await page.textContent('#gpio'),/DIR/);
    await page.click('[data-panel="serial"]');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    return page;
  }
  const lamp = await open('actuator',1280);
  const key = await open('button',360);
  await key.click('#run');
  await key.waitForFunction(() => document.querySelector('#steps').textContent !== '1');
  await key.tap('#send');
  await lamp.waitForSelector('tbody tr');
  assert.equal(await lamp.textContent('#steps'),'1');
  assert.match(await lamp.textContent('#cpu-note'),/9 Bytes/);
  await lamp.click('#run');
  await key.getByText('1.1.2 · PC0 EIN',{exact:true}).waitFor();
  await lamp.waitForFunction(() => document.querySelector('#uart').textContent.includes('RX  0xBC'));
  assert.match(await key.textContent('#uart'),/TX  0xBC/);
  await key.click('#pause');
  const count = await key.textContent('#steps');
  await key.setInputFiles('#hex-file',{name:'bad.hex',mimeType:'text/plain',buffer:Buffer.from('bad')});
  await key.waitForSelector('#cpu-error:visible');
  assert.equal(await key.textContent('#steps'),count);
  await lamp.click('#reset');
  await key.getByText('1.1.2 · Rückmeldung ausstehend',{exact:true}).waitFor();
  assert.equal(await lamp.textContent('#cycles'),'0');
  await lamp.click('#develop');
  await key.getByText('1.1.2 · PC0 EIN',{exact:true}).waitFor();
  await key.setInputFiles('#hex-file',{name:'private.hex',mimeType:'text/plain',
    buffer:Buffer.from(':080000000AE200931020FFCF7B\n:00000001FF')});
  await key.locator('#image-name').filter({hasText:'private.hex'}).waitFor();
  await key.click('#step');
  await key.click('#step');
  await key.click('[data-panel="memory"]');
  await key.fill('#address-hex','2010');
  await key.click('#jump');
  assert.match(await key.textContent('#dump'),/2010  2A/);
  assert.ok(sent.every(data => !data.includes('private.hex') && !data.includes('0AE20093')));
  await key.click('#develop');
  await key.tap('#send');
  await lamp.getByText('PC0 · AUS',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
});

test('phone button and desktop actuator share a network bus', {timeout:60000}, async t => {
  const {url,token} = await start(t);
  const browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chrome'});
  t.after(() => browser.close());
  const errors = [];
  const sockets = new Map();
  async function join(width,type,address,route) {
    const page = await browser.newPage({viewport:{width,height:844},hasTouch:width < 500});
    page.setDefaultTimeout(8000);
    page.on('websocket',socket => sockets.set(page,socket));
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (!r.ok()) errors.push(r.status() + ' ' + r.url()); });
    if (route) await page.routeWebSocket('**/bus',route);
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
  const waking = await key.evaluate(() => {
    window.dispatchEvent(new Event('online'));
    const send = document.querySelector('#send');
    send.click(); // A tap before the relay responds must have no effect.
    return [send.disabled,document.querySelector('#outputs').hidden,
      document.querySelector('#connection').textContent];
  });
  assert.deepEqual(waking,[true,true,'Zustand wird abgeglichen …']);
  assert.equal(JSON.parse((await snapshot).payload).frame.seq,4);
  await key.waitForSelector('#send:enabled');
  await feedback(key,'AUS');
  assert.equal(await key.textContent('#connection'),'Verbunden · 1.1.1 → 1/0/1');
  const sensor = await join(390,'sensor');
  await sensor.fill('#temperature','-10');
  await sensor.tap('#send');
  await lamp.getByText('-10 °C',{exact:true}).waitFor();
  assert.equal(await lamp.textContent('#pin'),'PC0 · AUS');
  await key.getByText('-10 °C',{exact:true}).waitFor();
  assert.equal(await key.locator('tbody tr').count(),5);
  assert.equal(await lamp.locator('tbody tr').count(),5);

  // Cut only this phone's connection after the relay accepted its write but
  // before the echo reaches the page. The actuator keeps running throughout.
  let dropped = false;
  const phone = await join(320,'button','1.1.5',client => {
    const relay = client.connectToServer();
    if (dropped) return;
    relay.onMessage(message => {
      if (JSON.parse(message).kind !== 'frame') return client.send(message);
      dropped = true;
      return Promise.all([client.close(),relay.close()]);
    });
  });
  await feedback(phone,'AUS');
  await phone.tap('#send');
  await phone.waitForSelector('#cancel:visible');
  assert.equal(await phone.isVisible('#send'),false);
  await feedback(key,'EIN');
  await feedback(phone,'EIN');
  await phone.waitForSelector('#send:enabled');
  assert.equal(await phone.locator('tbody tr').count(),1);
  assert.equal(await phone.textContent('tbody tr td:first-child'),'6');
  await phone.tap('#send');
  await feedback(phone,'AUS');
  await feedback(key,'AUS');
  assert.equal(await lamp.locator('tbody tr').count(),7);
  assert.equal(await lamp.textContent('#pin'),'PC0 · AUS');
  assert.deepEqual(errors,[]);
});

test('launcher links join both devices without a manual submit', {timeout:30000}, async t => {
  // Exercise the embedded relay on loopback without running WinForms, Git or firewall code.
  const source = readFileSync(new URL('../../scripts/knx/Start-KNX-Lab.ps1',import.meta.url),'utf8');
  const program = source.match(/\$serverProgram = @'\r?\n([\s\S]+?)\r?\n'@/)[1];
  const format = source.match(/\$browserUrl = '([^']+)' -f \$url,\$sessionCode/)[1];
  const {url,token} = await start(t,program);
  const browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chrome'});
  t.after(() => browser.close());
  const lamp = await browser.newPage();
  const key = await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  for (const page of [lamp,key]) page.setDefaultTimeout(6000);
  const phoneLink = url + '/#knx=' + token;
  await Promise.all([
    lamp.goto(format.replace('{0}',url+'/').replace('{1}',token)),
    key.goto(phoneLink)
  ]);
  await key.getByText('1.1.2 · PC0 AUS',{exact:true}).waitFor();
  assert.equal(await key.textContent('#connection'),'Verbunden · 1.1.1 → 1/0/1');
  assert.equal(await lamp.textContent('#connection'),'Verbunden · 1.1.2 → 1/0/1');
  for (const page of [lamp,key]) {
    assert.equal(new URL(page.url()).hash,'');
    assert.equal(await page.locator('tbody tr').count(),0);
  }
  await key.tap('#send');
  await lamp.getByText('PC0 · EIN',{exact:true}).waitFor();
  await key.getByText('1.1.2 · PC0 EIN',{exact:true}).waitFor();

  const extra = await browser.newPage();
  extra.setDefaultTimeout(6000);
  await extra.goto(url+'/');
  await extra.waitForSelector('#connect:enabled');
  assert.equal(await extra.inputValue('#code'),'');
  assert.ok(await extra.isVisible('#join'));
  await extra.goto(phoneLink);
  await extra.locator('#connection').filter({hasText:'belegt'}).waitFor();
  assert.ok(await extra.isVisible('#join'));
  await key.tap('#leave');
  await key.getByText('Getrennt',{exact:true}).waitFor();
});
