'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {root,withPage,getBase}=require('../../development/tests/browser-harness.cjs');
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

test('SOP evidence: catalog and example pages link to all six bundled sources offline', async () => withPage(async (page,context) => {
  const {pathToFileURL,fileURLToPath}=require('node:url');
  const fs=require('node:fs/promises');
  const path=require('node:path');
  const kit=path.join(root,sop);
  // Block network requests without preventing WebKit's local file navigation.
  await context.route(/^https?:\/\//,route=>route.abort());
  await page.goto(pathToFileURL(path.join(kit,'index.html')).href);
  const sourcePack=page.getByRole('link',{name:'Fictional source pack (Markdown)',exact:true});
  assert.equal(await sourcePack.count(),1);
  await Promise.all([page.waitForURL('**/Source_Pack/index.html'), sourcePack.click()]);
  await page.getByRole('heading',{name:'Fictional source pack',exact:true}).waitFor();
  const links=await page.locator('main a[href$=".md"]').all();
  const sources=new Set();
  for (const link of links) {
    const target=new URL(await link.getAttribute('href'),page.url());
    assert.equal(target.protocol,'file:');
    assert.match(await fs.readFile(fileURLToPath(target),'utf8'),/fictional/i);
    sources.add(target.href);
  }
  assert.equal(sources.size,6);

  for (const [example,count] of [['FIN-001',4],['IT-002',1],['HR-003',1]]) {
    await page.goto(pathToFileURL(path.join(kit,'SOPs',example+'.html')).href);
    const evidence=await page.locator('a[href$=".md"]').all();
    assert.equal(evidence.length,count);
    for (const link of evidence) {
      const target=new URL(await link.getAttribute('href'),page.url());
      assert.ok(sources.has(target.href));
    }
  }
}));
