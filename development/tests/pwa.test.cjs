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
  try {
    await page.waitForFunction(({ selector, acceptable }) =>
      acceptable.includes(document.querySelector(selector)?.getAttribute('data-state')),
    { selector: ui.status, acceptable: states });
  } catch (error) {
    const evidence = await page.evaluate(async () => {
      const current = document.querySelector('#pwa-status');
      const registration = await navigator.serviceWorker.getRegistration();
      return { status: current?.dataset.state, message: current?.textContent,
        active: registration?.active?.state, installing: registration?.installing?.state,
        waiting: registration?.waiting?.state, controller: navigator.serviceWorker.controller?.state };
    });
    throw new Error('Expected ' + states.join('/') + '; observed ' + JSON.stringify(evidence), { cause: error });
  }
}

async function prepare(page, base, alreadyOpen = false) {
  if (!alreadyOpen) assert.ok((await page.goto(base))?.ok());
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
  server.setOffline(true);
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
      // Demo steps filter the catalog; use the full catalog for the link checks.
      await page.goto(server.base + app.slug + '/');
      const expectedLinks = ['SOPs/FIN-001.html', 'SOPs/IT-002.html', 'SOPs/HR-003.html'];
      const calls = page.getByRole('link', { name: 'Read example SOP', exact: true });
      assert.equal(await calls.count(), expectedLinks.length);
      for (let theme = 0; theme < 2; theme++) {
        const styles = await calls.evaluateAll(links => links.map(link => {
          function lum(color) {
            return color.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(Number).map(n => n / 255)
              .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
              .reduce((sum, v, j) => sum + v * [.2126, .7152, .0722][j], 0);
          }
          const css = getComputedStyle(link);
          const colors = [lum(css.color), lum(css.backgroundColor)].sort((a, b) => b - a);
          return [(colors[0] + .05) / (colors[1] + .05), link.getAttribute('href')];
        }));
        assert.deepEqual(styles.map(([, href]) => href), expectedLinks);
        assert.ok(styles.every(([ratio]) => ratio >= 4.5), 'All three example link labels must meet normal text contrast');
        await page.locator('#aaiaw-theme').click();
      }
      for (const [i, href] of expectedLinks.entries()) {
        await Promise.all([
          page.waitForURL(server.base + app.slug + '/' + href, { waitUntil: 'domcontentloaded' }),
          calls.nth(i).click()
        ]);
        await page.getByRole('heading', { level: 1, name: /Expense reimbursement|Account access reset|New employee onboarding/i }).waitFor();
        await page.goBack({ waitUntil: 'domcontentloaded' });
      }
      await Promise.all([
        page.waitForURL(server.base + app.slug + '/SOPs/FIN-001.html#practice', { waitUntil: 'domcontentloaded' }),
        page.getByRole('link', { name: 'Practice routing a claim' }).click()
      ]);
      await page.locator('#practice').waitFor({ state: 'visible' });
      await page.goBack({ waitUntil: 'domcontentloaded' });
      await Promise.all([
        page.waitForURL(server.base + app.slug + '/Source_Pack/index.html', { waitUntil: 'domcontentloaded' }),
        page.getByRole('link', { name: 'Fictional source pack (Markdown)' }).click()
      ]);
      // SOP pages deliberately prohibit fetch(). Discover real links there,
      // and assert their cached HTTP responses via the controlled shell.
      const linkedMarkdown = await page.locator('main a[href$=".md"]').evaluateAll(links => links.map(link => link.href));
      assert.equal(linkedMarkdown.length, 6);
      for (const route of ['Source_Pack/', 'SOPs/FIN-001.html', 'SOPs/HR-003.html', 'SOPs/IT-002.html']) {
        assert.ok((await page.goto(server.base + app.slug + '/' + route))?.ok(), route);
      }
      await page.goto(server.base);
      const markdown = await page.evaluate(async urls => Promise.all(urls.map(async url => {
        const response = await fetch(url);
        return {
          url, status: response.status, type: response.headers.get('content-type'),
          bytes: Array.from(new Uint8Array(await response.arrayBuffer()))
        };
      })), linkedMarkdown);
      for (const { url, status, type, bytes } of markdown) {
        const file = new URL(url).pathname.slice(projectPath.length);
        assert.equal(status, 200, file);
        assert.match(type, /^text\/markdown/i);
        assert.equal(sha256(Buffer.from(bytes)), spec.resources[file]);
      }
      const sheet = await page.evaluate(async url => {
        const response = await fetch(url);
        return { status: response.status, signature: Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 4)) };
      }, server.base + app.slug + '/SOP_Master_Ledger.xlsx');
      assert.deepEqual(sheet, { status: 200, signature: [80, 75, 3, 4] }, 'SOP workbook must be cached offline');

    }
  }
  const publicPaths = new Set([...Object.keys(spec.resources), ...Object.keys(spec.aliases)].map(file => projectPath + file));
  assert.deepEqual(server.requests.slice(count).filter(request => publicPaths.has(request.path)), [],
    'Offline workflow fetched a known project asset instead of reading its prepared snapshot');
  server.setOffline(false);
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
  await prepare(page, server.base, true);
  assertSnapshot(await cacheInventory(page, server.base, spec), spec, server.base);
});

