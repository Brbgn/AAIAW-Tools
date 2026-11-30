/* Browser regression tests. Run with Node 22+ and Playwright installed. */
'use strict';
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const playwright = require('playwright');
const engine = process.env.BROWSER || 'chromium';
assert.ok(['chromium','firefox','webkit'].includes(engine), 'Unsupported browser engine');

const root = path.resolve(__dirname, '..');
const registry = require('../apps.json');
const excel = registry.find(a=>a.episode===3).slug;
const meeting = registry.find(a=>a.episode===5).slug;
const sop = registry.find(a=>a.episode===4).slug;
let browser, server, base;

before(async () => {
  server = http.createServer(async (req, res) => {
    try {
      let file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
      if (file !== root && !file.startsWith(root + path.sep)) {
        res.writeHead(403).end(); return;
      }
      if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
      const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.txt':'text/plain; charset=utf-8','.csv':'text/csv','.svg':'image/svg+xml','.png':'image/png'};
      res.writeHead(200, {'Content-Type': types[path.extname(file)] || 'application/octet-stream'});
      res.end(await fs.readFile(file));
    } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject); server.listen(0, '127.0.0.1', resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await playwright[engine].launch({headless:true});
});
after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});
async function withPage(callback, options = {}) {
  const context = await browser.newContext({acceptDownloads:true, ...options});
  const page = await context.newPage();
  const errors = [], external = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => {if (/^https?:/.test(r.url()) && !r.url().startsWith(base + '/')) external.push(r.url())});
  try { await callback(page, context); assert.deepEqual(errors, [], 'Browser script errors'); assert.deepEqual(external, [], 'Unexpected external network requests'); }
  finally { await context.close(); }
}
async function ready(page) {
  await page.waitForFunction(() => !document.getElementById('compareBtn').disabled);
}
async function compare(page) {
  await ready(page);
  await page.locator('#compareBtn').click();
  await page.locator('#resultsArea').waitFor({state:'visible'});
}
async function counts(page, expected) {
  for (const [i,id] of ['addedCount','removedCount','modifiedCount','cellsCount'].entries())
    assert.equal(Number(await page.locator('#'+id).textContent()), expected[i], id);
}
function csvFile(name, value) {return {name, mimeType:'text/csv', buffer:Buffer.from(value, 'utf8')}}
async function setPair(page, old, updated) {
  await page.locator('#oldFile').setInputFiles(old);
  await page.locator('#newFile').setInputFiles(updated);
}

test('Excel: embedded demo, actual workbook uploads and CSV export', async () => withPage(async page => {
  await page.goto(base+'/'+excel+'/');
  await page.locator('#demoBtn').click();
  await page.locator('#resultsArea').waitFor({state:'visible'});
  await counts(page,[6,4,8,11]);
  await setPair(page,path.join(root,excel,'Sample_Original.xlsx'),path.join(root,excel,'Sample_Updated.xlsx'));
  await compare(page);
  await counts(page,[6,4,8,11]);
  await page.locator('#search').fill('does not exist');
  const pending = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  const download = await pending;
  const csv = await fs.readFile(await download.path(),'utf8');
  assert.match(csv,/PRJ-1003/);
  assert.match(csv,/PRJ-1085/);
  assert.equal(csv.split('\r\n').length,22);
}));

test('Excel: decimal forms, leading zeros and invalid keys', async () => withPage(async page => {
  await page.goto(base+'/'+excel+'/');
  await setPair(page,csvFile('old.csv','ID,One,Half,Trailing,Code\nA,+1,.5,1.,x\nB,1,1,1,001\n001,1,1,1,x'),csvFile('new.csv','ID,One,Half,Trailing,Code\nA,1,0.5,1,x\nB,1,1,1,1\n1,1,1,1,x'));
  await compare(page);
  await counts(page,[1,1,1,1]);
  await setPair(page,csvFile('old.csv','ID,Value\nA,1\nA,2'),csvFile('new.csv','ID,Value\nA,1'));
  await ready(page);
  await page.locator('#compareBtn').click();
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('duplicate IDs'));
  assert.equal(await page.locator('#resultsArea').isVisible(),false);
}));

test('Excel: only selected sheets are parsed; oversized selected sheet is rejected', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(),'aaiaw-xlsx-'));
  const book = path.join(tmp,'lazy.xlsx');
  try {
    execFileSync('python3',['-c',[
      'import sys, zipfile',
      'ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      'rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
      'pkg="http://schemas.openxmlformats.org/package/2006/relationships"',
      'with zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED) as z:',
      ' z.writestr("xl/workbook.xml",f\'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets><sheet name="Projects" sheetId="1" r:id="rId1"/><sheet name="Oversized" sheetId="2" r:id="rId2"/></sheets></workbook>\')',
      ' z.writestr("xl/_rels/workbook.xml.rels",f\'<Relationships xmlns="{pkg}"><Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{rel}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>\')',
      ' z.writestr("xl/worksheets/sheet1.xml",f\'<worksheet xmlns="{ns}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ID</t></is></c><c r="B1" t="inlineStr"><is><t>Value</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>A</t></is></c><c r="B2"><v>1</v></c></row></sheetData></worksheet>\')',
      ' z.writestr("xl/worksheets/sheet2.xml",f\'<worksheet xmlns="{ns}"><sheetData><row r="125001"><c r="A125001"><v>2</v></c></row></sheetData></worksheet>\')'
    ].join('\n'),book]);
    await withPage(async page => {
      await page.goto(base+'/'+excel+'/');
      await setPair(page,book,book);
      await compare(page);
      await counts(page,[0,0,0,0]);
      await page.locator('#oldSheet').selectOption('Oversized');
      await page.waitForFunction(() => document.getElementById('status').textContent.includes('supported limit'));
      assert.equal(await page.locator('#compareBtn').isDisabled(),true);
      await page.locator('#oldSheet').selectOption('Projects');
      await compare(page);
      await counts(page,[0,0,0,0]);
      await page.locator('#oldFile').setInputFiles({name:'too-large.csv',mimeType:'text/csv',buffer:Buffer.alloc(26*1024*1024)});
      await page.waitForFunction(() => document.getElementById('status').textContent.includes('25 MiB safety limit'));
      assert.equal(await page.locator('#compareBtn').isDisabled(),true);
    });
  } finally {await fs.rm(tmp,{recursive:true,force:true})}
});

