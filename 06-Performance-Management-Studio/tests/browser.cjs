'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {root,withPage,getBase}=require('../../development/tests/browser-harness.cjs');
const slug='06-Performance-Management-Studio';
const studio=require('../../development/config/apps.json').find(app=>app.slug===slug);
const coreVersion=require('../../aaiaw-core/package.json').version;
test('Episode 06: public branding matches the registry and keeps the embedded Core version',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  await page.getByText('AAIAW Episode #06 · v'+studio.version+' · Core '+coreVersion,{exact:true}).waitFor();
  assert.equal(await page.getByText(/early public preview/i).count(),0);
}));
test('Episode 06: public entry screen, both theme directions, offline workflow and export',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,slug,'index.html')).href);
  await page.getByRole('heading',{name:'Performance Management Studio',exact:true}).waitFor();
  assert.equal(await page.locator('#run-check').count(),0);
  await page.emulateMedia({colorScheme:'dark'});
  await page.getByRole('button',{name:'Switch to light theme'}).click();
  assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),'light');
  await page.getByRole('button',{name:'Switch to dark theme'}).click();
  assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),'dark');
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.getByRole('button',{name:'Preview workflow'}).click();
  await page.locator('#workflow-status').getByText(/Preview complete: 4 output rows/).waitFor();
  assert.equal(await page.locator('#workflow-chart .chart-bar').count(),2);
  assert.match(await page.locator('#workflow-report').textContent(),/83\.333/);
  assert.match(await page.locator('#workflow-scores').textContent(),/90\.4/);
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Export workflow metrics Excel'}).click();
  const file=await pending;assert.equal(file.suggestedFilename(),'aaiaw-workflow-metrics.xlsx');
  const bytes=await require('node:fs/promises').readFile(await file.path());assert.equal(bytes.subarray(0,2).toString(),'PK');
  const workbook=await page.evaluate(async data=>{
    const opened=await AAIAWCore.inspectFile(new File([Uint8Array.from(data)],'download.xlsx'));
    if(opened.status!=='ok')return {status:opened.status,diagnostics:opened.diagnostics};
    const table=await opened.value.readSelection(opened.value.sheets[0].id);
    if(table.status!=='ok')return {status:table.status,diagnostics:table.diagnostics};
    const headers=table.value.rows[0].cells.map(cell=>String(cell.raw));
    const rows=table.value.rows.slice(1).map(row=>Object.fromEntries(
      headers.map((header,index)=>[header,row.cells[index]?.raw??null])
    ));
    return {status:'ok',headers,rows};
  },Array.from(bytes));
  assert.equal(workbook.status,'ok',JSON.stringify(workbook));
  assert.equal(workbook.rows.length,4);
  for(const header of ['Group','Metric ID','Value','Numerator','Denominator','Included'])
    assert.ok(workbook.headers.includes(header),`Missing workbook header: ${header}`);
  assert.equal(workbook.headers.some(header=>/scorecard|rank|iqr/i.test(header)),false);
  const actual=new Map(workbook.rows.map(row=>[`${row.Group}|${row['Metric ID']}`,row]));
  const expected=new Map([
    ['A|csat',{value:10/12*100,numerator:10,denominator:12}],
    ['A|cph',{value:38/10,numerator:38,denominator:10}],
    ['B|csat',{value:50,numerator:10,denominator:20}],
    ['B|cph',{value:22/6,numerator:22,denominator:6}]
  ]);
  assert.equal(actual.size,4);
  assert.deepEqual([...actual.keys()].sort(),[...expected.keys()].sort());
  const numeric=(row,header,key)=>{
    const raw=row[header];
    assert.notEqual(raw,null,`${key} ${header} is missing`);
    assert.ok(typeof raw==='number'||(typeof raw==='string'&&raw.trim()!==''),`${key} ${header} is not numeric`);
    const value=Number(raw);
    assert.ok(Number.isFinite(value),`${key} ${header} is not finite`);
    return value;
  };
  for(const [key,values] of expected){
    const row=actual.get(key);
    assert.ok(row,`Missing ${key}`);
    for(const [header,value] of Object.entries({Value:values.value,Numerator:values.numerator,Denominator:values.denominator,Included:2}))
      assert.ok(Math.abs(numeric(row,header,key)-value)<1e-8,`${key} ${header}: expected ${value}, got ${row[header]}`);
  }
}));
test('Episode 06: hosted public Studio opens without external runtime calls',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  await page.getByRole('heading',{name:'Start with a fictional example'}).waitFor();
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.getByRole('button',{name:'Preview workflow'}).click();
  await page.locator('#workflow-status').getByText(/Preview complete/).waitFor();
  assert.equal(await page.locator('#apply-workflow').isEnabled(),true);
}));
test('Episode 06: keyboard can scroll wide workflow results',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  const chart=page.getByRole('region',{name:'Workflow chart',exact:true});
  assert.equal(await chart.count(),0);
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.getByRole('button',{name:'Preview workflow'}).click();
  await page.locator('#workflow-status').getByText(/Preview complete/).waitFor();
  const report=page.getByRole('region',{name:'Workflow metric report',exact:true});
  await page.getByRole('button',{name:'Preview workflow'}).focus();
  for(const region of [report,chart]){
    assert.equal(await region.getAttribute('tabindex'),'0');
    assert.ok(await region.evaluate(el=>el.scrollWidth>el.clientWidth));
    for(let i=0;i<5&&!(await region.evaluate(el=>document.activeElement===el));i++)await page.keyboard.press('Tab');
    assert.ok(await region.evaluate(el=>document.activeElement===el));
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(el=>el.scrollLeft>0,await region.elementHandle());
  }
  await page.getByRole('button',{name:'New empty recipe'}).click();
  assert.equal(await chart.count(),0);
  assert.equal(await report.count(),0);
},{viewport:{width:390,height:844}}));

