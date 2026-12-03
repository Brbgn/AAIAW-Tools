/* Shared browser tests and episode suite entrypoint. */
'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs/promises');
const path=require('node:path');
const {root,withPage,getBase}=require('./browser-harness.cjs');
const {steps}=require('../scripts/demo.cjs');
const registry=require('../config/apps.json');
for(const app of registry)require(path.join(root,app.slug,'tests/browser.cjs'));

test('Mobile layout and selected accessibility rules on public tools', async () => withPage(async page => {
  const axe = await fs.readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
  const pages = ['/', ...registry.map(a=>'/'+a.slug+'/')];
  for (const route of pages) {
    await page.goto(getBase()+route);
    const app = registry.find(a=>route==='/'+a.slug+'/');
    if(app)await steps(page,app.demo);
    await page.waitForFunction(() => document.readyState === 'complete');
    const width = await page.evaluate(() => ({viewport:document.documentElement.clientWidth, document:document.documentElement.scrollWidth}));
    assert.ok(width.document <= width.viewport+2, route+' page overflows: '+JSON.stringify(width));
    await page.evaluate(axe);
    const result = await page.evaluate(async () => window.axe.run(document, {runOnly:{type:'rule',values:['button-name','link-name','label','image-alt','html-has-lang','document-title','aria-valid-attr-value']}}));
    assert.deepEqual(result.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})), [], route+' selected accessibility checks');
  }
}, {viewport:{width:390,height:844},deviceScaleFactor:1}));

test('Registry-generated download catalog and tutorial checklist', async () => withPage(async page => {
  const apps = require('../config/apps.json');
  await page.goto(getBase()+'/downloads.html');
  assert.equal(await page.getByText('Downloads come from the latest published release. The online tools may have newer fixes, and downloaded files do not update automatically.',{exact:true}).count(),1);
  for(const app of apps){
    assert.equal(await page.getByRole('link',{name:'Download '+app.asset,exact:true}).count(),1);
  }
  await page.goto(getBase()+'/tutorials.html');
  assert.equal(await page.getByRole('checkbox').count(),apps.reduce((n,a)=>n+a.tutorial.length,0));
  const first=page.getByRole('checkbox').first();
  await first.check();
  assert.equal(await first.isChecked(),true);
}, {viewport:{width:390,height:844},deviceScaleFactor:1}));

test('Catalog action links name the destination tool and retain their URLs', async () => withPage(async page => {
  const links = [
    ['/', [['Open tool', 'tool'], ['Guide and examples', 'guide'], ['Download', 'asset']]],
    ['/downloads.html', [['Open online', 'tool'], ['Instructions', 'guide']]],
    ['/tutorials.html', [['Open the tool', 'tool'], ['Full guide', 'guide']]],
  ];
  const repo = 'https://github.com/Brbgn/AAIAW-Tools/';
  for (const [route, actions] of links) {
    await page.goto(getBase() + route);
    for (const app of registry) {
      const expected = {tool: app.slug + (route === '/' ? '/index.html' : '/'), guide: repo + 'blob/main/' + app.guide,
                        asset: repo + 'releases/latest/download/' + app.asset};
      for (const [label, target] of actions) {
        const link = page.getByRole('link', {name: label + ': ' + app.name, exact: true});
        assert.equal(await link.count(), 1);
        assert.equal((await link.textContent()).trim(), label);
        assert.equal(await link.getAttribute('href'), expected[target]);
      }
    }
  }
}));

test('Complete collection homepage opens each tool from a local file', async () => withPage(async (page, context) => {
  const {pathToFileURL} = require('node:url');
  const path = require('node:path');
  const catalog = pathToFileURL(path.join(root, 'index.html')).href;
  await context.route(/^https?:\/\//, route => route.abort());
  for (const app of registry) {
    await page.goto(catalog);
    await page.getByRole('link', {name: 'Open tool: ' + app.name, exact: true}).click();
    assert.equal(page.url(), new URL(app.slug + '/index.html', catalog).href);
    await page.waitForFunction(() => document.readyState === 'complete' && document.title.trim().length > 0);
    assert.ok(await page.title(), 'Expected an app document, not a local directory listing');
  }
}));

// Positive control: prove the privacy guard actually rejects outbound traffic.
test('Privacy guard blocks and detects external requests', async () => {
  await assert.rejects(withPage(async page => {
    await page.goto(getBase()+'/');
    await page.evaluate(async () => {
      try { await fetch('https://example.invalid/privacy-test'); } catch {}
    });
  }), /Unexpected external network requests/);
});

test('Homepage shows the featured tool first without omitting newer episodes', async () => withPage(async page => {
  const featured = registry.find(a => a.homepage_featured);
  if (!featured) return;
  await page.goto(getBase()+'/');
  const links = page.getByRole('link',{name:/^Open tool:/});
  assert.equal(await links.count(),registry.length);
  assert.equal(await links.first().getAttribute('aria-label'),'Open tool: '+featured.name);
}));

test('Catalog has a consistent local masthead and keyboard path offline', async () => withPage(async page => {
  const {pathToFileURL} = require('node:url');
  for (const [file, current] of [['index.html','All tools'],['downloads.html','Downloads'],['tutorials.html','Tutorials']]) {
    await page.goto(pathToFileURL(path.join(root,file)).href);
    const nav = page.getByRole('navigation',{name:'Site',exact:true});
    const active = nav.locator('[aria-current="page"]');
    assert.equal(await active.textContent(),current);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--paper').trim()),'#f7f6f1');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent),'Skip to content');
    await page.keyboard.press('Enter');
    await page.waitForURL(/#main-content$/);
  }
}, {viewport:{width:390,height:844}}));
