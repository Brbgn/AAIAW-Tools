'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { root, withPage, getBase } = require('../../tests/browser-harness.cjs');
const version = require('../package.json').version;

async function verify(page) {
  await page.locator('#version').waitFor();
  await page.waitForFunction((v) => document.getElementById('version').textContent === v, version);
  const button = page.getByRole('button', { name: 'Run foundation check' });
  await button.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('status').getByText('Foundation check passed. No business data was processed.').waitFor();
  assert.ok(await button.isEnabled());
  const width = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth
  }));
  assert.ok(width.document <= width.viewport + 2, 'Foundation preview overflows viewport');
}
test('Core foundation: hosted build, keyboard and narrow viewport', () => withPage(async page => {
  await page.goto(getBase() + '/aaiaw-core/.build/index.html');
  await verify(page);
}, { viewport: { width: 390, height: 844 } }));
test('Core foundation: standalone file with network disabled', () => withPage(async (page, context) => {
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root, 'aaiaw-core/.build/index.html')).href);
  await verify(page);
}));