test('Episode 06: section navigation only links to available panels',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  const nav=page.getByRole('navigation',{name:'Studio sections'});
  const labels=()=>nav.getByRole('link').allTextContents();
  assert.deepEqual(await labels(),['Import','Workflows','Projects']);
  await page.getByRole('button',{name:'Load fictional example'}).click();
  assert.deepEqual(await labels(),['Import','Transform','KPIs','Workflows','Projects']);
  await nav.getByRole('link',{name:'Transform',exact:true}).click();
  assert.equal(new URL(page.url()).hash,'#transform-title');
  await page.locator('#metric-grain').selectOption('record_id');
  await page.getByRole('button',{name:'Calculate metrics',exact:true}).click();
  await nav.getByRole('link',{name:'Dashboard',exact:true}).waitFor();
  assert.deepEqual(await labels(),['Import','Transform','KPIs','Workflows','Dashboard','Projects']);
  await page.getByLabel('Metric name',{exact:true}).fill('Changed fictional metric');
  assert.equal(await nav.getByRole('link',{name:'Dashboard',exact:true}).count(),0);

  await page.locator('#source-file').setInputFiles({
    name:'fictional.csv',mimeType:'text/csv',buffer:Buffer.from('Agent ID;Positive;Surveys\n001;9;10\n002;1;2\n')
  });
  await nav.getByRole('link',{name:'Map',exact:true}).waitFor();
  assert.deepEqual(await labels(),['Import','Map','Workflows','Projects']);
  await page.locator('#header-row').fill('1');
  await page.locator('#header-row').dispatchEvent('change');
  await page.getByRole('button',{name:'Confirm and normalize',exact:true}).click();
  assert.deepEqual(await labels(),['Import','Map','Transform','KPIs','Workflows','Projects']);

  const hiddenTargets=await nav.getByRole('link').evaluateAll(links=>links.filter(link=>{
    const target=document.getElementById(new URL(link.href).hash.slice(1));
    return !target?.getClientRects().length;
  }).map(link=>link.textContent));
  assert.deepEqual(hiddenTargets,[]);
}));

