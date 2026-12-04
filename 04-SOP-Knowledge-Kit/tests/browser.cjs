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
    const evidence=await page.locator('article a[href$=".md"]').all();
    assert.equal(evidence.length,count);
    for (const link of evidence) {
      const target=new URL(await link.getAttribute('href'),page.url());
      assert.ok(sources.has(target.href));
    }
  }
}));

test('SOP practice: extracted-kit flow teaches five independent routing decisions offline', async () => withPage(async (page, context) => {
  const {pathToFileURL,fileURLToPath}=require('node:url');
  const fs=require('node:fs/promises');
  const path=require('node:path');
  const kit=path.join(root,sop);
  const remoteRequests=[];
  await context.route(/^https?:\/\//,route=>{remoteRequests.push(route.request().url());return route.abort();});
  await page.setViewportSize({width:360,height:800});
  await page.goto(pathToFileURL(path.join(kit,'index.html')).href);
  await Promise.all([
    page.waitForURL('**/SOPs/FIN-001.html#practice'),
    page.getByRole('link',{name:'Practice routing a claim',exact:true}).click()
  ]);
  assert.equal(await page.locator('#practice-progress').textContent(),'Case 1 of 5');
  const assumptions=await page.locator('#practice > p').allTextContents();
  assert.match(assumptions.join(' '),/non-manager employee.*both the travel date and the filing date/);
  assert.match(assumptions.join(' '),/check the Finance announcement. I only saw the summary/);
  const group=page.getByRole('group',{name:'What should happen next?'});
  const radio=group.getByRole('radio');
  const check=page.getByRole('button',{name:'Check my answer'});
  const effect=page.locator('#practice-verdict');
  await check.press('Enter');
  assert.equal(await effect.isVisible(),false);
  assert.equal(await page.locator('.practice-explanation:visible').count(),0);
  const inputs=[
    [/€50\.00/,0,/^Correct: Send straight to Finance review/,/Finance still reviews/,false],
    [/€50\.01/,0,/^Expected route: Get manager approval first/,/above the approved cap/,false],
    [/Region B/,1,/^Correct: Get manager approval first/,/not a policy decision/,true],
    [/November 15.*November 17/,2,/^Correct: Ask Finance Operations/,/does not say which date controls/,false],
    [/claimant is a manager/,2,/^Correct: Ask Finance Operations/,/do not self-approve/,false],
  ];
  for (const [index,[facts,choice,verdict,explanation,chat]] of inputs.entries()){
    assert.equal(await page.locator('#practice-progress').textContent(),`Case ${index+1} of 5`);
    assert.match(await page.locator('#practice-facts').textContent(),facts);
    assert.equal(await effect.isVisible(),false);
    assert.equal(await group.locator('input:checked').count(),0);
    await radio.nth(choice).press('Space');
    await check.press('Enter');
    assert.match(await effect.textContent(),verdict);
    assert.equal(await effect.evaluate(el=>document.activeElement===el),true);
    assert.equal(await radio.nth(choice).isDisabled(),true);
    const visible=page.locator('.practice-explanation:visible');
    assert.equal(await visible.count(),1);
    assert.match(await visible.textContent(),explanation);
    for(const link of await visible.getByRole('link').all()){
      const target=new URL(await link.getAttribute('href'),page.url());
      assert.equal(target.protocol,'file:');
      assert.match(await fs.readFile(fileURLToPath(target),'utf8'),/fictional/i);
    }
    assert.equal(await visible.getByRole('link',{name:/SRC-04/}).count(),1);
    assert.equal(await visible.getByRole('link',{name:/SRC-03/}).count(),chat?1:0);
    await page.getByRole('button',{name:index===4?'Start again':'Next case'}).press('Enter');
    assert.equal(await page.locator('#practice-case').evaluate(el=>document.activeElement===el),true);
  }
  assert.equal(await page.locator('#practice-progress').textContent(),'Case 1 of 5');
  assert.equal(await effect.isVisible(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===window.innerWidth),true);
  assert.deepEqual(remoteRequests,[]);
}));
