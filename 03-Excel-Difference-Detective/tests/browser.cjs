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

const encodeCSV=rows=>rows.map(row=>row.map(cell=>'"'+String(cell).replace(/"/g,'""')+'"').join(',')).join('\n');
async function usePairKey(page,first,second){
  const firstKey=page.locator('#keyField'),toggle=page.locator('#useSecondKey');
  await page.waitForFunction(()=>!document.getElementById('keyField').disabled);
  await firstKey.selectOption(first);
  await toggle.check();
  await page.locator('#secondKeyField').selectOption(second);
}

test('Excel: offline two-column keys preserve exact strings, handle reordered data and export reversible tuples',()=>withPage(async(page,context)=>{
  await context.route(/^https?:\/\//,route=>route.abort());
  await page.goto(pathToFileURL(path.join(root,excel,'index.html')).href);
  await context.setOffline(true);
  const oldRows=[['K','Jan',10],['K','Feb',20],['A|B','C',1],['A','B|C',2],['001','Dec',3],['1','Dec',4],
    ['a','Dec',5],['A','Dec',6],['X Y','Dec',7],['X  Y','Dec',8],['=reference','north,\n"Q"',30],['Shift','Jan',40]];
  const newRows=oldRows.map(([id,month,amount])=>[month==='Jan'&&id==='Shift'?'Feb':month,
    ['K','A|B','=reference','X Y','X  Y'].includes(id)&&month!=='Feb'?amount+1:amount,id]).reverse();
  await setPair(page,csvFile('old.csv',encodeCSV([['Employee ID','Month','Amount'],...oldRows])),
    csvFile('new.csv',encodeCSV([[' month ','AMOUNT','EMPLOYEE  ID'],...newRows])));
  await ready(page);
  assert.equal(await page.locator('#useSecondKey').isChecked(),false);
  assert.equal(await page.locator('#secondKeyField').isVisible(),false);
  await usePairKey(page,'Employee ID','Month');
  await compare(page);
  await counts(page,[1,1,5,5]);
  await page.locator('#details').getByText(/Unchanged across compared fields: 6/).waitFor();
  await page.locator('#details').getByText(/Matched on “Employee ID” \+ “Month”/).waitFor();
  assert.equal(await page.getByLabel('First ID column',{exact:true}).inputValue(),'Employee ID');
  const spaced=await page.locator('#rowsBody tr').evaluateAll(rows=>rows
    .map(row=>row.querySelector('.key-part-value')).filter(node=>node?.textContent?.startsWith('X'))
    .map(node=>({text:node.innerText,whiteSpace:getComputedStyle(node).whiteSpace})));
  assert.deepEqual(spaced.sort((a,b)=>a.text.length-b.text.length),[
    {text:'X Y',whiteSpace:'pre-wrap'},{text:'X  Y',whiteSpace:'pre-wrap'}
  ]);
  await page.locator('#search').fill('north');

  assert.equal(await page.locator('#rowsBody tr').count(),1);
  assert.match(await page.locator('#rowsBody tr').textContent(),/Employee ID: =referenceMonth: north/);

  const downloaded=page.waitForEvent('download');await page.locator('#exportBtn').click();
  const file=await downloaded;
  const rows=JSON.parse(execFileSync('python3',['-c',
    'import csv,json,sys; print(json.dumps(list(csv.reader(open(sys.argv[1],encoding="utf-8-sig",newline="")))))',
    await file.path()],{encoding:'utf8'}));
  assert.deepEqual(rows[0],['Type','Record ID','Field','Original value','Updated value']);
  assert.deepEqual(JSON.parse(rows[1][4]),['Employee ID','Month']);
  const report=rows.slice(2).map(([type,key,field,before,after])=>[type,JSON.parse(key),field,before,after]);
  const changed=Object.fromEntries(report.filter(row=>row[0]==='changed').map(row=>[JSON.stringify(row[1]),row.slice(2)]));
  assert.deepEqual(changed,{
    [JSON.stringify(['=reference','north,\n"Q"'])]:['AMOUNT','30','31'],
    [JSON.stringify(['A|B','C'])]:['AMOUNT','1','2'],
    [JSON.stringify(['K','Jan'])]:['AMOUNT','10','11'],
    [JSON.stringify(['X Y','Dec'])]:['AMOUNT','7','8'],
    [JSON.stringify(['X  Y','Dec'])]:['AMOUNT','8','9']
  });

  const rawIds=[['001','Jan',10],['1','Jan',20]], flipped=[['1','Jan',21],['001','Jan',10]];
  await setPair(page,csvFile('raw.csv',encodeCSV([['ID','Month','Amount'],...rawIds])),
    csvFile('raw-new.csv',encodeCSV([['ID','Month','Amount'],...flipped])));
  await usePairKey(page,'ID','Month');
  await compare(page);
  await counts(page,[0,0,1,1]);
  await page.locator('#rowsBody').getByText('ID: 1',{exact:true}).waitFor();
},{viewport:{width:360,height:800}}));

test('Excel: two-column matching flags blanks and duplicate pairs, not duplicate individual values',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+excel+'/');
  const valid='ID,Period,Amount\nA,Jan,1\nA,Feb,2\nB,Jan,3';
  const next=csvFile('updated.csv',valid);
  await setPair(page,csvFile('original.csv',valid),next);
  await usePairKey(page,'ID','Period');
  await compare(page);
  await counts(page,[0,0,0,0]);
  for(const [text,expected] of [
    ['ID,Period,Amount\nA,Jan,1\nA,Jan,2',/duplicate two-column key.*rows 2 and 3/],
    ['ID,Period,Amount\nA,   ,1',/row 2.*blank or unavailable.*Period/],
    ['ID,Period,Amount\n,Jan,1',/row 2.*blank or unavailable.*ID/]
  ]){
    await page.locator('#oldFile').setInputFiles(csvFile('bad.csv',text));
    await usePairKey(page,'ID','Period');
    await page.locator('#compareBtn').click();
    await page.locator('#status').getByText(expected).waitFor();
    assert.equal(await page.locator('#resultsArea').isVisible(),false);
  }
  const keyOnly=csvFile('keys.csv','ID,Period\nA,Jan\nA,Feb');
  await setPair(page,keyOnly,keyOnly);
  await usePairKey(page,'ID','Period');
  await compare(page);
  await counts(page,[0,0,0,0]);
  await page.locator('#details').getByText(/Unchanged across compared fields: 0.*Unverified matching records: 2/).waitFor();
  assert.equal(await page.locator('#rowsBody tr').count(),2);
}));

test('Excel: two-column options prevent stale exports, comparisons and numeric settings',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+excel+'/');
  const sample=csvFile('keys.csv','ID,Period,Amount\nA,01,100');
  await setPair(page,sample,sample);await compare(page);
  await page.getByText('CSV number formats',{exact:true}).click();
  const original=page.getByRole('group',{name:'Original CSV'});
  await original.getByRole('checkbox',{name:'Period',exact:true}).check();
  await original.getByRole('checkbox',{name:'Amount',exact:true}).check();
  await page.locator('#useSecondKey').check();
  assert.equal(await page.locator('#compareBtn').isDisabled(),true);
  assert.equal(await page.locator('#exportBtn').isVisible(),false);
  assert.deepEqual(await page.locator('#secondKeyField option').evaluateAll(options=>options.map(x=>x.value)),['','Period','Amount']);
  await page.locator('#secondKeyField').selectOption('Period');
  assert.equal(await original.getByRole('checkbox',{name:'Period',exact:true}).count(),0);
  assert.equal(await original.getByRole('checkbox',{name:'Amount',exact:true}).isChecked(),true);
  await compare(page);
  await page.locator('#keyField').selectOption('Period');
  assert.equal(await page.locator('#secondKeyField').inputValue(),'');
  assert.equal(await page.locator('#compareBtn').isDisabled(),true);
  await page.locator('#keyField').selectOption('ID');
  await page.locator('#useSecondKey').uncheck();
  assert.equal(await original.getByRole('checkbox',{name:'Period',exact:true}).isChecked(),false);
  await usePairKey(page,'ID','Period');
  await compare(page);
  await page.locator('#newFile').setInputFiles(csvFile('keys.csv','ID\nA'));
  await page.locator('#status').getByText(/need two matching columns/).waitFor();
  assert.equal(await page.locator('#useSecondKey').isChecked(),true);
  assert.equal(await page.locator('#compareBtn').isDisabled(),true);
  assert.equal(await page.locator('#exportBtn').isVisible(),false);
  await page.locator('#useSecondKey').uncheck();
  await compare(page);
  await page.locator('#demoBtn').click();
  assert.equal(await page.locator('#useSecondKey').isChecked(),false);
  await counts(page,[6,4,8,11]);
  await page.locator('#details').getByText(/Unchanged across compared fields: 63/).waitFor();
}));

