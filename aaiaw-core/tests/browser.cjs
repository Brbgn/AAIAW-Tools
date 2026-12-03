'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { root, withPage, getBase } = require('../../development/tests/browser-harness.cjs');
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

test('Import preview: CSV, TSV, JSON and existing fictional XLSX with network disabled', () => withPage(async (page, context) => {
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root, 'aaiaw-core/.build/index.html')).href);
  const input = page.locator('#source-file');
  const file = (name, data) => ({name, mimeType:'application/octet-stream', buffer:Buffer.from(data)});
  await input.setInputFiles(file('fictional.csv','ID;Rate\n001;0,89'));
  await page.locator('#import-status').getByText(/2 raw rows/).waitFor();
  assert.match(await page.locator('#preview').textContent(), /001.*0,89/);
  await input.setInputFiles(file('fictional.tsv','ID\tRate\n002\t0.91'));
  await page.locator('#preview').getByText('002',{exact:true}).waitFor();
  await input.setInputFiles(file('fictional.json','[{"Employee":"003","Score":92}]'));
  await page.locator('#preview').getByText('003',{exact:true}).waitFor();
  await input.setInputFiles(path.join(root,'03-Excel-Difference-Detective/Sample_Original.xlsx'));
  await page.locator('#preview').getByText('Record ID',{exact:true}).waitFor();
  assert.match(await page.locator('#import-status').textContent(), /Projects/);
  await input.setInputFiles(file('bad.csv','A,"bad'));
  await page.locator('#import-status').getByText(/Unclosed quoted field/).waitFor();
  assert.equal(await page.locator('#preview table').count(),0);
}));
test('XLSX lazy selection, exact numeric lexemes, date system, formula metadata and limits', () => withPage(async page => {
  await page.goto(getBase()+'/aaiaw-core/.build/index.html');
  const result = await page.evaluate(async () => {
    const zip = new JSZip();
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    zip.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><workbookPr date1904="1"/><sheets><sheet name="Data" sheetId="1" r:id="r1"/><sheet name="Large" sheetId="2" state="hidden" r:id="r2"/></sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="'+rel+'/worksheet" Target="worksheets/sheet2.xml"/></Relationships>');
    zip.file('xl/sharedStrings.xml','<sst xmlns="'+ns+'"><si><t>001</t></si></sst>');
    zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+ns+'"><sheetData><row r="5"><c r="A5" t="s"><v>0</v></c><c r="C5" s="1"><v>9007199254740993</v></c><c r="D5"><f>1+2</f><v>3</v></c><c r="E5"><f>1+2</f></c><c r="F5" t="e"><v>#N/A</v></c></row></sheetData></worksheet>');
    zip.file('xl/worksheets/sheet2.xml','<worksheet xmlns="'+ns+'"><sheetData><row r="25001"><c r="A25001"><v>1</v></c></row></sheetData></worksheet>');
    const file = new File([await zip.generateAsync({type:'uint8array'})], 'fictional.xlsx');
    const inspected = await AAIAWCore.inspectFile(file);
    if (inspected.status !== 'ok') return {inspected};
    const session = inspected.value;
    const first = await session.readSelection(session.sheets[0].id);
    const second = await session.readSelection(session.sheets[1].id);
    return {sheets:session.sheets, first, second};
  });
  assert.equal(result.sheets.length,2,JSON.stringify(result));
  assert.equal(result.sheets[1].hidden,true);
  assert.equal(result.first.status,'ok');
  const table=result.first.value;
  assert.equal(table.excelDateSystem,'1904');
  assert.equal(table.rows[0].sourceRow,5);
  assert.equal(table.rows[0].cells[0].raw,'001');
  assert.equal(table.rows[0].cells[1].sourceColumn,3);
  assert.equal(table.rows[0].cells[1].raw,'9007199254740993');
  assert.equal(table.rows[0].cells[2].formula.cached,true);
  assert.equal(table.rows[0].cells[3].status,'unavailable');
  assert.equal(table.rows[0].cells[4].status,'invalid');
  assert.equal(result.second.diagnostics[0].code,'import.row_limit');
}));
test('XLSX rejects malformed archives and external workbook relationships', () => withPage(async page => {
  await page.goto(getBase()+'/aaiaw-core/.build/index.html');
  const result = await page.evaluate(async () => {
    const bad = await AAIAWCore.inspectFile(new File(['not a zip'],'bad.xlsx'));
    const zip = new JSZip();
    zip.file('xl/workbook.xml','<workbook><sheets/></workbook>');
    zip.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Type="worksheet" TargetMode="External" Target="https://example.invalid/data"/></Relationships>');
    const external = await AAIAWCore.inspectFile(new File([await zip.generateAsync({type:'uint8array'})],'bad.xlsx'));
    const oversize = await AAIAWCore.inspectFile(new File([new Uint8Array(10*1024*1024+1)],'large.csv'));
    return [bad,external,oversize].map(r=>r.diagnostics[0].code);
  });
  assert.deepEqual(result,['import.xlsx_zip','import.xlsx_external','import.file_limit']);
}));