test('Excel: standalone HTML works offline', async () => withPage(async (page,context) => {
  // Block every HTTP(S) request before loading the local HTML. WebKit's
  // offline emulation also rejects file:// navigation when enabled first.
  await context.route(/^https?:\/\//, route => route.abort());
  await page.goto(pathToFileURL(path.join(root,excel,'index.html')).href);
  await context.setOffline(true);
  await page.locator('#demoBtn').click();
  await page.locator('#resultsArea').waitFor({state:'visible'});
  await counts(page,[6,4,8,11]);
}));

async function createWorkspace(page,name) {
  page.once('dialog', dialog => dialog.accept(name));
  await page.locator('#newspace').click();
  await page.waitForFunction(value => [...document.querySelector('#workspace').options].some(o=>o.text===value && o.selected),name);
}
async function section(page,name) {await page.locator('#nav').getByRole('button',{name,exact:true}).click()}
test('Meeting: three real example imports, search, manual amendments and backup', async () => withPage(async page => {
  await page.goto(base+'/'+meeting+'/');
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
  await page.goto(base+'/'+meeting+'/');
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

test('SOP catalog: search and unresolved FIN-001 decision routes', async () => withPage(async page => {
  await page.goto(base+'/'+sop+'/');
  assert.equal(await page.locator('.card:visible').count(),3);
  await page.locator('#query').fill('expense');
  assert.equal(await page.locator('.card:visible').count(),1);
  await page.locator('.card:visible').getByRole('link',{name:'Read example SOP'}).click();
  assert.match(await page.locator('tbody').textContent(),/Pilot start\/end date is ambiguous/);
  assert.match(await page.locator('tbody').textContent(),/Manager's own claim also qualifies/);
  assert.match(await page.locator('tbody').textContent(),/Confirm with Finance Operations/);
}));

test('Mobile layout and selected accessibility rules on public tools', async () => withPage(async page => {
  const axe = await fs.readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
  const pages = ['/', ...registry.map(a=>'/'+a.slug+'/')];
  for (const route of pages) {
    await page.goto(base+route);
    if (route.includes(meeting)) await page.locator('#demo').click();
    if (route.includes(excel)) {
      await page.locator('#demoBtn').click();
      await page.locator('#resultsArea').waitFor({state:'visible'});
    }
    await page.waitForFunction(() => document.readyState === 'complete');
    const width = await page.evaluate(() => ({viewport:document.documentElement.clientWidth, document:document.documentElement.scrollWidth}));
    assert.ok(width.document <= width.viewport+2, route+' page overflows: '+JSON.stringify(width));
    await page.evaluate(axe);
    const result = await page.evaluate(async () => window.axe.run(document, {runOnly:{type:'rule',values:['button-name','link-name','label','image-alt','html-has-lang','document-title','aria-valid-attr-value']}}));
    assert.deepEqual(result.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})), [], route+' selected accessibility checks');
  }
}, {viewport:{width:390,height:844},deviceScaleFactor:1}));

test('Registry-generated download catalog and tutorial checklist', async () => withPage(async page => {
  const apps = require('../apps.json');
  await page.goto(base+'/downloads.html');
  for(const app of apps){
    assert.equal(await page.getByRole('link',{name:'Download '+app.asset,exact:true}).count(),1);
  }
  await page.goto(base+'/tutorials.html');
  assert.equal(await page.getByRole('checkbox').count(),apps.reduce((n,a)=>n+a.tutorial.length,0));
  const first=page.getByRole('checkbox').first();
  await first.check();
  assert.equal(await first.isChecked(),true);
}, {viewport:{width:390,height:844},deviceScaleFactor:1}));

test('Legacy Excel public paths remain functional and byte-identical', async () => withPage(async page => {
  const app = registry.find(a=>a.episode===3);
  for(const legacy of app.legacyPaths){
    for(const name of ['index.html','Sample_Original.xlsx','Sample_Updated.xlsx','Sample_Difference_Report.csv','Codex_Build_Prompt.txt']){
      assert.deepEqual(await fs.readFile(path.join(root,legacy,name)),await fs.readFile(path.join(root,app.slug,name)),name);
    }
    await page.goto(base+'/'+legacy+'/');
    await page.locator('#demoBtn').click();
    await page.locator('#resultsArea').waitFor();
    await counts(page,[6,4,8,11]);
  }
}));