test('Excel: two-column XLSX keys reject errors and unavailable formulas without interpreting display zeros',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+excel+'/');
  const book=async mode=>({
    name:'keys.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(await page.evaluate(async mode=>{
      const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
      const zip=new JSZip();
      zip.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Projects" r:id="r1"/></sheets></workbook>');
      zip.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
      zip.file('xl/styles.xml','<styleSheet xmlns="'+ns+'"><numFmts count="1"><numFmt numFmtId="164" formatCode="000"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>');
      const text=(ref,value)=>'<c r="'+ref+'" t="inlineStr"><is><t>'+value+'</t></is></c>';
      const error='<c r="B2" t="e"><f>NA()</f><v>#N/A</v></c>';
      const unavailable='<c r="B2"><f>1+1</f></c>';
      zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+ns+'"><sheetData>'+
        '<row r="1">'+text('A1','ID')+text('B1','Period')+text('C1','Amount')+'</row>'+
        '<row r="2">'+text('A2','001')+(mode==='error'?error:mode==='formula'?unavailable:text('B2','#N/A'))+'<c r="C2"><v>10</v></c></row>'+
        '<row r="3"><c r="A3" s="1"><v>1</v></c>'+text('B3','#N/A')+'<c r="C3"><v>20</v></c></row></sheetData></worksheet>');
      return Array.from(await zip.generateAsync({type:'uint8array'}));
    },mode))
  });
  const next=csvFile('next.csv','ID,Period,Amount\n1,#N/A,21\n001,#N/A,10');
  await setPair(page,await book('valid'),next);
  await usePairKey(page,'ID','Period');await compare(page);
  await counts(page,[0,0,1,1]);
  assert.match(await page.locator('#rowsBody tr').textContent(),/ID: 1Period: #N\/AAmount2021/);
  for(const mode of ['error','formula']){
    await page.locator('#oldFile').setInputFiles(await book(mode));
    await usePairKey(page,'ID','Period');
    await page.locator('#compareBtn').click();
    await page.locator('#status').getByText(/row 2.*unavailable value in "Period"/).waitFor();
    assert.equal(await page.locator('#resultsArea').isVisible(),false);
  }
}));