test('Mapping preview: confirm named fields, save reusable profile and reject changed header offline',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,'aaiaw-core/.build/index.html')).href);
  const input=page.locator('#source-file');
  const file=(data)=>({name:'fictional.csv',mimeType:'text/csv',buffer:Buffer.from(data)});
  await input.setInputFiles(file('Agent ID;CSAT;CPH\n001;89%;5.2'));
  await page.locator('#mapping-panel').waitFor();
  await page.locator('#header-row').fill('1');await page.locator('#header-row').dispatchEvent('change');
  const satisfaction=page.locator('fieldset').filter({has:page.locator('legend',{hasText:'Satisfaction'})});
  await satisfaction.getByLabel('Numeric input').selectOption('percent-text');
  await page.getByRole('button',{name:'Confirm and normalize'}).click();
  await page.locator('#mapping-status').getByText(/1 normalized rows/).waitFor();
  assert.match(await page.locator('#mapped-preview').textContent(),/001.*89.*5.2/);
  const profile=await page.locator('#profile-json').inputValue();
  assert.equal(JSON.parse(profile).mappings.length,3);
  assert.ok(!profile.includes('001'));
  await input.setInputFiles(file('Agent ID;CSAT;CPH\n002;91%;4.8'));
  await page.locator('#preview').getByText('002',{exact:true}).waitFor();
  await page.locator('#profile-json').fill(profile);
  await page.getByRole('button',{name:'Review saved profile'}).click();
  await page.locator('#mapping-status').getByText(/Profile loaded for review/).waitFor();
  assert.equal(await page.locator('#mapped-preview table').count(),0);
  await page.getByRole('button',{name:'Confirm and normalize'}).click();
  await page.locator('#mapped-preview').getByText('002',{exact:true}).waitFor();
  await input.setInputFiles(file('CSAT;Agent ID;CPH\n91%;002;4.8'));
  await page.locator('#preview').getByText('91%',{exact:true}).waitFor();
  await page.locator('#profile-json').fill(profile);
  await page.getByRole('button',{name:'Review saved profile'}).click();
  await page.locator('#mapping-status').getByText(/Column headers or their order changed/).waitFor();
  assert.equal(await page.locator('#mapped-preview table').count(),0);
}));
test('Mapping preview supports custom fields and safe text rendering',()=>withPage(async page=>{
  await page.goto(getBase()+'/aaiaw-core/.build/index.html');
  await page.locator('#source-file').setInputFiles({name:'fictional.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify([{Ref:'0007',Note:'<img src=x onerror=alert(1)>'}]))});
  await page.locator('#mapping-panel').waitFor();
  await page.locator('#mapping-preset').selectOption('custom');
  await page.getByRole('button',{name:'Add custom field'}).click();
  const fieldset=page.locator('fieldset').first();
  await fieldset.getByLabel('Target field identifier').fill('reference');
  await fieldset.getByLabel('Source column').selectOption('column-1');
  await page.getByRole('button',{name:'Add custom field'}).click();
  const second=page.locator('fieldset').nth(1);
  await second.getByLabel('Target field identifier').fill('note');
  await second.getByLabel('Source column').selectOption('column-2');
  await page.getByRole('button',{name:'Confirm and normalize'}).click();
  await page.locator('#mapped-preview').getByText('0007',{exact:true}).waitFor();
  assert.match(await page.locator('#mapped-preview').textContent(),/<img src=x/);
  assert.equal(await page.locator('#mapped-preview img').count(),0);
}));

test('End-to-end data pipeline: map, validate, filter, sort, deduplicate, export and reset offline',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,'aaiaw-core/.build/index.html')).href);
  await page.locator('#source-file').setInputFiles({name:'fictional.csv',mimeType:'text/csv',buffer:Buffer.from('Agent ID;CSAT;CPH\n001;89;5.2\n001;91;5.1\n002;85;4.8')});
  await page.locator('#mapping-panel').waitFor();
  await page.locator('#header-row').fill('1');await page.locator('#header-row').dispatchEvent('change');
  await page.getByRole('button',{name:'Confirm and normalize'}).click();
  await page.locator('#transform-panel').waitFor();
  await page.locator('#transform-column').selectOption('employee_id');
  await page.locator('#quality-report').getByText(/1 duplicate groups/).waitFor();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Remove duplicate keys (keep first)'}).click();
  await page.locator('#transform-status').getByText(/Removed 1 duplicate rows/).waitFor();
  await page.locator('#transform-column').selectOption('satisfaction');
  await page.locator('#filter-op').selectOption('gte');await page.locator('#filter-value').fill('89');
  await page.getByRole('button',{name:'Apply filter'}).click();
  await page.locator('#transform-status').getByText(/1 rows/).waitFor();
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Export normalized CSV'}).click();
  const downloaded=await pending;const csv=await require('node:fs/promises').readFile(await downloaded.path(),'utf8');
  assert.match(csv,/"001"/);assert.doesNotMatch(csv,/"002"/);assert.match(csv,/satisfaction \[status\]/);
  await page.getByRole('button',{name:'Reset transformations'}).click();
  await page.locator('#transform-status').getByText(/3 rows/).waitFor();
}));
test('End-to-end reference join retains pinned data across new imports',()=>withPage(async page=>{
  await page.goto(getBase()+'/aaiaw-core/.build/index.html');
  const input=page.locator('#source-file');
  async function load(data,fields){
    await input.setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await page.locator('#mapping-panel').waitFor();
    await page.locator('#mapping-preset').selectOption('contact');await page.locator('#mapping-preset').selectOption('custom');
    for(let i=0;i<fields.length;i++){
      await page.getByRole('button',{name:'Add custom field'}).click();const fieldset=page.locator('#mapping-fields fieldset').nth(i);
      await fieldset.getByLabel('Target field identifier').fill(fields[i]);await fieldset.getByLabel('Source column').selectOption('column-'+(i+1));
    }
    await page.getByRole('button',{name:'Confirm and normalize'}).click();await page.locator('#transform-panel').waitFor();
  }
  await load([{ID:'001',Team:'A'},{ID:'003',Team:'B'}],['id','team']);
  await page.getByRole('button',{name:'Pin as reference'}).click();
  await load([{ID:'001',Score:'89'},{ID:'002',Score:'85'}],['id','score']);
  await page.locator('#transform-column').selectOption('id');await page.locator('#right-key').selectOption('id');
  await page.getByRole('button',{name:'Join datasets'}).click();
  await page.locator('#transform-status').getByText(/Matched 1; unmatched left 1; unmatched right 1/).waitFor();
  await page.locator('#transform-preview').getByText('A',{exact:true}).waitFor();
}));

