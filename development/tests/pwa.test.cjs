/* Worker-enabled integration tests. Run via npm run test:pwa. */
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const playwright = require('playwright');
const apps = require('../config/apps.json');
const { steps } = require('../scripts/demo.cjs');
const { root, projectPath, snapshot, fixture, projectServer, sha256 } = require('./pwa-harness.cjs');

const engine = process.env.BROWSER || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine), 'Unsupported browser engine');
const appPath = episode => apps.find(app => app.episode === episode).slug + '/';
const ui = { prepare: '#pwa-prepare', status: '#pwa-status', update: '#pwa-update' };
const marker = '.aaiaw-offline-complete';

async function open(t) {
  const server = await projectServer(t);
  const browser = await playwright[engine].launch({ headless: true });
  const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'allow' });
  t.after(() => browser.close());
  // Avoid unrelated external resources. No routing of this project's requests:
  // browser routing may bypass or disable service-worker interception.
  await context.route(url => /^https?:/.test(url.protocol) && url.origin !== server.origin, route => route.abort());
  return { server, context };
}

async function state(page, states) {
  await page.waitForFunction(({ selector, acceptable }) =>
    acceptable.includes(document.querySelector(selector)?.getAttribute('data-state')),
  { selector: ui.status, acceptable: states });
}

async function prepare(page, base) {
  assert.ok((await page.goto(base))?.ok());
  await page.locator(ui.prepare).click();
  await state(page, ['prepared', 'ready']);
  // First installation intentionally does not claim pages already open. Use
  // a manual reload of the collection shell, which holds no working project.
  if (!await page.evaluate(() => Boolean(navigator.serviceWorker.controller))) {
    await page.reload();
  }
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await state(page, ['ready']);
}

async function cacheInventory(page, base, expected) {
  const name = 'aaiaw-pwa-v1:' + base + ':' + expected.build;
  return page.evaluate(async ({ name, base, marker }) => {
    const all = await caches.keys();
    if (!all.includes(name)) return { all, files: [], complete: null };
    const storage = await caches.open(name);
    const files = (await storage.keys()).map(request => request.url);
    const complete = await storage.match(new URL(marker, base));
    return { all, files, complete: await complete?.text() };
  }, { name, base, marker });
}

function assertSnapshot(cache, expected, base) {
  const variants = Object.keys(expected.resources).map(item => new URL(item, base).href);
  assert.deepEqual(cache.files.sort(), [...variants, new URL(marker, base).href].sort());
  assert.equal(cache.complete, expected.build);
}

const browserTest = { timeout: 120_000 };

