'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {withPage,getBase}=require('../../development/tests/browser-harness.cjs');
const registry=require('../../development/config/apps.json');
const sop=registry.find(a=>a.episode===4).slug;
test('SOP catalog: search and unresolved FIN-001 decision routes', async () => withPage(async page => {
  await page.goto(getBase()+'/'+sop+'/');
  assert.equal(await page.locator('.card:visible').count(),3);
  await page.locator('#query').fill('expense');
  assert.equal(await page.locator('.card:visible').count(),1);
  await page.locator('.card:visible').getByRole('link',{name:'Read example SOP'}).click();
  assert.match(await page.locator('tbody').textContent(),/Pilot start\/end date is ambiguous/);
  assert.match(await page.locator('tbody').textContent(),/Manager's own claim also qualifies/);
  assert.match(await page.locator('tbody').textContent(),/Confirm with Finance Operations/);
}));