test('KPI preview computes ratio of sums, target comparison and grouped rankings offline',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,'aaiaw-core/.build/index.html')).href);
  await page.locator('#source-file').setInputFiles({name:'fictional.csv',mimeType:'text/csv',buffer:Buffer.from('Agent ID;Positive;Surveys\n001;9;10\n002;1;2')});
  await page.locator('#mapping-panel').waitFor();
  await page.locator('#header-row').fill('1');await page.locator('#header-row').dispatchEvent('change');
  await page.getByRole('button',{name:'Confirm and normalize'}).click();
  await page.locator('#analytics-panel').waitFor();
  const metric=page.locator('#metric-fields fieldset').first();
  await metric.getByLabel('Metric name').fill('CSAT');
  await metric.getByLabel('Output unit').fill('%');
  await metric.getByLabel('Aggregation').selectOption('ratio');
  await metric.getByLabel('Value / numerator field').selectOption('positive_surveys');
  await metric.getByLabel('Denominator field').selectOption('survey_count');
  await metric.getByLabel('Ratio output scale').selectOption('100');
  await metric.getByLabel('Performance direction').selectOption('higher');
  await metric.getByLabel('Target (optional)').fill('80');
  await page.getByRole('button',{name:'Calculate metrics'}).click();
  await page.locator('#analytics-status').getByText(/Confirm non-overlapping observations/).waitFor();
  await page.locator('#metric-grain').selectOption('employee_id');
  await page.getByRole('button',{name:'Calculate metrics'}).click();
  await page.locator('#analytics-output').getByText('83.33 %',{exact:true}).waitFor();
  await page.locator('#metric-group').selectOption('employee_id');
  await page.getByRole('button',{name:'Calculate metrics'}).click();
  await page.locator('#analytics-output').getByText('90.00 %',{exact:true}).waitFor();
  await page.locator('#analytics-output').getByText('50.00 %',{exact:true}).waitFor();
}));

