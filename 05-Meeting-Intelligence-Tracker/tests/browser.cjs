'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {root,withPage,getBase}=require('../../development/tests/browser-harness.cjs');
const registry=require('../../development/config/apps.json');
const fs=require('node:fs/promises');
const path=require('node:path');
const meeting=registry.find(a=>a.episode===5).slug;
async function createWorkspace(page,name) {
  page.once('dialog', dialog => dialog.accept(name));
  await page.locator('#newspace').click();
  await page.waitForFunction(value => [...document.querySelector('#workspace').options].some(o=>o.text===value && o.selected),name);
}
async function section(page,name) {await page.locator('#nav').getByRole('button',{name,exact:true}).click()}
test('Meeting: three real example imports, search, manual amendments and backup', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Regression test');
  const dates = ['2026-11-27','2026-12-04','2026-12-07'];
  for (let i=0;i<3;i++) {
    await section(page,'New meeting');
    const prefix=String(i+1).padStart(2,'0');
    await page.locator('#date').fill(dates[i]);
    await page.locator('#notes').fill(await fs.readFile(path.join(root,meeting,'examples',prefix+'-meeting-transcript.txt'),'utf8'));
    await page.locator('#response').fill(await fs.readFile(path.join(root,meeting,'examples',prefix+'-ai-response.json'),'utf8'));
    await page.locator('#import').click();
    await page.locator('#apply').waitFor();
    for (const select of await page.locator('[data-choice]').all()) await select.selectOption('Accept');
    await page.locator('#apply').click();
    await page.getByText('Meeting recorded. Approved changes applied.',{exact:true}).waitFor();
  }
  await section(page,'Tracker');
  assert.equal(await page.locator('tbody tr:visible').count(),4);
  await page.locator('#search').fill('repeat contact');
  assert.equal(await page.locator('tbody tr:visible').count(),1);
  assert.equal(await page.locator('#search').evaluate(el=>el===document.activeElement),true);
  await page.locator('tbody tr:visible button').click();
  await page.locator('#recorddialog').waitFor();
  await page.locator('#recordowner').fill('New manual owner');
  await page.locator('#recordform button[type=submit]').click();
  assert.match(await page.locator('tbody tr:visible').textContent(),/New manual owner/);
  const pending=page.waitForEvent('download');
  await page.locator('#csv').click();
  const report=await fs.readFile(await (await pending).path(),'utf8');
  assert.match(report,/Manual amendment \(see change history for previous evidence\)/);
  await section(page,'History');
  assert.match(await page.locator('#view').textContent(),/Previous:.*Maria: The repeat contact analysis is complete/);
  await section(page,'Data');
  const backupPending=page.waitForEvent('download');
  await page.locator('#backup').click();
  const backup=JSON.parse(await fs.readFile(await (await backupPending).path(),'utf8'));
  assert.equal(backup.spaces[0].items.find(x=>x.id==='A-001').owner,'New manual owner');
  await page.reload();
  await section(page,'Tracker');
  assert.match(await page.locator('tbody').textContent(),/New manual owner/);
}));

test('Meeting: cancel workspace switch and keep an unsaved draft', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'First');
  const first=await page.locator('#workspace').inputValue();
  await createWorkspace(page,'Second');
  await section(page,'New meeting');
  await page.locator('#notes').fill('Unsaved fictional notes');
  const second=await page.locator('#workspace').inputValue();
  page.once('dialog', dialog=>dialog.dismiss());
  await page.locator('#workspace').selectOption(first);
  assert.equal(await page.locator('#workspace').inputValue(),second);
  assert.equal(await page.locator('#notes').inputValue(),'Unsaved fictional notes');
  page.once('dialog', dialog=>dialog.accept());
  await page.locator('#workspace').selectOption(first);
  assert.equal(await page.locator('#workspace').inputValue(),first);
  assert.equal(await page.locator('#notes').inputValue(),'');
}));

test('Meeting: keyboard keeps its place when changing sections', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await page.locator('#demo').click();
  const nav=page.locator('#nav');
  const current=nav.getByRole('button',{name:'New meeting',exact:true});
  await nav.getByRole('button',{name:'Dashboard',exact:true}).focus();
  await page.keyboard.press('Tab');
  assert.equal(await current.evaluate(el=>document.activeElement===el),true);
  await page.keyboard.press('Enter');
  assert.equal(await current.getAttribute('aria-pressed'),'true');
  assert.equal(await current.evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.locator('#notes').isVisible(),true);
  await page.keyboard.press('Tab');
  const next=nav.getByRole('button',{name:'Review',exact:true});
  assert.equal(await next.evaluate(el=>document.activeElement===el),true);
}));
