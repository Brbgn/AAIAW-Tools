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
test('Episode 06: uploaded CSV uses consistent columns and asks before guessing a tie',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  const file=page.locator('#source-file'),status=page.locator('#import-status');
  const upload=(name,text)=>file.setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(text)});
  const values=()=>page.locator('#preview tbody tr').nth(1).locator('td').allTextContents();
  await upload('regional.csv','Revenue;Tax\n12,50;2,40\n45,50;9,40\n54,00;4,32\n45,00;3,90');
  await status.getByText('5 raw rows · 2 columns · CSV',{exact:true}).waitFor();
  assert.deepEqual(await values(),['2','12,50','2,40']);
  await upload('ambiguous.csv','Area, Group;Count\nEast, A;12\nWest, B;8');
  await status.getByText(/More than one text delimiter fits this file/).waitFor();
  assert.equal(await page.locator('#preview table').count(),0);
  assert.equal(await page.getByRole('navigation',{name:'Studio sections'}).getByRole('link',{name:'Map',exact:true}).count(),0);
  await page.getByLabel('Text delimiter').selectOption(';');
  await status.getByText('3 raw rows · 2 columns · CSV',{exact:true}).waitFor();
  assert.deepEqual(await values(),['2','East, A','12']);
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
  assert.deepEqual(await labels(),['Import','Workflows','Weekly report','Projects']);
  await page.getByRole('button',{name:'Load fictional example'}).click();
  assert.deepEqual(await labels(),['Import','Transform','KPIs','Workflows','Weekly report','Projects']);
  await nav.getByRole('link',{name:'Transform',exact:true}).click();
  assert.equal(new URL(page.url()).hash,'#transform-title');
  await page.locator('#metric-grain').selectOption('record_id');
  await page.getByRole('button',{name:'Calculate metrics',exact:true}).click();
  await nav.getByRole('link',{name:'Dashboard',exact:true}).waitFor();
  assert.deepEqual(await labels(),['Import','Transform','KPIs','Workflows','Weekly report','Dashboard','Projects']);
  await page.getByLabel('Metric name',{exact:true}).fill('Changed fictional metric');
  assert.equal(await nav.getByRole('link',{name:'Dashboard',exact:true}).count(),0);

  await page.locator('#source-file').setInputFiles({
    name:'fictional.csv',mimeType:'text/csv',buffer:Buffer.from('Agent ID;Positive;Surveys\n001;9;10\n002;1;2\n')
  });
  await nav.getByRole('link',{name:'Map',exact:true}).waitFor();
  assert.deepEqual(await labels(),['Import','Map','Workflows','Weekly report','Projects']);
  await page.locator('#header-row').fill('1');
  await page.locator('#header-row').dispatchEvent('change');
  await page.getByRole('button',{name:'Confirm and normalize',exact:true}).click();
  assert.deepEqual(await labels(),['Import','Map','Transform','KPIs','Workflows','Weekly report','Projects']);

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

const fictionalWeek = 'Agent ID,Team,Positive,Surveys,Contacts,Hours\n001,A,9,10,20,4\n002,A,1,2,18,6\n003,B,6,10,10,2\n004,B,4,10,12,4';
const upload = (name, data) => ({name,mimeType:'application/octet-stream',buffer:Buffer.from(data)});

async function downloadWeeklyRunbook(page) {
  await page.getByRole('button',{name:'Load fictional example'}).click();
  assert.equal(await page.locator('#weekly-save').isEnabled(),false);
  await page.getByRole('button',{name:'Preview workflow',exact:true}).click();
  await page.locator('#workflow-status').getByText(/Preview complete/).waitFor();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download report runbook'}).click();
  const file=await download;
  assert.equal(file.suggestedFilename(),'aaiaw-report-runbook.json');
  return require('node:fs/promises').readFile(await file.path(),'utf8');
}