test('Generated manifest, icons and worker inventory bind the exact project build', async () => {
  const base = new URL(projectPath, 'https://example.invalid');
  const spec = JSON.parse(await fs.readFile(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(new URL(spec.id, base.origin).href, base.href);
  assert.equal(new URL(spec.start_url, base).href, base.href);
  assert.equal(new URL(spec.scope, base).href, base.href);
  assert.equal(spec.display, 'standalone');
  assert.match(spec.name, /AAIAW/i);
  const listed = new Set(spec.icons.flatMap(icon => icon.sizes.split(/\s+/)));
  for (const size of ['192x192', '512x512']) assert.ok(listed.has(size), 'Missing icon ' + size);
  assert.ok(spec.icons.some(icon => icon.purpose?.split(' ').includes('maskable')));
  const current = await snapshot(root);
  for (const icon of spec.icons) {
    const url = new URL(icon.src, base);
    assert.ok(url.href.startsWith(base.href) && !url.search);
    const local = url.pathname.slice(projectPath.length);
    assert.ok(current.resources[local], 'Icon missing from offline inventory: ' + local);
    if (icon.type === 'image/png') {
      const png = await fs.readFile(path.join(root, local));
      assert.equal(png.subarray(1, 4).toString(), 'PNG');
      assert.ok(icon.sizes.split(' ').includes(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20)));
    }
  }
  assert.equal(current.aliases[''], 'index.html');
  for (const app of apps) {
    assert.equal(current.aliases[app.slug + '/'], app.slug + '/index.html');
    assert.ok(current.resources[app.slug + '/index.html']);
  }
  for (const [file, hash] of Object.entries(current.resources)) {
    const url = new URL(file, base);
    assert.equal(url.href, base.href + file, 'Resource must be canonical, relative and in scope');
    assert.ok(!url.search && !url.hash && !file.endsWith('.zip'));
    assert.equal(sha256(await fs.readFile(path.join(root, file))), hash, file + ' content digest');
  }
  for (const [alias, file] of Object.entries(current.aliases)) {
    assert.ok(new URL(alias, base).href.startsWith(base.href));
    assert.ok(Object.hasOwn(current.resources, file), 'Alias target absent: ' + alias);
  }
});

test('HTTP fixture distinguishes project assets, sibling pages, and an unavailable public file', async t => {
  const { a, b, next, changed } = await fixture(t);
  const local = await projectServer(t);
  const manifest = await fetch(local.base + 'manifest.webmanifest');
  assert.match(manifest.headers.get('content-type'), /application\/manifest\+json/);
  const worker = await fetch(local.base + 'service-worker.js');
  assert.match(worker.headers.get('content-type'), /javascript/);
  assert.match(await worker.text(), new RegExp(a.build));
  assert.equal((await fetch(local.origin + '/sibling/')).status, 200);
  assert.equal((await fetch(local.origin + '/service-worker.js')).status, 404);
  local.release(next, [changed]);
  assert.equal((await fetch(local.base + changed)).status, 503);
  local.release(next);
  const replacement = await fetch(local.base + changed);
  assert.equal(sha256(Buffer.from(await replacement.arrayBuffer())), b.resources[changed]);
});

test('Prepared collection opens every registered fictional demo offline, and only its public snapshot is cached', browserTest, async t => {
  const { server, context } = await open(t);
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  const scriptErrors = [];
  page.on('pageerror', error => scriptErrors.push(error.message));
  const spec = await snapshot(root);
  await page.goto(server.base);
  await page.waitForFunction(() => document.querySelector('#pwa-status')?.getAttribute('data-state') === 'not-prepared');
  assert.equal(await page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration())), false,
    'An ordinary website visit may not opt in to offline preparation');
  assert.equal(await page.locator(ui.status).getAttribute('role'), 'status');
  await prepare(page, server.base);
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth
  }));
  assert.ok(dimensions.content <= dimensions.viewport + 2, 'Offline controls must fit a narrow viewport');
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).scope), server.base);
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), server.base + 'service-worker.js');
  const sibling = await context.newPage();
  await sibling.goto(server.origin + '/sibling/');
  assert.equal(await sibling.evaluate(() => navigator.serviceWorker.controller), null);
  const count = server.requests.length;
  await context.setOffline(true);
  for (const route of ['', 'tutorials.html', 'downloads.html', 'offline-help.html']) {
    await page.goto(server.base + route);
    assert.ok(await page.title(), route + ' offline shell missing');
  }
  for (const app of apps) {
    assert.ok((await page.goto(server.base + app.slug + '/'))?.ok(), app.name);
    await steps(page, app.demo);
    await steps(page, app.smoke);
    if (app.episode === 3) {
      await page.locator('#oldFile').setInputFiles(path.join(root, app.slug, 'Sample_Original.xlsx'));
      await page.locator('#newFile').setInputFiles(path.join(root, app.slug, 'Sample_Updated.xlsx'));
      await page.waitForFunction(() => !document.querySelector('#compareBtn')?.disabled);
      await page.locator('#compareBtn').click();
      await page.locator('#resultsArea').waitFor();
      await steps(page, app.smoke);
      const pending = page.waitForEvent('download');
      await page.locator('#exportBtn').click();
      const csv = await pending;
      assert.match(csv.suggestedFilename(), /\.csv$/i);
      assert.ok((await fs.readFile(await csv.path(), 'utf8')).length > 100, 'Empty export');
    }
    if (app.episode === 4) {
      for (const route of ['Source_Pack/', 'SOPs/FIN-001.html', 'SOPs/HR-003.html', 'SOPs/IT-002.html']) {
        assert.ok((await page.goto(server.base + app.slug + '/' + route))?.ok(), route);
      }
      const sheet = await page.evaluate(async url => {
        const response = await fetch(url);
        return { status: response.status, signature: Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 4)) };
      }, server.base + app.slug + '/SOP_Master_Ledger.xlsx');
      assert.deepEqual(sheet, { status: 200, signature: [80, 75, 3, 4] }, 'SOP workbook must be cached offline');

    }
  }
  assert.equal(server.requests.length, count, 'Offline workflow unexpectedly contacted its server');
  await context.setOffline(false);
  assertSnapshot(await cacheInventory(page, server.base, spec), spec, server.base);
  assert.deepEqual(scriptErrors, [], 'Browser script errors during offline use');
});

