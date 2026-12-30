import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { broker, decode } from './knx-pair.mjs';

// Real RTCPeerConnections, separate browser storage, decoded QR pixels.
// Keep signaling in this process, including automatic reconnection.
export async function verifyBus(browser,base) {
  const mqtt = broker(), pages = [], errors = [];
  async function open(width) {
    const page = await browser.newPage({viewport:{width,height:844},hasTouch:true});
    pages.push(page);
    page.setDefaultTimeout(15000);
    page.on('pageerror',e => errors.push(e.message));
    page.on('request',req => {
      if (req.method() !== 'GET' || !req.url().startsWith(base) || req.url().includes('#')) errors.push('Unexpected request');
    });
    await page.routeWebSocket('wss://broker.emqx.io:8084/mqtt',mqtt.route);
    await page.addInitScript(() => {
      const original = RTCPeerConnection.prototype.createDataChannel;
      RTCPeerConnection.prototype.createDataChannel = function(...args) {
        window.testChannel = original.apply(this,args);
        return window.testChannel;
      };
    });
    return page;
  }
  const host = await open(1280);
  async function invite(width,profile,first,manual=false) {
    const guest = await open(width);
    const before = mqtt.count();
    await host.click('#invite');
    if (profile) await host.selectOption('#invite-profile',profile);
    assert.equal(await host.inputValue('#invite-group'),first);
    if (manual) await host.selectOption('#method-select','#manuell');
    await host.click('#invite-form .primary');
    await guest.goto(await decode(host));
    if (manual) {
      await host.fill('#response',await decode(guest));
      await host.click('#accept');
    }
    await guest.waitForSelector('#connected:visible');
    assert.equal(new URL(guest.url()).hash,'');
    assert.equal(mqtt.count(),before+(manual ? 0 : 2));
    await host.waitForSelector('#invitation',{state:'hidden'});
    assert.equal(await host.inputValue('#code'),'');
    return guest;
  }
  const key = i => '#channels > [data-index="'+i+'"]';
  const synced = async n => {
    await Promise.all(pages.map(page => page.waitForSelector('tbody tr:nth-child('+n+')')));
    const log = await host.textContent('tbody');
    for (const page of pages) assert.equal(await page.textContent('tbody'),log);
    assert.equal(await host.locator('tbody tr').count(),n);
  };
  try {
    await host.goto(new URL('knx.html#netzwerk',base).href);
    await host.click('[href="./knx-bus.html#start"]');
    await host.waitForSelector('#connected:visible');
    assert.equal(await host.locator('#channels > div').count(),24);
    const a = await invite(390,null,'1/0/1');
    assert.match(await a.textContent('#identity'),/1\.1\.1/);
    await a.tap(key(0));
    await host.waitForSelector(key(0)+'.on');
    const b = await invite(768,'pad4','1/0/13');
    await synced(1);
    await b.locator('#levels button').last().tap();
    await b.tap(key(11));
    await host.waitForSelector(key(23)+'.on');
    await a.waitForSelector('#member-0 .leds i:nth-child(24).lit');
    const sensor = await invite(360,'sensor','2/0/1',true);
    await sensor.fill('#temperature','-10');
    await sensor.tap(key(0));
    await synced(3);
    assert.match(await host.textContent('#route'),/-10 °C/);
    for (const page of pages) {
      assert.equal(await page.textContent('#count'),'4 online');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),'horizontal overflow');
    }
    await b.click('#edit');
    await b.fill('#address','1.1.2');
    await b.click('#apply');
    await b.locator('#error').filter({hasText:'belegt'}).waitFor();
    await b.fill('#address','1.1.7');
    await b.fill('[aria-label="Gruppe Kanal 1"]','1/0/1');
    await b.fill('[aria-label="Name Kanal 1"]','Küche');
    await b.click('#apply');
    await b.locator(key(0)+'.on').filter({hasText:'Küche'}).waitFor();
    const packets = mqtt.payloads.length;
    await Promise.all([a.tap(key(0)),b.tap(key(0))]);
    await synced(5);
    await host.waitForSelector(key(0)+'.on');
    // Two distinct touches, released in a single event loop turn.
    await a.evaluate(() => {
      for (const i of [1,2]) document.querySelectorAll('#channels button')[i].dispatchEvent(
        new PointerEvent('pointerup',{pointerType:'touch',pointerId:i}));
    });
    await synced(7);
    for (const i of [1,2]) await host.waitForSelector(key(i)+'.on');
    assert.equal(mqtt.payloads.length,packets);
    await a.evaluate(() => window.testChannel.close());
    await a.waitForSelector('#connected',{state:'hidden'});
    await b.tap(key(0));
    await a.waitForSelector('#connected:visible');
    await synced(8);
    assert.equal(await a.textContent(key(0)+' strong'),'AUS');
    assert.ok(mqtt.count() >= 6);
    await host.click('#inspector summary');
    await host.selectOption('#channel','23');
    await host.click('#develop');
    await host.setInputFiles('#hex-file',fileURLToPath(new URL('../../examples/knx/actuator.hex',import.meta.url)));
    await host.click('#step');
    assert.equal(await host.textContent('#steps'),'1');
    await host.click('#run');
    await host.waitForSelector(key(23)+'.on');
    await host.click('#pause');
    await sensor.click('#leave');
    await host.locator('#count').filter({hasText:'3 online'}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('KNX WebRTC multiplayer OK · four browsers, two QR modes, parallel input, reconnect and AVR');
  } catch (error) {
    for (const page of pages) console.log(await page.locator('#connection,#notice,#invite-note,#error,#route,#count').allTextContents());
    console.log(errors);
    throw error;
  } finally { await Promise.all(pages.map(page => page.close())); }
}