test('Project storage: explicit session save and backup restore offline',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,'aaiaw-core/.build/index.html')).href);
  await page.locator('#source-file').setInputFiles({name:'fictional.csv',mimeType:'text/csv',buffer:Buffer.from('Agent ID;CSAT;CPH\n001;89;5.2')});
  await page.locator('#mapping-panel').waitFor();
  await page.locator('#header-row').fill('1');await page.locator('#header-row').dispatchEvent('change');
  await page.getByRole('button',{name:'Confirm and normalize'}).click();
  assert.equal(await page.locator('#save-project').isDisabled(),true);
  await page.getByRole('button',{name:'Use session-only storage'}).click();
  await page.getByRole('button',{name:'Save working project'}).click();
  await page.locator('#storage-status').getByText(/Saved revision 1 in memory/).waitFor();
  const pending=page.waitForEvent('download');page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Download working backup'}).click();
  const downloaded=await pending;const data=await require('node:fs/promises').readFile(await downloaded.path());
  await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:data});
  await page.locator('#backup-preview').getByText(/Validated backup/).waitFor();
  const backupPreview=await page.locator('#backup-preview').textContent();
  assert.match(backupPreview,/Restores normalized working data, mapping profile/);
  assert.match(backupPreview,/Original source file, pinned reference and workflow recipe are not included/);
  const confirmation=page.waitForEvent('dialog');
  const restore=page.getByRole('button',{name:'Restore reviewed backup'}).click();
  const dialog=await confirmation;
  const message=dialog.message();
  await dialog.accept();await restore;
  assert.match(message,/clears the current source, reference and recipe/);
  await page.locator('#storage-status').getByText(/Backup restored into memory/).waitFor();
  await page.locator('#transform-preview').getByText('001',{exact:true}).waitFor();
}));
test('IndexedDB adapter commits atomically and detects cross-connection revision conflict',()=>withPage(async page=>{
  await page.goto(getBase()+'/aaiaw-core/.build/index.html');
  const result=await page.evaluate(async()=>{
    const ns='storage-test',first=await AAIAWCore.openIndexedProjectStorage(ns),second=await AAIAWCore.openIndexedProjectStorage(ns);
    if(first.status!=='ok'||second.status!=='ok')return {first:first.status,second:second.status};
    const a=AAIAWCore.createProjectStore(ns,first.value),b=AAIAWCore.createProjectStore(ns,second.value);
    const dataset={id:'data',sourceLabel:'fictional.csv',columns:[{id:'id',header:'ID',sourceIndex:1,type:'text'}],rows:[{sourceRow:2,cells:{id:{raw:'001',value:'001',status:'value'}}}],provenance:[]};
    const p={id:'example',name:'Example',dataset};
    const saved=await a.save(p,null),loaded=await b.load('example');
    if(saved.status!=='ok'||loaded.status!=='ok'){a.close();b.close();return {saved:saved.status,loaded:loaded.status};}
    const changed=await b.save({...p,name:'Changed'},loaded.value.revision);
    const stale=await a.save(p,saved.value.revision);
    const final=await a.load('example');a.close();b.close();
    return {saved:saved.status,changed:changed.status,stale:stale.status,final:final.status==='ok'?final.value.payload.name:null};
  });
  assert.deepEqual(result,{saved:'ok',changed:'ok',stale:'error',final:'Changed'});
}));