test('Episode 06: offline weekly runbook exports exact KPI counts without touching the working project',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,slug,'index.html')).href);
  const runbook=await downloadWeeklyRunbook(page);
  assert.deepEqual(Object.keys(JSON.parse(runbook)).sort(),['kind','profile','recipe','schemaVersion']);
  assert.doesNotMatch(runbook, /fictional_sample|001|data:application/);
  const priorRecipe=await page.locator('#workflow-json').inputValue();
  const priorData=await page.locator('#transform-preview').textContent();
  await page.locator('#weekly-runbook').setInputFiles(upload('weekly.json',runbook));
  await page.locator('#weekly-status').getByText(/Runbook loaded/).waitFor();
  await page.locator('#weekly-file').setInputFiles(upload('weekly.csv',fictionalWeek));
  await page.locator('#weekly-status').getByText(/saved layout matches/).waitFor();
  await page.locator('#weekly-metrics').getByText(/Customer satisfaction: sum[(]Positive[)] ÷ sum[(]Surveys[)] × 100/).waitFor();
  assert.equal(await page.locator('#weekly-preview').isEnabled(),false);
  assert.equal(await page.locator('#weekly-result table').count(),0);
  assert.equal(await page.locator('#weekly-export').isVisible(),false);
  await page.locator('#weekly-confirm').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#weekly-preview').evaluate(el=>document.activeElement===el),true);
  await page.keyboard.press('Enter');
  await page.locator('#weekly-status').getByText(/Preview complete: 4 output rows/).waitFor();
  const results=page.getByRole('region',{name:'Weekly metric results'});
  const row=results.getByRole('row').filter({hasText:'Customer satisfaction'}).filter({hasText:'83.33'});
  assert.equal(await row.getByRole('cell',{name:'83.33',exact:true}).count(),1);
  assert.equal(await page.locator('#workflow-json').inputValue(),priorRecipe);
  assert.equal(await page.locator('#transform-preview').textContent(),priorData);
  assert.match(await page.locator('#storage-mode').textContent(),/Storage disabled/);
  const exported=page.waitForEvent('download');
  await page.locator('#weekly-export').click();
  const file=await exported;
  assert.equal(file.suggestedFilename(),'aaiaw-weekly-metrics.xlsx');
  const bytes=await require('node:fs/promises').readFile(await file.path());
  const workbook=await page.evaluate(async data=>{
    const opened=await AAIAWCore.inspectFile(new File([Uint8Array.from(data)],'weekly.xlsx'));
    if(opened.status!=='ok')throw Error('Cannot open output workbook');
    const table=await opened.value.readSelection(opened.value.sheets[0].id);
    if(table.status!=='ok')throw Error('Cannot read output sheet');
    const headers=table.value.rows[0].cells.map(cell=>String(cell.raw));
    const rows=table.value.rows.slice(1).map(row=>Object.fromEntries(headers.map((h,i)=>[h,row.cells[i]?.raw])));
    const row=rows.find(row=>row.Group==='A'&&row['Metric ID']==='csat');
    return [Number(row.Value),Number(row.Numerator),Number(row.Denominator),Number(row.Included)];
  },Array.from(bytes));
  assert.ok(Math.abs(workbook[0] - 10/12*100)<1e-8);
  assert.deepEqual(workbook.slice(1),[10,12,2]);
},{viewport:{width:360,height:800}}));

