'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {root,withPage,getBase}=require('../../development/tests/browser-harness.cjs');
const registry=require('../../development/config/apps.json');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const excel=registry.find(a=>a.episode===3).slug;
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
  await page.goto(getBase()+'/'+excel+'/');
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
  await page.goto(getBase()+'/'+excel+'/');
  await setPair(page,csvFile('old.csv','ID,One,Half,Trailing,Code\nA,+1,.5,1.,x\nB,1,1,1,001\n001,1,1,1,x'),csvFile('new.csv','ID,One,Half,Trailing,Code\nA,1,0.5,1,x\nB,1,1,1,1\n1,1,1,1,x'));
  await compare(page);
  await counts(page,[1,1,1,1]);
  await setPair(page,csvFile('old.csv','ID,Value\nA,1\nA,2'),csvFile('new.csv','ID,Value\nA,1'));
  await ready(page);
  await page.locator('#compareBtn').click();
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('duplicate IDs'));
  assert.equal(await page.locator('#resultsArea').isVisible(),false);
}));

test('Excel: opt-in decimal commas by file and column, without changing report values or IDs', async () => withPage(async page => {
  await page.goto(getBase()+'/'+excel+'/');
  const original=csvFile('original.csv','ID;Amount;Note\nA;1,20;x\nB;1.234,50;x\nC;-2,30;x\nD;1,20;1,20\nE;1.234;x\nF;12.34,50;x\nG;12345678901234567890,0001;x\nH;1.234,50;x\n01,0;1,20;x');
  const updated=csvFile('updated.csv','ID,amount,Note\nA,1.2,x\nB,1234.5,x\nC,-2.31,x\nD,1.2,"1,2"\nE,1234,x\nF,1234.5,x\nG,12345678901234567890.0002,x\nH,"1.234,5",x\n"1,0",1.2,x');
  await setPair(page,original,updated);
  await compare(page);
  await counts(page,[1,1,8,9]);
  await page.getByText('CSV number formats', {exact:true}).click();
  const old=page.getByRole('group',{name:'Original CSV'});
  const next=page.getByRole('group',{name:'Updated CSV'});
  assert.equal(await old.getByRole('checkbox',{name:'ID',exact:true}).count(),0);
  await old.getByRole('checkbox',{name:'Amount',exact:true}).check();
  assert.equal(await next.getByRole('checkbox',{name:'amount',exact:true}).isChecked(),false);
  assert.equal(await page.locator('#resultsArea').isVisible(),false);
  await compare(page);
  await counts(page,[1,1,6,6]);
  const pending=page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  const csv=await fs.readFile(await (await pending).path(),'utf8');
  assert.match(csv,/"changed","D","Note","1,20","1,2"/);
  assert.match(csv,/"changed","G","amount","12345678901234567890,0001","12345678901234567890.0002"/);
  assert.match(csv,/"removed","01,0"/);
  assert.match(csv,/"added","1,0"/);
  await next.getByRole('checkbox',{name:'amount',exact:true}).check();
  await compare(page);
  assert.equal(await page.locator('#rowsBody').getByRole('cell',{name:'H',exact:true}).count(),0);
  await page.locator('#keyField').selectOption('Amount');
  assert.equal(await old.getByRole('checkbox',{name:'Amount',exact:true}).count(),0);
  await page.locator('#keyField').selectOption('ID');
  assert.equal(await old.getByRole('checkbox',{name:'Amount',exact:true}).isChecked(),false);
  await old.getByRole('checkbox',{name:'Amount',exact:true}).check();
  await page.locator('#newFile').setInputFiles(updated);
  await compare(page);
  await counts(page,[1,1,8,9]);
  assert.equal(await page.locator('#csvFormats').getAttribute('open'),null);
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
      await page.goto(getBase()+'/'+excel+'/');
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

test('Excel: workbook XML budget includes metadata and prior entries', async () => withPage(async page => {
  await page.goto(getBase()+'/'+excel+'/');
  const result = await page.evaluate(async () => {
    // Use ordinary tiny entries so the budget accounting doesn't need a large workbook.
    const zip = new JSZip();
    zip.file('metadata.xml', '<m/>');
    zip.file('shared.xml', '<s/>');
    zip.file('sheet.xml', '<r/>');
    const budget = {used:MAX_XML_BYTES-8};
    await readBoundedXml(zip.file('metadata.xml'),budget);
    await readBoundedXml(zip.file('shared.xml'),budget);
    try {
      await readBoundedXml(zip.file('sheet.xml'),budget);
      return false;
    } catch (error) {
      return error.message.includes('Combined workbook XML');
    }
  });
  assert.equal(result,true);
}));

test('Excel: CSV column limit reports a clear import error', async () => withPage(async page => {
  await page.goto(getBase()+'/'+excel+'/');
  const headers = width => ['ID', ...Array.from({length:width-1}, (_,i) => 'Field '+(i+1))].join(',');
  await page.locator('#oldFile').setInputFiles(csvFile('supported.csv', headers(201)));
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Select the other file'));
  await page.locator('#oldFile').setInputFiles(csvFile('too-wide.csv', headers(202)));
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('201 column limit'));
  assert.equal(await page.locator('#compareBtn').isDisabled(),true);
}));

test('Excel: standalone HTML works offline', async () => withPage(async (page,context) => {
  // Block every HTTP(S) request before loading the local HTML. WebKit's
  // offline emulation also rejects file:// navigation when enabled first.
  await context.route(/^https?:\/\//, route => route.abort());
  await page.goto(pathToFileURL(path.join(root,excel,'index.html')).href);
  await context.setOffline(true);
  await page.locator('#demoBtn').click();
  await page.locator('#resultsArea').waitFor({state:'visible'});
  await counts(page,[6,4,8,11]);
  await setPair(page,path.join(root,excel,'Sample_Original.xlsx'),path.join(root,excel,'Sample_Updated.xlsx'));
  await compare(page);
  await counts(page,[6,4,8,11]);
  assert.equal(await page.locator('#csvFormats').isVisible(),false);
  await page.locator('#newFile').setInputFiles(csvFile('offline.csv','Record ID;Budget;Actual\nPRJ-1001;2.500,00;750,0'));
  await compare(page);
  assert.equal(await page.locator('#cellsCount').textContent(),'2');
  await page.getByText('CSV number formats',{exact:true}).click();
  assert.equal(await page.getByRole('group',{name:'Original CSV'}).count(),0);
  const updated=page.getByRole('group',{name:'Updated CSV'});
  await updated.getByRole('checkbox',{name:'Budget',exact:true}).check();
  await updated.getByRole('checkbox',{name:'Actual',exact:true}).check();
  await compare(page);
  assert.equal(await page.locator('#cellsCount').textContent(),'0');
}));

test('Excel: canonical episode path and sample resources', async () => withPage(async page => {
  const app = registry.find(a=>a.episode===3);
  assert.equal(app.slug,'03-Excel-Difference-Detective');
  for(const name of ['index.html','Sample_Original.xlsx','Sample_Updated.xlsx','Sample_Difference_Report.csv','Codex_Build_Prompt.txt']){
    assert.ok((await fs.stat(path.join(root,app.slug,name))).isFile(),name);
  }
  await page.goto(getBase()+'/'+app.slug+'/');
  await page.locator('#demoBtn').click();
  await page.locator('#resultsArea').waitFor();
  await counts(page,[6,4,8,11]);
}));
