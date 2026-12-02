'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {root,withPage,getBase}=require('../../development/tests/browser-harness.cjs');
const slug='06-Performance-Management-Studio';
test('Episode 06: public entry screen, both theme directions, offline workflow and export',()=>withPage(async(page,context)=>{
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,slug,'index.html')).href);
  await page.getByRole('heading',{name:'Performance Management Studio',exact:true}).waitFor();
  assert.equal(await page.locator('#run-check').count(),0);
  await page.getByRole('button',{name:'Switch to light theme'}).click();
  assert.equal(await page.locator('body').evaluate(b=>b.classList.contains('light-theme')),true);
  await page.getByRole('button',{name:'Switch to dark theme'}).click();
  assert.equal(await page.locator('body').evaluate(b=>b.classList.contains('light-theme')),false);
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