test('Episode 06: keyboard can scroll raw, KPI and dashboard results',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  const raw=page.getByRole('region',{name:'Raw data preview',exact:true});
  const kpis=page.getByRole('region',{name:'KPI results',exact:true});
  const chart=page.getByRole('region',{name:'Dashboard chart and values',exact:true});
  for(const area of [raw,kpis,chart])assert.equal(await area.count(),0);
  const scrollRight=async (start,area)=>{
    assert.equal(await area.getAttribute('tabindex'),'0');
    assert.ok(await area.evaluate(el=>el.scrollWidth>el.clientWidth));
    await start.focus();
    await page.keyboard.press('Tab');
    assert.ok(await area.evaluate(el=>document.activeElement===el));
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(el=>el.scrollLeft>0,await area.elementHandle());
  };
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.locator('#metric-grain').selectOption('record_id');
  const calculate=page.getByRole('button',{name:'Calculate metrics',exact:true});
  await calculate.click();
  await chart.waitFor();
  await scrollRight(calculate,kpis);
  await scrollRight(page.locator('#dashboard-metric'),chart);
  await page.getByLabel('Metric name',{exact:true}).fill('Changed fictional metric');
  assert.equal(await kpis.count(),0);
  assert.equal(await chart.count(),0);
  await page.locator('#source-file').setInputFiles({
    name:'wide-fictional.csv',mimeType:'text/csv',
    buffer:Buffer.from('Agent ID;Positive;Surveys;Contacts;Hours;Team;Location;Queue;Shift;Customer sentiment\n001;9;10;20;4;A;East;General;Morning;Neutral\n002;1;2;18;6;A;East;Support;Evening;Positive')
  });
  await raw.waitFor();
  await scrollRight(page.locator('#sheet'),raw);
  await page.locator('#source-file').setInputFiles([]);
  assert.equal(await raw.count(),0);
},{viewport:{width:320,height:844}}));

test('Episode 06: sorting and filtering keep KPI settings but clear old results',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,slug,'index.html')).href);
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await page.locator('#preview-workflow').click();
  await page.locator('#workflow-status').getByText(/Preview complete/).waitFor();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#apply-workflow').click();
  const names=()=>page.getByLabel('Metric name').evaluateAll(inputs=>inputs.map(input=>input.value));
  const original=await names();
  assert.equal(original[0],'Customer satisfaction');
  assert.equal(original.length,2);
  await page.locator('#calculate-metrics').click();
  await page.locator('#dashboard-panel').waitFor();
  await page.locator('#sort-direction').selectOption('desc');
  await page.locator('#apply-sort').click();
  assert.deepEqual(await names(),original);
  assert.equal(await page.locator('#dashboard-panel').isVisible(),false);
  assert.equal(await page.locator('#analytics-output table').count(),0);
  await page.locator('#transform-column').selectOption('team');
  await page.locator('#filter-value').fill('B');
  await page.locator('#apply-filter').click();
  assert.deepEqual(await names(),original);
  await page.locator('#calculate-metrics').click();
  await page.locator('#analytics-output').getByText('50.00 %',{exact:true}).waitFor();
  assert.match(await page.locator('#analytics-status').textContent(),/1 groups · 2 input rows/);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Load fictional example'}).click();
  assert.equal((await names())[0],'Metric 1');
}));

