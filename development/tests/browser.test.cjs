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

test('Live smoke sitemap accepts a Fetch Response and detects missing routes', async () => {
  const {verifySitemap}=require('../scripts/smoke.cjs');
  const base='https://example.invalid/tools/';
  const [first,second]=registry;
  const xml=apps=>'<urlset>'+apps.map(a=>'<url><loc>'+base+a.slug+'/</loc></url>').join('')+'</urlset>';
  await verifySitemap(base,registry,async url=>{
    assert.equal(url,base+'sitemap.xml');
    return new Response(xml(registry),{status:200});
  });
  await assert.rejects(verifySitemap(base,registry,async()=>new Response('',{status:404})),/Missing sitemap \(HTTP 404\)/);
  await assert.rejects(verifySitemap(base,[first,second],async()=>new Response(xml([first]))),{message:'Missing from sitemap: '+second.slug});
});

test('Live smoke waits for a successful Pages deployment of the exact main commit', async () => {
  const {waitForPages,SITE_URL}=require('../scripts/wait-for-pages.cjs');
  const sha='a'.repeat(40),newer='b'.repeat(40),repo='fixture/repo';
  const deployment={id:41,sha,ref:'main',environment:'github-pages'};
  const success={state:'success',environment_url:SITE_URL};
  const fixture=({main=sha,deployments=[deployment],statuses=[success]}={})=>{
    const called=[];
    return {called,request:async (url,options)=>{
      assert.equal(options.headers.Authorization,'Bearer fixture-token');
      assert.equal(options.redirect,'error');
      const parsed=new URL(url);
      assert.equal(parsed.origin,'https://api.github.com');
      called.push(parsed.pathname);
      if(parsed.pathname.endsWith('/main'))return Response.json({object:{sha:main}});
      if(parsed.pathname.endsWith('/deployments')){
        assert.equal(parsed.searchParams.get('sha'),sha);
        assert.equal(parsed.searchParams.get('environment'),'github-pages');
        return Response.json(deployments);
      }
      assert.equal(parsed.pathname,'/repos/fixture/repo/deployments/41/statuses');
      return Response.json(statuses);
    }};
  };
  const opts={repo,sha,token:'fixture-token',attempts:1,log:()=>{}};
  assert.equal(await waitForPages({...opts,...fixture()}),true);
  const old=fixture({main:newer});
  assert.equal(await waitForPages({...opts,...old}),false);
  assert.deepEqual(old.called,['/repos/fixture/repo/git/ref/heads/main']);
  for(const other of [
    {deployments:[]},
    {deployments:[{...deployment,sha:newer}]},
    {deployments:[{...deployment,ref:'other'}]},
    {deployments:[{...deployment,environment:'preview'}]},
    {statuses:[{...success,state:'in_progress'}]},
    {statuses:[{...success,state:'inactive'},success]},
    {statuses:[{...success,environment_url:'https://example.invalid/'}]}
  ])await assert.rejects(waitForPages({...opts,...fixture(other)}),/The live site was not tested/);
});

test('Live smoke stops without testing apps when GitHub reports a deployment lookup rate limit', async () => {
  const {waitForPages}=require('../scripts/wait-for-pages.cjs');
  for(const [status,headers] of [
    [403,{'x-ratelimit-remaining':'0'}],
    [403,{'retry-after':'120'}],
    [429,{}]
  ]){
    let requests=0;
    await assert.rejects(waitForPages({
      repo:'fixture/repo',sha:'a'.repeat(40),token:'fixture-token',
      request:async()=>{requests++;return new Response(null,{status,headers});},
      attempts:3,sleep:async()=>{assert.fail('Explicitly rate-limited lookups must not retry');}
    }),/rate limited.*The live site was not tested/);
    assert.equal(requests,1);
  }
  await assert.rejects(waitForPages({
    repo:'fixture/repo',sha:'a'.repeat(40),attempts:1,log:()=>{},
    request:async(_url,options)=>{
      assert.equal(options.headers.Authorization,undefined);
      assert.equal(options.redirect,'error');
      return new Response(null,{status:403});
    }
  }),/The live site was not tested/);
});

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
    const card=page.locator('section.tool').filter({has:page.getByRole('heading',{name:app.name,exact:true})});
    assert.equal(await card.getByRole('link',{name:'Download '+app.asset,exact:true}).count(),1);
    assert.ok((await card.locator('.tag').textContent()).includes('Online v'+app.version));
  }
  // The status page displays network-served GitHub badges; verify the generated label without loading them.
  const statusHtml=await fs.readFile(path.join(root,'status.html'),'utf8');
  assert.match(statusHtml,/<th scope="col">Online version<\/th>/);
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
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--paper').trim()),await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--aa-bg').trim()));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent),'Skip to content');
    await page.keyboard.press('Enter');
    await page.waitForURL(/#main-content$/);
  }
}, {viewport:{width:390,height:844}}));