test('Dashboard charts, theme and typed workbook export work offline',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,'aaiaw-core/.build/index.html')).href);
  await page.locator('#source-file').setInputFiles({name:'fictional.csv',mimeType:'text/csv',buffer:Buffer.from('Agent ID;CSAT;CPH\n001;89;5.2\n002;91;4.8')});
  await page.locator('#mapping-panel').waitFor();
  await page.locator('#header-row').fill('1');await page.locator('#header-row').dispatchEvent('change');
  await page.getByRole('button',{name:'Confirm and normalize'}).click();
  const metric=page.locator('#metric-fields fieldset').first();
  await metric.getByLabel('Metric name').fill('CSAT');
  await metric.getByLabel('Output unit').fill('%');
  await metric.getByLabel('Aggregation').selectOption('direct');
  await metric.getByLabel('Value / numerator field').selectOption('satisfaction');
  await page.locator('#metric-grain').selectOption('employee_id');
  await page.locator('#metric-group').selectOption('employee_id');
  await page.getByRole('button',{name:'Calculate metrics'}).click();
  await page.locator('#dashboard-panel').waitFor();
  assert.equal(await page.locator('#dashboard-chart .chart-bar').count(),2);
  assert.match(await page.locator('#dashboard-chart table').textContent(),/001.*89/);
  await page.emulateMedia({colorScheme:'dark'});
  await page.getByRole('button',{name:'Switch to light theme'}).click();
  assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),'light');
  await page.getByRole('button',{name:'Switch to dark theme'}).click();
  assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),'dark');
  await page.getByRole('button',{name:'Switch to light theme'}).waitFor();
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Export normalized Excel'}).click();
  const downloaded=await pending;const buffer=await require('node:fs/promises').readFile(await downloaded.path());
  await page.locator('#source-file').setInputFiles({name:'roundtrip.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
  await page.locator('#preview').getByText('001',{exact:true}).waitFor();
  assert.equal(await page.locator('#dashboard-panel').isVisible(),false);
}));
test('XLSX report archive round trip retains typed strings and no executable formulas',()=>withPage(async page=>{
  await page.goto(getBase()+'/aaiaw-core/.build/index.html');
  const r=await page.evaluate(async()=>{
    const result=await AAIAWCore.exportReportXlsx({name:'Report',headers:['ID','Text','Number','Flag'],rows:[['001','=1+1',-12,true]]});
    if(result.status!=='ok')return {status:result.status};
    const zip=await JSZip.loadAsync(result.value);
    const xml=await zip.file('xl/worksheets/sheet1.xml').async('string');
    const imported=await AAIAWCore.inspectFile(new File([result.value],'report.xlsx'));
    if(imported.status!=='ok')return {status:imported.status};
    const table=await imported.value.readSelection(imported.value.sheets[0].id);
    return {status:table.status,values:table.status==='ok'?table.value.rows[1].cells.map(c=>c.raw):[],formula:/<f[ >]/.test(xml),external:Object.keys(zip.files).some(n=>n.includes('externalLink'))};
  });
  assert.deepEqual(r,{status:'ok',values:['001','=1+1','-12',true],formula:false,external:false});
}));

test('Studio offline examples, reviewed recipe reuse, trace, KPI outputs and explicit apply',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,'aaiaw-core/.build/performance-studio.html')).href);
  await page.getByRole('heading',{name:'Performance Management Studio',exact:true}).waitFor();
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.locator('#workflow-status').getByText(/contact center loaded/).waitFor();
  await page.getByRole('button',{name:'Preview workflow'}).click();
  await page.locator('#workflow-status').getByText(/Preview complete: 4 output rows/).waitFor();
  await page.locator('#workflow-chart .chart-bar').first().waitFor();
  assert.match(await page.locator('#workflow-trace').textContent(),/validate/);
  assert.match(await page.locator('#workflow-report').textContent(),/83\.333/);
  assert.match(await page.locator('#workflow-scores').textContent(),/90\.4/);
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download recipe'}).click();
  const download=await pending;const buffer=await require('node:fs/promises').readFile(await download.path());
  await page.locator('#workflow-file').setInputFiles({name:'recipe.json',mimeType:'application/json',buffer});
  await page.locator('#workflow-status').getByText(/Recipe loaded for review/).waitFor();
  assert.equal(await page.locator('#apply-workflow').isDisabled(),true);
  await page.getByRole('button',{name:'Preview workflow'}).click();
  await page.locator('#workflow-status').getByText(/Preview complete/).waitFor();
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Apply reviewed workflow result'}).click();
  await page.locator('#workflow-status').getByText(/Workflow output applied/).waitFor();
  for(const example of ['sales','logistics']){
    await page.locator('#studio-example').selectOption(example);
    page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Load fictional example'}).click();
    await page.getByRole('button',{name:'Preview workflow'}).click();
    await page.locator('#workflow-status').getByText(/Preview complete: 4 output rows/).waitFor();
  }
}));
test('Workflow builder previews a filter without changing working data until confirmation',()=>withPage(async page=>{
  await page.goto(getBase()+'/aaiaw-core/.build/performance-studio.html');
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.getByRole('button',{name:'New empty recipe'}).click();
  await page.locator('#workflow-operation').selectOption('filter');
  await page.locator('#workflow-columns').fill('team');await page.locator('#workflow-rule').fill('eq');await page.locator('#workflow-argument').fill('"A"');
  await page.getByRole('button',{name:'Add workflow step'}).click();
  await page.getByRole('button',{name:'Preview workflow'}).click();
  await page.locator('#workflow-status').getByText(/Preview complete: 2 output rows/).waitFor();
  assert.match(await page.locator('#transform-status').textContent(),/4 rows/);
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Apply reviewed workflow result'}).click();
  assert.match(await page.locator('#transform-status').textContent(),/2 rows/);
  await page.getByRole('button',{name:'Reset transformations'}).click();
  assert.match(await page.locator('#transform-status').textContent(),/4 rows/);
}));