test('Incomplete first preparation is not reported ready, and succeeds after its real resource returns', browserTest, async t => {
  const { server, context } = await open(t);
  const page = await context.newPage();
  const spec = await snapshot(root);
  server.release(root, [appPath(7) + 'index.html']);
  await page.goto(server.base);
  await page.locator(ui.prepare).click();
  await state(page, ['failed', 'recovery-required']);
  assert.ok(server.requests.some(item => item.path === projectPath + appPath(7) + 'index.html'));
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null);
  assert.ok(!(await cacheInventory(page, server.base, spec)).complete, 'Incomplete build has no completion marker');
  server.release(root);
  await prepare(page, server.base);
  assertSnapshot(await cacheInventory(page, server.base, spec), spec, server.base);
});

test('Waiting, broken and rolled-back builds do not reload active work or erase saved projects', browserTest, async t => {
  const { a, b, next, changed } = await fixture(t);
  const { server, context } = await open(t);
  const home = await context.newPage();
  await prepare(home, server.base);
  const studio = await context.newPage();
  await studio.goto(server.base + appPath(6));
  await studio.locator('#source-file').setInputFiles({
    name: 'fictional.csv', mimeType: 'text/csv', buffer: Buffer.from('Agent ID;CSAT;CPH\n001;89;5.2')
  });
  await studio.locator('#mapping-panel').waitFor();
  await studio.locator('#header-row').fill('1');
  await studio.locator('#header-row').dispatchEvent('change');
  await studio.getByRole('button', { name: 'Confirm and normalize', exact: true }).click();
  // Save through the actual app, not by manufacturing IndexedDB records.
  studio.once('dialog', dialog => dialog.accept());
  await studio.locator('#enable-persistent').click();
  await studio.locator('#project-id').fill('pwa-fictional-test');
  await studio.locator('#project-name').fill('PWA fictional project');
  await studio.locator('#save-project').click();
  await studio.locator('#storage-status').getByText(/Saved revision 1/).waitFor();
  const meeting = await context.newPage();
  await meeting.goto(server.base + appPath(5));
  meeting.once('dialog', dialog => dialog.accept('PWA fictional meeting'));
  await meeting.locator('#newspace').click();
  await meeting.waitForFunction(() => document.querySelector('#workspace').selectedOptions[0]?.text === 'PWA fictional meeting');
  await meeting.locator('#nav').getByRole('button', { name: 'New meeting', exact: true }).click();
  await meeting.locator('#notes').fill('Unsaved fictional PWA regression draft');
  await meeting.locator('#aaiaw-theme').click();
  const saved = await meeting.evaluate(() => ({
    meeting: localStorage.getItem('aaiaw.meeting.v1'),
    theme: localStorage.getItem('aaiaw.appearance.v1')
  }));
  assert.ok(saved.meeting?.includes('PWA fictional meeting') && saved.theme);
  const sibling = await context.newPage();
  await sibling.goto(server.origin + '/sibling/');
  await sibling.evaluate(async () => {
    const cache = await caches.open('sibling-project-public-assets');
    await cache.put('/sibling/', new Response('Independent project fixture'));
  });
  const reloads = [];
  for (const page of [studio, meeting]) page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) reloads.push(page.url());
  });

  // Simulate a legitimate temporarily incomplete deployment from our local fixture.
  server.release(next, [changed]);
  const missingAt = server.requests.length;
  const attempted = server.waitForRequest(projectPath + changed, missingAt);
  await home.locator(ui.update).click();
  await attempted;
  await home.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return !!registration?.active && !registration.installing && !registration.waiting;
  });
  assert.ok(server.requests.slice(missingAt).some(item => item.path === projectPath + changed),
    'Broken update must actually request its unavailable resource');
  assertSnapshot(await cacheInventory(home, server.base, a), a, server.base);

  server.release(next);
  await home.locator(ui.update).click();
  await home.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
  await state(home, ['update-waiting']);
  assertSnapshot(await cacheInventory(home, server.base, b), b, server.base);
  assert.equal(await meeting.locator('#notes').inputValue(), 'Unsaved fictional PWA regression draft');
  assert.deepEqual(reloads, [], 'Preparing and waiting must not reload an active tool');
  assert.equal(sha256(Buffer.from(await home.evaluate(async asset => (await fetch(asset)).arrayBuffer()
    .then(bytes => Array.from(new Uint8Array(bytes))), changed))), a.resources[changed]);

  // We have preserved the user's choice: close the pages deliberately. An
  // unrelated same-origin tab stays open and can observe the registration.
  await Promise.all([home.close(), studio.close(), meeting.close()]);
  await sibling.waitForFunction(async base => {
    const registration = await navigator.serviceWorker.getRegistration(base);
    return !!registration?.active && !registration.waiting && !registration.installing;
  }, server.base);
  const reopened = await context.newPage();
  await reopened.goto(server.base);
  await state(reopened, ['ready']);
  assert.equal(sha256(Buffer.from(await reopened.evaluate(async asset => (await fetch(asset)).arrayBuffer()
    .then(bytes => Array.from(new Uint8Array(bytes))), changed))), b.resources[changed]);
  assert.deepEqual(await reopened.evaluate(() => ({
    meeting: localStorage.getItem('aaiaw.meeting.v1'),
    theme: localStorage.getItem('aaiaw.appearance.v1')
  })), saved);
  const reopenedStudio = await context.newPage();
  await reopenedStudio.goto(server.base + appPath(6));
  reopenedStudio.once('dialog', dialog => dialog.accept());
  await reopenedStudio.locator('#enable-persistent').click();
  await reopenedStudio.locator('#saved-projects').getByRole('option', { name: /PWA fictional project/ }).waitFor({ state: 'attached' });
  await reopenedStudio.locator('#saved-projects').selectOption('pwa-fictional-test');
  reopenedStudio.once('dialog', dialog => dialog.accept());
  await reopenedStudio.locator('#load-project').click();
  await reopenedStudio.locator('#storage-status').getByText(/Loaded revision 1/).waitFor();
  await reopenedStudio.close();

  // Roll back by serving all original bytes, including the same worker URL.
  server.release(root);
  await reopened.locator(ui.update).click();
  await state(reopened, ['update-waiting']);
  await reopened.close();
  await sibling.waitForFunction(async base => {
    const registration = await navigator.serviceWorker.getRegistration(base);
    return !!registration?.active && !registration.waiting && !registration.installing;
  }, server.base);
  const rolledBack = await context.newPage();
  await rolledBack.goto(server.base);
  await state(rolledBack, ['ready']);
  assert.equal(sha256(Buffer.from(await rolledBack.evaluate(async asset => (await fetch(asset)).arrayBuffer()
    .then(bytes => Array.from(new Uint8Array(bytes))), changed))), a.resources[changed]);
  assertSnapshot(await cacheInventory(rolledBack, server.base, a), a, server.base);
  assert.equal(await sibling.evaluate(async () =>
    (await (await caches.open('sibling-project-public-assets')).match('/sibling/')).text()),
  'Independent project fixture', 'AAIAW must only clean up its own caches');
});

