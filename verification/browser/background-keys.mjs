import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';

async function until(label, probe, timeout = 30000) {
  const end = performance.now() + timeout;
  do {
    const result = await probe();
    if (result) return result;
    await sleep(100);
  } while (performance.now() < end);
  throw new Error('Timed out waiting for ' + label);
}

// Use a disposable profile with normal browser pacing. Playwright's standard
// launch switches and forced focus would mask Chrome's background throttling.
export async function verifyBackgroundKeys(executable, pageUrl, hex, api) {
  const profile = await mkdtemp(join(tmpdir(), 'braumeister-keys-'));
  const child = spawn(executable, ['--user-data-dir=' + profile, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  const exited = once(child, 'close');
  let browser;
  try {
    const port = await Promise.race([until('test browser', async () => {
      try { return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\s/)[0]; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }), exited.then(() => { throw new Error('Test browser exited before it was ready'); })]);
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { noDefaults: true });
    const context = browser.contexts()[0];
    const page = await context.newPage();
    await page.goto(pageUrl);
    await page.locator('#file').setInputFiles(hex);
    await page.selectOption('#speed', '1');
    await page.getByRole('button', { name: 'Starten', exact: true }).click();
    const id = await until('virtual device ID', async () =>
      (await page.locator('#wifi-device').textContent()).match(/02[0-9a-f]{14}/i)?.[0], 90000);
    const device = async () => (await api('api/status')).devices.find(d => d.device_id.toUpperCase() === id.toUpperCase());
    const screen = d => d?.bm_stat?.split(';')[3]?.split('X')[3];
    await until('main menu', async () => screen(await device()) === '101');
    const cover = await context.newPage();
    await page.bringToFront();
    await cover.bringToFront();
    await until('hidden tab', () => page.evaluate(() => document.hidden));
    console.log('Keeping the 1× firmware tab hidden for five minutes.');
    await sleep(305000);
    for (const [action, source, target] of [
      ['open_settings', '101', '8101'], ['close_settings', '8101', '101'],
      ['open_manual', '101', '4006'], ['close_manual', '4006', '101'],
      ['open_recipe_selection', '101', '2015'], ['cancel_recipe_selection', '2015', '101'],
      ['open_recipe_list', '101', '6010'], ['close_recipe_list', '6010', '101'],
    ]) {
      assert.equal(await page.evaluate(() => document.hidden), true);
      const previous = (await device()).bm_stat_received;
      await until('fresh ' + source, async () => {
        const d = await device();
        return d.bm_stat_received > previous && screen(d) === source;
      });
      const start = performance.now();
      await api('api/control', { action, device_id: id });
      await until(action, async () => {
        const command = await api('api/control?device_id=' + id);
        assert.equal(command.action, action);
        assert.ok(['queued', 'sending', 'sent', 'confirmed'].includes(command.result), action + ': ' + command.result);
        return command.result === 'confirmed';
      });
      assert.equal(screen(await device()), target);
      console.log(action + ': ' + ((performance.now() - start) / 1000).toFixed(2) + ' s to firmware confirmation (hidden, 1×)');
    }
  } finally {
    if (browser) {
      const session = await browser.newBrowserCDPSession().catch(() => null);
      await session?.send('Browser.close').catch(() => {});
      await browser.close().catch(() => {});
    }
    if (child.exitCode === null && child.pid) {
      await Promise.race([exited, sleep(2000)]);
      if (child.exitCode === null) child.kill();
      await exited;
    }
    if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('braumeister-keys-')) {
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}
