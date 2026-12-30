import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// Only the public MQTT endpoint is replaced. Both Chromium contexts use
// actual WebRTC, Web Crypto, QR pixels, ATxmega firmware and DOM handlers.
export function broker() {
  const topics = new Map(), payloads = [];
  let connections = 0;
  function route(ws) {
    connections++;
    let subscribed;
    ws.onClose(() => { if (topics.get(subscribed) === ws) topics.delete(subscribed); });
    ws.onMessage(data => {
      const bytes = Buffer.from(data);
      let offset = 1;
      while (bytes[offset++] & 128) {}
      const body = bytes.subarray(offset);
      const topic = pos => body.toString('utf8',pos+2,pos+2+body.readUInt16BE(pos));
      switch (bytes[0]) {
        case 0x10:
          assert.equal(topic(0),'MQTT');
          assert.equal(body[6],4);
          assert.equal(body[7],2);
          ws.send(Buffer.from([0x20,2,0,0]));
          break;
        case 0x82:
          subscribed = topic(2);
          topics.set(subscribed,ws);
          ws.send(Buffer.from([0x90,3,0,1,0]));
          break;
        case 0x30: {
          payloads.push(bytes);
          const target = topics.get(topic(0));
          if (target) {
            // Fragment one MQTT header and send an unrelated packet.
            target.send(Buffer.from([0xd0,0,0x30]));
            target.send(bytes.subarray(1));
          }
          break;
        }
        case 0xc0: ws.send(Buffer.from([0xd0,0])); break;
        default: assert.fail('Unexpected MQTT packet');
      }
    });
  }
  return {route,payloads,count:() => connections};
}

export async function decode(page) {
  await page.waitForSelector('#qr:visible');
  return page.evaluate(async () => {
    await import('./web/vendor/knx-decode.mjs');
    const canvas = document.querySelector('#qr');
    const {width,height} = canvas;
    const pixels = canvas.getContext('2d').getImageData(0,0,width,height);
    const decoded = globalThis.jsQR(pixels.data,width,height);
    if (!decoded || decoded.data !== document.querySelector('#code').value) throw Error('QR mismatch');
    return decoded.data;
  });
}

export async function verifyPair(browser,base) {
  for (const manual of [false,true]) {
    const mqtt = broker(), errors = [];
    async function open(width) {
      const page = await browser.newPage({viewport:{width,height:844},hasTouch:true});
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
    const host = await open(1280), phone = await open(390);
    const verify = async page => {
      await page.waitForSelector('#connected:visible');
      assert.match(await page.textContent('#connection'),/WebRTC direkt/);
      assert.equal(new URL(page.url()).hash,'');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    try {
      await host.goto(new URL('knx.html#netzwerk',base).href);
      await host.click('[href="./knx-pair.html#'+(manual?'manuell':'start')+'"]');
      const link = await decode(host);
      assert.ok(link.startsWith(base+'knx-pair.html#'+(manual?'offer':'join')+'='));
      await phone.goto(link);
      if (manual) {
        const reply = await decode(phone);
        await host.fill('#response','invalid');
        await host.click('#accept');
        await host.locator('#scan-note').filter({hasText:'Ungültige'}).waitFor();
        await host.fill('#response',reply);
        await host.click('#accept');
      }
      await Promise.all([verify(host),verify(phone)]);
      assert.equal(mqtt.count(),manual ? 0 : 2);
      assert.equal(await host.isVisible('#qr'),false);
      assert.equal(await host.inputValue('#code'),'');
      assert.match(await host.textContent('#role'),/1\.1\.2/);
      assert.match(await phone.textContent('#role'),/1\.1\.1/);
      const count = mqtt.payloads.length;
      await phone.tap('#send');
      await phone.locator('#pin').filter({hasText:'EIN'}).waitFor();
      assert.match(await host.textContent('#pin'),/EIN/);
      assert.equal(await host.textContent('tbody'),await phone.textContent('tbody'));
      assert.match(await phone.textContent('tbody'),/BC 11 01 08 01 E1 00 81 3A/);
      assert.equal(mqtt.payloads.length,count);
      if (!manual) {
        assert.ok(count >= 3);
        const wire = Buffer.concat(mqtt.payloads).toString('latin1');
        assert.ok(!wire.includes(link.split('.').at(-1)) && !wire.includes('a=ice-') && !wire.includes('a=fingerprint'));
        await phone.evaluate(() => window.testChannel.close());
        await phone.waitForSelector('#connected',{state:'hidden'});
        await Promise.all([verify(host),verify(phone)]);
        assert.equal(await host.locator('tbody tr').count(),1);
        assert.equal(await phone.locator('tbody tr').count(),1);
        assert.match(await phone.textContent('#pin'),/EIN/);
        assert.ok(mqtt.count() >= 4);
      }
      await host.click('#develop');
      await phone.click('#develop');
      await phone.setInputFiles('#hex-file',fileURLToPath(new URL('../../examples/knx/button.hex',import.meta.url)));
      await phone.click('#step');
      assert.equal(await phone.textContent('#steps'),'1');
      await phone.click('#run');
      await phone.tap('#send');
      await host.waitForSelector('tbody tr:nth-child(2)');
      assert.equal(await host.textContent('#steps'),'0');
      await host.click('#run');
      await phone.locator('#pin').filter({hasText:'AUS'}).waitFor();
      assert.equal(await host.textContent('tbody'),await phone.textContent('tbody'));
      await phone.click('#leave');
      await host.waitForSelector('#retry:visible');
      assert.deepEqual(errors,[]);
      console.log('KNX WebRTC OK · '+(manual?'two QR codes':'one scan and reconnect'));
    } catch (error) {
      for (const page of [host,phone]) console.log(await page.locator('#connection').textContent({timeout:500}).catch(()=>'No status'));
      console.log(errors);
      throw error;
    } finally { await Promise.all([host.close(),phone.close()]); }
  }
}