test('An evicted resource is unavailable offline and repairs only from the same existing build', browserTest, async t => {
  const { server, context } = await open(t);
  const home = await context.newPage();
  const expected = await snapshot(root);
  await prepare(home, server.base);
  const target = appPath(7) + 'index.html';
  const name = 'aaiaw-pwa-v1:' + server.base + ':' + expected.build;
  await home.evaluate(async ({ name, target }) => {
    const cache = await caches.open(name);
    if (!await cache.delete(new URL(target, location.href))) throw new Error('Missing fixture cache entry');
  }, { name, target });
  const app = await context.newPage();
  await context.setOffline(true);
  const count = server.requests.length;
  const offline = await app.goto(server.base + target);
  assert.notEqual(offline?.status(), 200, 'Never serve an error as a valid app document');
  assert.equal(server.requests.length, count);
  assert.notEqual(await app.locator('#headline').count(), 1);
  assert.notEqual((await cacheInventory(home, server.base, expected)).files.length, Object.keys(expected.resources).length + 1);
  await context.setOffline(false);
  assert.ok((await app.goto(server.base + target))?.ok(), 'Same build should repair the evicted resource');
  await app.locator('#headline').waitFor();
  assertSnapshot(await cacheInventory(home, server.base, expected), expected, server.base);
});