test('Episode 06: save and restore KPI edits without recalculating',()=>withPage(async(page,context)=>{
  await context.route(/^https?:\/\//,route=>route.abort());
  await page.goto(pathToFileURL(path.join(root,slug,'index.html')).href);
  await page.getByRole('button',{name:'Load fictional example'}).click();
  const metric=page.getByLabel('Metric name',{exact:true});
  const grain=page.locator('#metric-grain');
  const status=page.locator('#storage-status');
  const typeName=async name=>metric.fill(name);
  const readName=async()=>metric.inputValue();
  const confirmClick=async selector=>{
    page.once('dialog',dialog=>dialog.accept());
    await page.locator(selector).click();
  };
  await typeName('First saved KPI');
  await grain.selectOption('record_id');
  await page.locator('#enable-memory').click();
  await page.locator('#save-project').click();
  await status.getByText(/Saved revision 1 in memory/).waitFor();
  await typeName('Not part of saved revision');
  await confirmClick('#load-project');
  await status.getByText(/Loaded revision 1/).waitFor();
  assert.equal(await readName(),'First saved KPI');
  assert.equal(await grain.inputValue(),'record_id');
  assert.equal(await page.locator('#analytics-output table').count(),0);
  assert.equal(await page.locator('#dashboard-panel').isVisible(),false);

  await page.locator('#calculate-metrics').click();
  await page.locator('#analytics-output table').waitFor();
  await typeName('Edited backup KPI');
  await page.locator('#metric-group').selectOption('team');
  assert.equal(await page.locator('#analytics-output table').count(),0);
  assert.equal(await page.locator('#dashboard-panel').isVisible(),false);
  const pending=page.waitForEvent('download');
  await confirmClick('#download-backup');
  const file=await pending;
  const bytes=await require('node:fs/promises').readFile(await file.path());
  const envelope=JSON.parse(bytes.toString('utf8'));
  assert.equal(envelope.schemaVersion,1);
  assert.equal(envelope.payload.analysis.definitions[0].name,'Edited backup KPI');
  assert.deepEqual(envelope.payload.analysis.options.groupBy,['team']);
  await typeName('Not in the backup');
  await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:bytes});
  await page.locator('#backup-preview').getByText(/Restores normalized working data, KPI settings/).waitFor();
  await confirmClick('#restore-backup');
  await status.getByText(/Backup restored into memory/).waitFor();
  assert.equal(await readName(),'Edited backup KPI');
  assert.equal(await page.locator('#metric-group').inputValue(),'team');
  assert.equal(await page.locator('#analytics-output table').count(),0);
  assert.equal(await page.locator('#dashboard-panel').isVisible(),false);
  await page.locator('#calculate-metrics').click();
  await page.locator('#analytics-output').getByText('Edited backup KPI',{exact:true}).first().waitFor();

  // An existing v1 backup can carry a definition the Studio controls cannot edit.
  envelope.payload.analysis.definitions[0].precision=3;
  await page.locator('#backup-file').setInputFiles({
    name:'advanced-v1.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(envelope))
  });
  await page.locator('#backup-preview').getByText(/Validated backup/).waitFor();
  await confirmClick('#restore-backup');
  await status.getByText(/Backup restored into memory/).waitFor();
  await page.locator('#calculate-metrics').click();
  await page.locator('#analytics-status').getByText(/Saved advanced KPI definitions are retained/).waitFor();
  assert.equal(await page.locator('#analytics-output table').count(),0);
  const advancedDownload=page.waitForEvent('download');
  await confirmClick('#download-backup');
  const advancedFile=await advancedDownload;
  const advanced=JSON.parse(await require('node:fs/promises').readFile(await advancedFile.path(),'utf8'));
  assert.deepEqual(advanced.payload.analysis,envelope.payload.analysis);
}));

test('Episode 06: incomplete KPI settings block save and backup with an explanation',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  await page.getByRole('button',{name:'Load fictional example'}).click();
  const metric=page.getByLabel('Metric name',{exact:true}),status=page.locator('#storage-status');
  await metric.fill('Saved before incomplete edit');
  await page.locator('#enable-memory').click();
  await page.locator('#save-project').click();
  await status.getByText(/Saved revision 1 in memory/).waitFor();
  await metric.fill('');
  let confirmations=0,downloads=0;
  page.on('dialog',async dialog=>{confirmations++;await dialog.dismiss();});
  page.on('download',()=>{downloads++;});
  await page.locator('#save-project').click();
  const notice=status.getByText(/Fix or remove unfinished KPI settings/);
  await notice.waitFor();
  assert.match(await page.locator('#saved-projects option:checked').innerText(),/revision 1/);
  await page.locator('#download-backup').click();
  await notice.waitFor();
  assert.equal(await metric.inputValue(),'');
  assert.equal(confirmations,0);
  assert.equal(downloads,0);
}));