test('Episode 06: weekly report clears stale output on drift, bad input or replacement',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  const runbook=await downloadWeeklyRunbook(page);
  const status=page.locator('#weekly-status'),source=page.locator('#weekly-file');
  const confirm=page.locator('#weekly-confirm'),preview=page.locator('#weekly-preview');
  const selectReport=()=>page.locator('#weekly-runbook').setInputFiles(upload('weekly.json',runbook));
  const select=data=>source.setInputFiles(upload('same-name.csv',data));
  const waitGood=()=>status.getByText(/saved layout matches/).waitFor();
  const run=async()=>{await confirm.check();await preview.click();};
  await selectReport();
  await page.locator('#weekly-status').getByText(/Runbook loaded/).waitFor();
  await select(fictionalWeek);
  await waitGood();
  await run();
  await status.getByText(/Preview complete/).waitFor();
  for (const data of [
    fictionalWeek.replace('Surveys','Sent'),
    fictionalWeek.replace('Positive,Surveys','Surveys,Positive'),
    fictionalWeek.replace('Hours','Hours,Added')])
  {
    await select(data);
    await status.getByText(/Column headers or their order changed/).waitFor();
    assert.equal(await page.locator('#weekly-export').isVisible(),false);
    assert.equal(await page.locator('#weekly-result table').count(),0);
    assert.equal(await confirm.isChecked(),false);
    assert.equal(await preview.isEnabled(),false);
  }
  await select(fictionalWeek);
  await waitGood(); await run();
  await status.getByText(/Preview complete/).waitFor();
  await select(fictionalWeek.replace('001,A,9,10','001,A,5,10'));
  await waitGood();
  assert.equal(await confirm.isChecked(),false);
  assert.equal(await page.locator('#weekly-result table').count(),0);
  await run();
  await status.getByText(/Preview complete/).waitFor();
  await page.locator('#weekly-result').getByRole('cell',{name:'50.00',exact:true}).first().waitFor();
  const aRows=await page.locator('#weekly-result table tbody tr').allTextContents();
  assert.match(aRows[0],/A.*Customer satisfaction.*50[.]00/);
  assert.doesNotMatch(aRows.join(' '),/83[.]33/);
  await select(fictionalWeek.replace('001,A,9,10','001,A,9,0').replace('002,A,1,2','002,A,1,0'));
  await waitGood(); await run();
  await status.getByText(/denominator/i).waitFor();
  assert.equal(await page.locator('#weekly-export').isVisible(),false);
  assert.equal(await preview.isEnabled(),false);
  await select(fictionalWeek.replace('002,A','001,A'));
  await waitGood(); await run();
  await status.getByText(/unique keys/).waitFor();
  assert.equal(await page.locator('#weekly-export').isVisible(),false);
  assert.equal(await preview.isEnabled(),false);
  await page.locator('#weekly-runbook').setInputFiles(upload('bad.json','{}'));
  await status.getByText(/Choose a Studio report runbook/).waitFor();
  assert.equal(await source.isEnabled(),false);
  assert.equal(await page.locator('#weekly-review').isVisible(),false);
  assert.equal(await page.locator('#weekly-result table').count(),0);
}));

test('Episode 06: weekly report review and results fit both themes at a narrow width',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  const runbook=await downloadWeeklyRunbook(page);
  await page.getByRole('link',{name:'Weekly report',exact:true}).click();
  await page.locator('#weekly-runbook').setInputFiles(upload('weekly.json',runbook));
  await page.locator('#weekly-status').getByText(/Runbook loaded/).waitFor();
  await page.locator('#weekly-file').setInputFiles(upload('weekly.csv',fictionalWeek));
  await page.locator('#weekly-status').getByText(/saved layout matches/).waitFor();
  await page.locator('#weekly-review summary').click();
  await page.locator('#weekly-confirm').check();
  await page.locator('#weekly-preview').click();
  await page.locator('#weekly-status').getByText(/Preview complete/).waitFor();
  for(const theme of ['light','dark']){
    const toggle=page.getByRole('button',{name:'Switch to '+theme+' theme'});
    if(await toggle.count()) await toggle.click();
    assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),theme);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
    assert.ok(await page.locator('#weekly-result').evaluate(el=>el.scrollWidth>el.clientWidth));
    assert.equal(await page.locator('#weekly-result').getAttribute('tabindex'),'0');
  }
},{viewport:{width:360,height:800},colorScheme:'dark'}));

test('Episode 06: a restored standard project cannot create a weekly runbook or invalidate an independent preview',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  const runbook=await downloadWeeklyRunbook(page);
  await page.locator('#weekly-runbook').setInputFiles(upload('weekly.json',runbook));
  await page.locator('#weekly-status').getByText(/Runbook loaded/).waitFor();
  await page.locator('#weekly-file').setInputFiles(upload('this-week.csv',fictionalWeek));
  await page.locator('#weekly-status').getByText(/saved layout matches/).waitFor();
  await page.locator('#weekly-confirm').check();
  await page.locator('#weekly-preview').click();
  await page.locator('#weekly-status').getByText(/Preview complete/).waitFor();

  // Save a transformed dataset, with its original mapping metadata, through the real backup flow.
  await page.locator('#transform-column').selectOption('team');
  await page.locator('#filter-value').fill('A');
  await page.locator('#apply-filter').click();
  await page.locator('#transform-status').getByText(/2 rows/).waitFor();
  const backupStarted=page.waitForEvent('download');
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#download-backup').click();
  const backup=await backupStarted;
  await page.locator('#backup-file').setInputFiles(await backup.path());
  await page.locator('#backup-preview').getByText(/Validated backup/).waitFor();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#restore-backup').click();
  await page.locator('#storage-status').getByText(/Backup restored into memory/).waitFor();
  assert.equal(await page.locator('#weekly-export').isVisible(),true);
  assert.match(await page.locator('#weekly-status').textContent(),/4 output rows/);

  await page.locator('#workflow-file').setInputFiles(upload('recipe.json',JSON.stringify(JSON.parse(runbook).recipe)));
  await page.locator('#workflow-status').getByText(/Recipe loaded for review/).waitFor();
  await page.locator('#preview-workflow').click();
  await page.locator('#workflow-status').getByText(/Preview complete: 2 output rows/).waitFor();
  assert.equal(await page.locator('#weekly-save').isEnabled(),false);
}));