test('Studio workflow controls and populated reports fit a narrow viewport',()=>withPage(async page=>{
  await page.goto(getBase()+'/aaiaw-core/.build/performance-studio.html');
  async function checkWidth(){
    const dimensions=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth}));
    assert.ok(dimensions.document<=dimensions.viewport+2,'Studio overflows narrow viewport: '+JSON.stringify(dimensions));
  }
  await checkWidth();
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.getByRole('button',{name:'Preview workflow'}).click();
  await page.locator('#workflow-status').getByText(/Preview complete/).waitFor();
  await checkWidth();
},{viewport:{width:390,height:844}}));

test('Audit: OOXML literal escape sequence and Unicode round trip; shared-string amplification is bounded',()=>withPage(async page=>{
  await page.goto(getBase()+'/aaiaw-core/.build/index.html');
  const r=await page.evaluate(async()=>{
    const sample='_x0041_ & <tag> café 😀';
    const generated=await AAIAWCore.exportReportXlsx({name:'Report',headers:['Text'],rows:[[sample]]});
    if(generated.status!=='ok')return {status:generated.status};
    const opened=await AAIAWCore.inspectFile(new File([generated.value],'escape.xlsx'));
    if(opened.status!=='ok')return {status:opened.status};
    const table=await opened.value.readSelection(opened.value.sheets[0].id);
    const zip=new JSZip();
    zip.file('xl/workbook.xml','<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" r:id="r1"/></sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
    zip.file('xl/sharedStrings.xml','<sst><si><t>'+'x'.repeat(262144)+'</t></si></sst>');
    zip.file('xl/worksheets/sheet1.xml','<worksheet><sheetData>'+Array.from({length:41},(_,i)=>'<row r="'+(i+1)+'"><c r="A'+(i+1)+'" t="s"><v>0</v></c></row>').join('')+'</sheetData></worksheet>');
    const bomb=await AAIAWCore.inspectFile(new File([await zip.generateAsync({type:'arraybuffer'})],'expanded.xlsx'));
    const selected=bomb.status==='ok'?await bomb.value.readSelection(bomb.value.sheets[0].id):bomb;
    return {text:table.status==='ok'?table.value.rows[1].cells[0].raw:null,code:selected.diagnostics[0]?.code};
  });
  assert.deepEqual(r,{text:'_x0041_ & <tag> café 😀',code:'import.xlsx_text_limit'});
}));
test('Audit: switching to fictional examples clears the pinned reference',()=>withPage(async page=>{
  await page.goto(getBase()+'/aaiaw-core/.build/performance-studio.html');
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.getByRole('button',{name:'Pin as reference'}).click();
  await page.locator('#pinned-label').getByText(/Pinned reference/).waitFor();
  await page.locator('#studio-example').selectOption('sales');
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.locator('#pinned-label').getByText('No reference dataset pinned.',{exact:true}).waitFor();
}));
test('Audit: generate actual Studio review screenshot and typed workbook on Chromium',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,'aaiaw-core/.build/performance-studio.html')).href);
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.getByRole('button',{name:'Preview workflow'}).click();
  await page.locator('#workflow-status').getByText(/Preview complete/).waitFor();
  if((process.env.BROWSER||'chromium')==='chromium'){
    const fs=require('node:fs/promises'),dir=path.join(root,'aaiaw-core/.build/audit');
    await fs.mkdir(dir,{recursive:true});
    await page.locator('#workflow-chart').screenshot({path:path.join(dir,'studio-chart.png')});
    await page.locator('#workflow-trace').screenshot({path:path.join(dir,'studio-trace.png')});
    const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Export workflow metrics Excel'}).click();
    const download=await pending;await download.saveAs(path.join(dir,'fictional-metrics.xlsx'));
  }
}));
