/* Verify the browser journeys from actual packaged files, with no network. */
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const { chromium } = require('playwright');
const apps = require('../config/apps.json');
const { steps } = require('../scripts/demo.cjs');
const { root } = require('./pwa-harness.cjs');

const release = path.join(root, 'release-assets');

test('Published-candidate individual ZIP, HTML and collection launchers run from files without network', { timeout: 180_000 }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aaiaw-offline-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  const outbound = [], errors = [];
  ctx.on('request', request => { if (/^https?:\/\//.test(request.url())) outbound.push(request.url()); });
  await ctx.route(/^https?:\/\//, route => route.abort());
  await ctx.addInitScript(() => {
    if (navigator.serviceWorker) {
      const original = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      navigator.serviceWorker.register = (...args) => {
        window.__aaiawUnexpectedRegistration = true;
        return original(...args);
      };
    }
  });
  const page = await ctx.newPage();
  page.on('pageerror', error => errors.push(error.message));
  async function fileNavigate(file) {
    await page.goto(pathToFileURL(file).href);
    assert.ok(await page.title(), 'Expected local app document: ' + file);
    assert.equal(await page.evaluate(() => Boolean(window.__aaiawUnexpectedRegistration)), false);
  }
  async function extract(archive, target) {
    await exec('python3', ['-m', 'zipfile', '-e', path.join(release, archive), target]);
  }
  const collection = path.join(dir, 'collection');
  await extract('AAIAW-Complete-Collection.zip', collection);
  const collectionEntry = path.join(collection, 'index.html');
  await fileNavigate(collectionEntry);
  assert.equal(await page.locator('link[rel=manifest], #pwa-prepare').count(), 0, 'Extracted collection shell must not register a worker');
  await page.getByRole('link', { name: 'Tutorials', exact: true }).click();
  assert.equal(page.url(), pathToFileURL(path.join(collection, 'tutorials.html')).href);
  for (const app of apps) {
    assert.equal(await page.getByRole('link', { name: 'Full guide (Markdown): ' + app.name, exact: true }).getAttribute('href'), app.guide);
  }
  await page.getByRole('link', { name: 'All tools', exact: true }).click();
  assert.equal(page.url(), pathToFileURL(collectionEntry).href);
  for (const app of apps) {
    await page.getByRole('link', { name: 'Open tool: ' + app.name, exact: true }).click();
    assert.equal(page.url(), pathToFileURL(path.join(collection, app.slug, 'index.html')).href);
    await steps(page, app.demo);
    await steps(page, app.smoke);
    assert.equal(await page.evaluate(() => Boolean(window.__aaiawUnexpectedRegistration)), false);
    await page.getByRole('link', { name: 'All tools (offline)', exact: true }).click();
    assert.equal(page.url(), pathToFileURL(collectionEntry).href);
  }

  for (const app of apps) {
    const archive = app.package === 'zip' ? app.asset : app.zip_asset;
    assert.ok(archive, 'App must have its individual ZIP: ' + app.name);
    const target = path.join(dir, 'episode-' + app.episode);
    await extract(archive, target);
    await fileNavigate(path.join(target, 'index.html'));
    if (app.package === 'zip') {
      await page.getByRole('link', { name: 'Open the kit', exact: true }).click();
      assert.equal(page.url(), pathToFileURL(path.join(target, app.slug, 'index.html')).href);
    } else {
      assert.deepEqual(await fs.readFile(path.join(target, 'index.html')), await fs.readFile(path.join(release, app.asset)));
      assert.equal(await page.getByRole('link', { name: 'AAIAW tools (online)', exact: true }).getAttribute('href'),
                   'https://brbgn.github.io/AAIAW-Tools/');
    }
    await steps(page, app.demo);
    await steps(page, app.smoke);
    assert.equal(await page.evaluate(() => Boolean(window.__aaiawUnexpectedRegistration)), false);

    if (app.package === 'html') {
      await fileNavigate(path.join(release, app.asset));
      await steps(page, app.demo);
      await steps(page, app.smoke);
    }
  }
  assert.deepEqual(outbound, [], 'Archived tools must not attempt HTTP requests');
  assert.deepEqual(errors, [], 'Archived tools must have no page script errors');
});