test('Theme switches consistently on standalone pages without local storage', async () => withPage(async (page, context) => {
  const {pathToFileURL} = require('node:url');
  await context.addInitScript(() => {
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage blocked','SecurityError');}});
  });
  const pages = ['index.html','downloads.html','tutorials.html', ...registry.map(a=>a.slug+'/index.html'),
    '04-SOP-Knowledge-Kit/Source_Pack/index.html',
    ...['FIN-001','HR-003','IT-002'].map(id=>'04-SOP-Knowledge-Kit/SOPs/'+id+'.html'),
    'development/templates/application-starter/index.html','aaiaw-core/demo/template.html'];
  let position;
  for (const file of pages) {
    await page.goto(pathToFileURL(path.join(root,file)).href);
    const toggle=page.locator('#aaiaw-theme');
    assert.equal(await toggle.count(),1,file);
    assert.equal(await toggle.textContent(),'Switch to light theme',file);
    assert.equal(await page.locator('.aa-brand svg').count(),1,file);
    const box=await toggle.boundingBox();
    assert.ok(box && box.width>100 && box.height>=44,file);
    const current={right:Math.round(box.x+box.width),top:Math.round(box.y)};
    if(position)assert.deepEqual(current,position,file);
    position=current;
    await toggle.focus();
    await page.keyboard.press('Space');
    assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),'light',file);
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(246, 247, 244)',file);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'aaiaw-theme',file);
    await toggle.click();
    assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),'dark',file);
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(10, 25, 45)',file);
  }
}, {viewport:{width:390,height:844},colorScheme:'dark'}));

test('Theme follows the system until explicitly chosen, then persists across hosted pages', async () => withPage(async page => {
  await page.goto(getBase()+'/');
  const html=page.locator('html');
  assert.equal(await html.getAttribute('data-aaiaw-theme'),'light');
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(()=>document.documentElement.dataset.aaiawTheme==='dark');
  await page.getByRole('button',{name:'Switch to light theme'}).click();
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),['aaiaw.appearance.v1']);
  await page.getByRole('link',{name:'Downloads',exact:true}).click();
  await page.waitForURL(/downloads\.html$/);
  assert.equal(await html.getAttribute('data-aaiaw-theme'),'light');
  await page.reload();
  assert.equal(await html.getAttribute('data-aaiaw-theme'),'light');
}, {colorScheme:'light'}));

test('Theme preference leaves Meeting Tracker workspace data untouched and prints legibly', async () => withPage(async page => {
  await page.goto(getBase()+'/05-Meeting-Intelligence-Tracker/');
  await page.getByRole('button',{name:'Try demo',exact:true}).click();
  const stored = await page.evaluate(()=>localStorage.getItem('aaiaw.meeting.v1'));
  assert.ok(stored);
  await page.locator('#aaiaw-theme').click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('aaiaw.meeting.v1')),stored);
  await page.goto(getBase()+'/07-Can-We-Cover-It/');
  await page.getByRole('button',{name:'Switch to dark theme'}).click();
  assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),'dark');
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('#aaiaw-theme').isVisible(),false);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await page.locator('#brief').isVisible(),true);
}, {colorScheme:'dark'}));

test('Shared typesetting: numbered section prefixes inherit the heading and form values stay readable', async () => withPage(async page => {
  const size = locator => locator.evaluate(el => getComputedStyle(el).fontSize);
  const routes = new Map(registry.map(app => [app.episode, getBase()+'/'+app.slug+'/']));
  for (const width of [360, 1440]) {
    await page.setViewportSize({width,height:900});
    for (const episode of [7, 8]) {
      await page.goto(routes.get(episode));
      for (const theme of ['dark','light']) {
        await page.emulateMedia({colorScheme:theme});
        await page.locator('html[data-aaiaw-theme="'+theme+'"]').waitFor({state:'attached'});
        const markers = await page.locator('h2 > .aa-step-number').evaluateAll(nodes => nodes.map(el => {
          const vars = node => {const css=getComputedStyle(node); return [css.fontFamily, css.fontSize, css.fontWeight, css.lineHeight];};
          return [vars(el), vars(el.parentElement), /^\s/.test(el.nextSibling?.textContent ?? '')];
        }));
        assert.equal(markers.length,3);
        for (const [prefix,heading,spaced] of markers) {
          assert.deepEqual(prefix,heading);
          assert.equal(spaced,true,'number and heading need a real word separator');
        }
        assert.equal(await size(page.locator(episode===7?'#b-0-label':'#opening')), '16px');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);
      }
    }
  }
  await page.goto(routes.get(3));
  assert.equal(await size(page.locator('#search')),'16px');
  await page.goto(routes.get(5));
  assert.equal(await size(page.locator('#workspace')),'16px');
  await page.goto(routes.get(6));
  assert.equal(await size(page.locator('#workflow-json')),'16px');
  assert.match(await page.locator('#workflow-json').evaluate(el=>getComputedStyle(el).fontFamily),/monospace/);
  const fileTypography=await page.locator('#source-file').evaluate(el=>{
    const input=getComputedStyle(el),button=getComputedStyle(el,'::file-selector-button');
    return [input.fontSize,button.fontSize,input.fontFamily,button.fontFamily];
  });
  assert.equal(fileTypography[0],'16px');
  if (fileTypography[1]) {
    assert.equal(fileTypography[0],fileTypography[1]);
    assert.equal(fileTypography[2],fileTypography[3]);
  }
  await page.goto(routes.get(8));
  await page.locator('#load-example').click();
  assert.equal(await size(page.locator('#due-1')),'16px');
  assert.equal(await size(page.locator('#brief')),'16px');
  assert.equal(await size(page.locator('.result-card h3').first()),'18px');
  assert.equal(await page.getByRole('heading',{name:'02 Add known deadlines',exact:true}).count(),1);
}));