test('Partial staging and canonical caches from an interrupted install converge on one verified snapshot', browserTest, async t => {
  const { server, context } = await open(t);
  const page = await context.newPage();
  const expected = await snapshot(root);
  await page.goto(server.base);
  const canonical = 'aaiaw-pwa-v1:' + server.base + ':' + expected.build;
  const leftover = canonical + ':staging:abandoned-test-attempt';
  const unrelated = 'sibling-project-public-assets';
  // Model the exact on-disk state a terminated worker can leave; don't
  // assume the process executes its finally block.
  await page.evaluate(async ({ canonical, leftover, unrelated, base }) => {
    const asset = new URL('assets/site.css', base);
    const cached = await caches.open(leftover);
    const response = await fetch(asset);
    await cached.put(asset, response.clone());
    await (await caches.open(canonical)).put(asset, response);
    await (await caches.open(unrelated)).put('/sibling/', new Response('Independent cache'));
  }, { canonical, leftover, unrelated, base: server.base });
  await prepare(page, server.base, true);
  const actual = await cacheInventory(page, server.base, expected);
  assertSnapshot(actual, expected, server.base);
  assert.ok(!actual.all.includes(leftover), 'A successful activation can remove abandoned staging');
  assert.ok(actual.all.includes(unrelated), 'Unrelated cache must remain untouched');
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
  await studio.locator('#project-name').fill('PWA unsaved Studio name');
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
  const planner = await context.newPage();
  await planner.goto(server.base + appPath(7));
  await planner.locator('#add-alternative').click();
  await planner.locator('#plan-name').fill('PWA unsaved planning scenario');
  const reloads = [];
  for (const page of [studio, meeting, planner]) page.on('framenavigated', frame => {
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

  await state(home, ['failed']);
  server.release(next);
  await home.locator(ui.update).click();
  await home.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
  await state(home, ['update-waiting']);
  assertSnapshot(await cacheInventory(home, server.base, b), b, server.base);
  assert.equal(await meeting.locator('#notes').inputValue(), 'Unsaved fictional PWA regression draft');
  assert.equal(await studio.locator('#project-name').inputValue(), 'PWA unsaved Studio name');
  assert.equal(await planner.locator('#plan-name').inputValue(), 'PWA unsaved planning scenario');
  assert.deepEqual(reloads, [], 'Preparing and waiting must not reload an active tool');
  assert.equal(sha256(Buffer.from(await home.evaluate(async asset => (await fetch(asset)).arrayBuffer()
    .then(bytes => Array.from(new Uint8Array(bytes))), changed))), a.resources[changed]);

  // We have preserved the user's choice: close the pages deliberately. An
  // unrelated same-origin tab stays open and can observe the registration.
  await Promise.all([home.close(), studio.close(), meeting.close(), planner.close()]);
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
  assert.equal(await reopenedStudio.locator('#project-name').inputValue(), 'PWA fictional project');
  server.setOffline(true);
  await reopenedStudio.locator('#project-name').fill('PWA offline backup copy');
  reopenedStudio.once('dialog', dialog => dialog.accept());
  const downloading = reopenedStudio.waitForEvent('download');
  await reopenedStudio.locator('#download-backup').click();
  const backup = await downloading;
  assert.equal(backup.suggestedFilename(), 'aaiaw-project-backup.json');
  await reopenedStudio.locator('#project-name').fill('Unsaved name after backup');
  await reopenedStudio.locator('#backup-file').setInputFiles(await backup.path());
  await reopenedStudio.locator('#backup-preview').getByText(/PWA offline backup copy/).waitFor();
  reopenedStudio.once('dialog', dialog => dialog.accept());
  await reopenedStudio.locator('#restore-backup').click();
  await reopenedStudio.locator('#storage-status').getByText(/Backup restored into memory/).waitFor();
  assert.equal(await reopenedStudio.locator('#project-name').inputValue(), 'PWA offline backup copy');
  await reopenedStudio.locator('#saved-projects').getByRole('option', { name: /PWA fictional project/ }).waitFor({ state: 'attached' });
  server.setOffline(false);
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
  await evict(home, server.base, expected, target);
  const app = await context.newPage();
  server.setOffline(true);
  const count = server.requests.length;
  const offline = await app.goto(server.base + target);
  assert.notEqual(offline?.status(), 200, 'Never serve an error as a valid app document');
  assert.ok(server.requests.slice(count).some(request => request.path === projectPath + target),
    'Worker must attempt an exact-byte repair when the asset is evicted');
  assert.notEqual(await app.locator('#headline').count(), 1);
  await state(home, ['recovery-required']);
  assert.notEqual((await cacheInventory(home, server.base, expected)).files.length, Object.keys(expected.resources).length + 1);
  server.setOffline(false);
  assert.ok((await app.goto(server.base + target))?.ok(), 'Same build should repair the evicted resource');
  await app.locator('#headline').waitFor();
  assertSnapshot(await cacheInventory(home, server.base, expected), expected, server.base);
});

async function evict(page, base, expected, target) {
  const name = 'aaiaw-pwa-v1:' + base + ':' + expected.build;
  await page.evaluate(async ({ name, target, base }) => {
    const removed = target ? await (await caches.open(name)).delete(new URL(target, base)) : await caches.delete(name);
    if (!removed) throw new Error('Missing fixture cache entry');
  }, { name, target, base });
}

test('Known query navigations and slashless tool routes use the active build online and offline', browserTest, async t => {
  const { a, b, next, changedApp } = await fixture(t);
  const { server, context } = await open(t);
  const home = await context.newPage();
  await prepare(home, server.base);
  const tool = await context.newPage();
  const directory = appPath(7);
  assert.notEqual(a.resources[changedApp], b.resources[changedApp]);
  server.release(next);
  const before = server.requests.length;
  for (const offline of [false, true]) {
    server.setOffline(offline);
    for (const route of [directory + '?case=demo', directory.slice(0, -1) + '?case=demo']) {
      const response = await tool.goto(server.base + route);
      assert.ok(response?.ok(), 'Snapshotted navigation failed for ' + route);
      assert.equal(new URL(tool.url()).pathname, projectPath + directory);
      assert.equal(sha256(await response.body()), a.resources[changedApp], 'Active A received inconsistent route bytes');
    }
  }
  assert.ok(!server.requests.slice(before).some(request => request.path.startsWith(projectPath + directory.slice(0, -1))),
    'Known navigations must not fetch newer online tool routes');
  server.setOffline(false);
  const unknown = await tool.goto(server.base + 'not-in-snapshot.html?case=demo');
  assert.equal(unknown?.status(), 404);
  assert.ok(server.requests.some(request => request.path === projectPath + 'not-in-snapshot.html' && request.query === '?case=demo'));
});

test('After all active offline files are evicted, the standalone recovery page can check for B without clearing saved work', browserTest, async t => {
  const { a, b, next } = await fixture(t);
  const { server, context } = await open(t);
  const home = await context.newPage();
  await prepare(home, server.base);
  const meeting = await context.newPage();
  await meeting.goto(server.base + appPath(5));
  meeting.once('dialog', dialog => dialog.accept('Recovery fictional work'));
  await meeting.locator('#newspace').click();
  await meeting.waitForFunction(() => document.querySelector('#workspace').selectedOptions[0]?.text === 'Recovery fictional work');
  const saved = await meeting.evaluate(() => localStorage.getItem('aaiaw.meeting.v1'));
  await evict(home, server.base, a);
  server.release(next);
  server.setOffline(true);
  const recovery = await context.newPage();
  assert.equal((await recovery.goto(server.base))?.status(), 503);
  await state(home, ['recovery-required']);
  await recovery.locator('#pwa-recovery-check').waitFor();
  server.setOffline(false);
  const recover = recovery.getByRole('button', { name: 'Check for update' });
  await recover.focus();
  await recover.press('Enter');
  await recovery.locator('#pwa-recovery-status[data-state=update-waiting]').waitFor().catch(async error => {
    throw new Error('Recovery status: ' + await recovery.getByRole('status').innerText(), { cause: error });
  });
  assert.equal(await recover.evaluate(button => button === document.activeElement), true);
  assertSnapshot(await cacheInventory(recovery, server.base, b), b, server.base);
  assert.equal(await meeting.evaluate(() => localStorage.getItem('aaiaw.meeting.v1')), saved);
  await Promise.all([home.close(), meeting.close(), recovery.close()]);
  const observer = await context.newPage();
  await observer.goto(server.origin + '/sibling/');
  await observer.waitForFunction(async base => {
    const registration = await navigator.serviceWorker.getRegistration(base);
    return !!registration?.active && !registration.waiting && !registration.installing;
  }, server.base);
  const reopened = await context.newPage();
  await reopened.goto(server.base);
  await state(reopened, ['ready']);
  assert.equal(await reopened.evaluate(() => localStorage.getItem('aaiaw.meeting.v1')), saved);
});

test('Eviction from a waiting B snapshot stops its ready claim and keeps healthy A until explicit repair', browserTest, async t => {
  const { a, b, next, changed } = await fixture(t);
  const { server, context } = await open(t);
  const home = await context.newPage();
  await prepare(home, server.base);
  server.release(next);
  await home.locator(ui.update).click();
  await state(home, ['update-waiting']);
  await evict(home, server.base, b, changed);
  const statusPage = await context.newPage();
  await statusPage.goto(server.base);
  await state(statusPage, ['recovery-required']);
  assert.doesNotMatch(await statusPage.locator(ui.status).innerText(), /last verified/i);
  await home.bringToFront();
  await home.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await state(home, ['recovery-required']);
  assertSnapshot(await cacheInventory(home, server.base, a), a, server.base);
  assert.equal(sha256(Buffer.from(await home.evaluate(async asset => (await fetch(asset)).arrayBuffer()
    .then(bytes => Array.from(new Uint8Array(bytes))), changed))), a.resources[changed]);
  await statusPage.locator(ui.prepare).click();
  await state(statusPage, ['update-waiting']);
  assertSnapshot(await cacheInventory(statusPage, server.base, b), b, server.base);
  assertSnapshot(await cacheInventory(home, server.base, a), a, server.base);
});

test('A waiting build that loses a shell asset activates only through the browser and recovers without mixing versions', browserTest, async t => {
  const { a, b, next } = await fixture(t);
  const { server, context } = await open(t);
  const home = await context.newPage();
  const observer = await context.newPage();
  await observer.goto(server.origin + '/sibling/');
  await prepare(home, server.base);
  server.release(next);
  await home.locator(ui.update).click();
  await state(home, ['update-waiting']);
  const target = 'assets/pwa.js';
  await evict(home, server.base, b, target);
  server.setOffline(true);
  await home.close();
  await observer.waitForFunction(async base => {
    const reg = await navigator.serviceWorker.getRegistration(base);
    return reg?.active?.state === 'activated' && !reg.waiting && !reg.installing;
  }, server.base);
  assertSnapshot(await cacheInventory(observer, server.base, a), a, server.base);
  const recovery = await context.newPage();
  assert.equal((await recovery.goto(server.base))?.status(), 503, 'Active B cannot serve A assets');
  server.setOffline(false);
  await recovery.getByRole('button', { name: 'Check for update' }).click();
  await recovery.locator('#pwa-recovery-status[data-state=ready]').waitFor();
  assertSnapshot(await cacheInventory(recovery, server.base, b), b, server.base);
  await recovery.getByRole('link', { name: 'Open AAIAW Tools', exact: true }).click();
  await state(recovery, ['ready']);
});

test('Preparation is keyboard accessible at narrow widths in both themes and keeps the live status readable', browserTest, async t => {
  const { server, context } = await open(t);
  const page = await context.newPage();
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(server.base);
  const action = page.getByRole('button', { name: 'Prepare for offline use' });
  await action.focus();
  await action.press('Enter');
  await state(page, ['prepared', 'ready']);
  assert.equal(await action.evaluate(button => button === document.activeElement), true);
  assert.equal(await action.getAttribute('aria-disabled'), 'false');
  assert.equal(await page.locator(ui.status).getAttribute('role'), 'status');
  for (let i = 0; i < 2; i++) {
    assert.ok(await action.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.height >= 44;
    }));
    assert.ok(await page.locator(ui.status).evaluate(el => {
      function luminance(color) {
        const rgb = color.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(Number);
        return rgb.map(n => n / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
          .reduce((sum, v, j) => sum + v * [.2126, .7152, .0722][j], 0);
      }
      const probe = el.cloneNode();
      probe.removeAttribute('id');
      probe.removeAttribute('role');
      probe.hidden = true;
      el.parentElement.append(probe);
      const bg = luminance(getComputedStyle(el.closest('.aa-pwa')).backgroundColor);
      const good = ['ready', 'failed', 'recovery-required'].every(state => {
        probe.dataset.state = state;
        const fg = luminance(getComputedStyle(probe).color);
        return (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05) >= 4.5;
      });
      probe.remove();
      return good;
    }), 'Status text must meet normal text contrast');
    await page.locator('#aaiaw-theme').click();
  }
  await page.reload();
  await state(page, ['ready']);
  const update = page.getByRole('button', { name: 'Check for updates' });
  await update.focus();
  await update.press('Enter');
  await state(page, ['ready']);
  assert.equal(await update.evaluate(button => button === document.activeElement), true);
  assert.match(await page.locator(ui.status).innerText(), /ready for offline use/);
});