test('Excel: stored field errors differ from literal text in comparisons and CSV exports',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+excel+'/');
  const workbook=async (name,updated)=>({
    name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(await page.evaluate(async updated=>{
      const zip=new JSZip();
      zip.file('xl/workbook.xml','<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Projects" r:id="r1"/></sheets></workbook>');
      zip.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
      const text=(ref,value)=>'<c r="'+ref+'" t="inlineStr"><is><t>'+value+'</t></is></c>';
      const error=(ref)=>'<c r="'+ref+'" t="e"><f>NA()</f><v>#N/A</v></c>';
      const row=(n,id,value)=>'<row r="'+n+'">'+text('A'+n,id)+value+'</row>';
      zip.file('xl/worksheets/sheet1.xml','<worksheet><sheetData>'+
        row(1,'ID',text('B1','Result'))+
        row(2,'R10',updated?text('B2','#N/A'):error('B2'))+
        row(3,'R2',updated?error('B3'):text('B3','#N/A'))+
        row(4,'R12',error('B4'))+
        row(5,'R20',updated?text('B5','2'):'<c r="B5"><f>1+1</f></c>')+
        (updated?'':row(6,'R21',error('B6')))+'</sheetData></worksheet>');
      return Array.from(await zip.generateAsync({type:'uint8array'}));
    },updated))
  });
  await setPair(page,await workbook('original.xlsx',false),await workbook('updated.xlsx',true));
  await compare(page);
  await counts(page,[0,1,2,2]);
  await page.locator('#details').getByText(/Unchanged across compared fields: 1 · Unverified matching records: 1/).waitFor();
  const ids=await page.locator('#rowsBody tr td:nth-child(2)').allTextContents();
  assert.deepEqual(ids,['R2','R10','R20','R21']);
  const pending=page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  const csv=await fs.readFile(await (await pending).path(),'utf8');
  assert.match(csv,/"changed","R2","Result","#N\/A","Excel error: #N\/A"/);
  assert.match(csv,/"changed","R10","Result","Excel error: #N\/A","#N\/A"/);
  assert.match(csv,/"unverified","R20","Result","Formula result unavailable","2"/);
  assert.match(csv,/"removed","R21".*Excel error: #N\/A/);
}));

test('Excel: a spreadsheet error is never a single-column record ID',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+excel+'/');
  const actual=await page.evaluate(async()=>{
    const zip=new JSZip();
    zip.file('xl/workbook.xml','<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Projects" r:id="r1"/></sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
    zip.file('xl/worksheets/sheet1.xml','<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ID</t></is></c><c r="C1" t="inlineStr"><is><t>Value</t></is></c></row><row r="2"><c r="A2" t="e"><f>NA()</f><v>#N/A</v></c><c r="C2"><v>10</v></c></row></sheetData></worksheet>');
    return Array.from(await zip.generateAsync({type:'uint8array'}));
  });
  const literal=csvFile('text.csv','ID,Value\n#N/A,10');
  await setPair(page,literal,literal);await compare(page);
  await counts(page,[0,0,0,0]);
  await page.locator('#oldFile').setInputFiles({name:'invalid.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from(actual)});
  await ready(page);
  await page.locator('#compareBtn').click();
  await page.locator('#status').getByText(/unavailable ID values, including row 2/).waitFor();
  assert.equal(await page.locator('#resultsArea').isVisible(),false);
}));
