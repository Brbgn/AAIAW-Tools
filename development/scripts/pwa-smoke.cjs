/* Positive smoke check for the published AAIAW collection. Do not route or cache live user data. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const apps = require('../config/apps.json');

const root = path.resolve(__dirname, '../..');
const base = new URL('https://brbgn.github.io/AAIAW-Tools/');
const status = '#pwa-status';

async function main() {
  const localWorker = await fs.readFile(path.join(root, 'service-worker.js'));
  const publishedWorker = await fetch(new URL('service-worker.js', base), { cache: 'no-store', signal: globalThis.AbortSignal.timeout(20_000) });
  assert.equal(publishedWorker.status, 200, 'Published worker did not load');
  assert.match(publishedWorker.headers.get('content-type') || '', /javascript/);
  assert.deepEqual(Buffer.from(await publishedWorker.arrayBuffer()), localWorker, 'Published worker differs from the checked-out build');
  const nativeManifest = await fetch(new URL('manifest.webmanifest', base), { cache: 'no-store', signal: globalThis.AbortSignal.timeout(20_000) });
  assert.equal(nativeManifest.status, 200, 'Published manifest did not load');
  const manifest = await nativeManifest.json();
  assert.equal(new URL(manifest.id, base.origin).href, base.href);
  assert.equal(new URL(manifest.scope, nativeManifest.url).href, base.href);
  assert.equal(new URL(manifest.start_url, nativeManifest.url).href, base.href);
  assert.equal(manifest.display, 'standalone');

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    // The smoke uses public collection files only, not remote badges or outbound links.
    await context.route(url => /^https?:/.test(url.protocol) && url.origin !== base.origin, route => route.abort());
    const page = await context.newPage();
    await page.goto(base.href, { waitUntil: 'domcontentloaded' });
    await page.locator('#pwa-prepare').click();
    await page.waitForFunction(selector => ['prepared', 'ready'].includes(document.querySelector(selector)?.getAttribute('data-state')), status,
      { timeout: 120_000 });
    if (!await page.evaluate(() => Boolean(globalThis.navigator.serviceWorker.controller))) {
      // Only a test shell, no worksheet or draft is open.
      await page.reload({ waitUntil: 'domcontentloaded' });
    }
    await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('data-state') === 'ready', status,
      { timeout: 30_000 });
    const registration = await page.evaluate(async () => ({
      scope: (await globalThis.navigator.serviceWorker.getRegistration())?.scope,
      controller: globalThis.navigator.serviceWorker.controller?.scriptURL,
    }));
    assert.equal(registration.scope, base.href);
    assert.equal(registration.controller, new URL('service-worker.js', base).href);
    await context.setOffline(true);
    for (const route of ['offline-help.html', ...apps.map(app => app.slug + '/')]) {
      const response = await page.goto(new URL(route, base).href, { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), 200, route + ' was not available from the offline snapshot');
      const app = apps.find(item => route === item.slug + '/');
      if (app) assert.ok((await page.locator('body').textContent()).includes('v' + app.version), route + ' version mismatch');
    }
    console.log('Verified published worker, manifest, complete preparation and offline opening of all six app routes.');
  } finally { await browser.close(); }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