test('Episode 06: an XLSX weekly runbook only accepts the saved worksheet',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,slug,'index.html')).href);
  const csvRunbook=JSON.parse(await downloadWeeklyRunbook(page));
  const fixture=await page.evaluate(async ({runbook,csv})=>{
    const make=async name=>{
      const parsed=AAIAWCore.parseDelimited(csv,'fictional.csv','csv',',');
      const rows=parsed.value.rows.map(row=>row.cells.map((cell,i)=>row.sourceRow>1&&i>1?Number(cell.raw):cell.raw));
      const x=await AAIAWCore.exportReportXlsx({name,headers:rows[0],rows:rows.slice(1)});
      if(x.status!=='ok')throw Error('Could not build sample XLSX');
      const zip=await JSZip.loadAsync(x.value);
      const workbook=await zip.file('xl/workbook.xml').async('string');
      zip.file('xl/workbook.xml',workbook.replace('name="Report"','name="'+name+'"'));
      return zip.generateAsync({type:'uint8array'});
    };
    const exact=await make('Weekly data'), wrong=await make('Other worksheet');
    const opened=await AAIAWCore.inspectFile(new File([exact],'weekly.xlsx'));
    const table=await opened.value.readSelection(opened.value.sheets[0].id);
    const profile=AAIAWCore.createImportProfile(table.value,1,runbook.profile.mappings.map(m=>({id:m.targetFieldId,label:m.observedHeader,required:true})),runbook.profile.mappings);
    if(profile.status!=='ok')throw Error('Could not create fixture mapping');
    return {exact:Array.from(exact),wrong:Array.from(wrong),runbook:JSON.stringify({...runbook,profile:profile.value})};
  },{runbook:csvRunbook,csv:fictionalWeek});
  await page.locator('#weekly-runbook').setInputFiles(upload('weekly.json',fixture.runbook));
  await page.locator('#weekly-status').getByText(/Runbook loaded/).waitFor();
  await page.locator('#weekly-file').setInputFiles(upload('weekly.xlsx',fixture.wrong));
  await page.locator('#weekly-status').getByText(/file format or worksheet changed/).waitFor();
  assert.equal(await page.locator('#weekly-confirm').isEnabled(),false);
  await page.locator('#weekly-file').setInputFiles(upload('weekly.xlsx',fixture.exact));
  await page.locator('#weekly-status').getByText(/saved layout matches/).waitFor();
  await page.locator('#weekly-config').getByText(/worksheet Weekly data/).waitFor();
  await page.locator('#weekly-confirm').check();
  await page.locator('#weekly-preview').click();
  await page.getByRole('region',{name:'Weekly metric results'}).getByRole('cell',{name:'83.33',exact:true}).waitFor();
}));


test('Episode 06: weekly report refuses ambiguous mapped headings without changing standard Studio',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+slug+'/');
  const runbook=JSON.parse(await downloadWeeklyRunbook(page));
  for (const header of ['positive','']) {
    const profile={...runbook.profile,headerSignature:[...runbook.profile.headerSignature],mappings:runbook.profile.mappings.map(m=>({...m}))};
    profile.headerSignature[3]=header;
    profile.mappings[3].observedHeader=header;
    await page.locator('#weekly-runbook').setInputFiles(upload('ambiguous.json',JSON.stringify({...runbook,profile})));
    await page.locator('#weekly-status').getByText(/unique, nonblank heading/).waitFor();
    assert.equal(await page.locator('#weekly-file').isEnabled(),false);
    assert.equal(await page.locator('#apply-workflow').isEnabled(),true);
  }
}));
