'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {pathToFileURL} = require('node:url');
const {root, withPage, getBase} = require('../../development/tests/browser-harness.cjs');

const route = '/07-Can-We-Cover-It/';
const file = path.join(root, route, 'index.html');
const open = (page) => page.goto(getBase() + route);
const text = (page, selector) => page.locator(selector).textContent();

require('./model.cjs');

test('Episode 07 hosted flow compares a move and help, and exports the decision', async () => withPage(async (page) => {
  await open(page);
  assert.equal(await text(page,'#baseline-gap'),'6 h');
  assert.equal(await text(page,'#scenario-spare'),'2 h');
  const move = page.getByRole('button',{name:'Move 2 h from Thursday to Friday'});
  await move.focus();
  await page.keyboard.press('Enter');
  assert.equal(await text(page,'#baseline-gap'),'6 h');
  assert.equal(await text(page,'#scenario-gap'),'4 h');
  await page.getByRole('button',{name:'Add 4 h of help in Thursday'}).click();
  assert.equal(await text(page,'#scenario-gap'),'0 h');
  assert.match(await page.locator('#brief').inputValue(),/move 2 h from Thursday to Friday; add 4 h of help in Thursday/);
  const [download] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download .txt'}).click()]);
  assert.equal(download.suggestedFilename(),'AAIAW-07-decision-brief.txt');
  assert.match(await fs.readFile(await download.path(),'utf8'),/Ask: confirm the trade-offs/);
  await page.getByRole('button',{name:'Remove change 2'}).click();
  await page.getByRole('button',{name:'Defer 4 h from Thursday'}).click();
  assert.match(await page.locator('#brief').inputValue(),/defer 4 h of Thursday work past the deadline/);
  assert.equal(await text(page,'#deferred-hours'),'4 h');
  assert.match(await text(page,'#headline'),/Fits only if 4 h/);
  assert.match(await page.locator('#brief').inputValue(),/agree a new due date/);
  assert.equal(await text(page,'#scenario-gap'),'0 h');
}));

test('Episode 07 validation disables stale decisions and treats labels as plain text', async () => withPage(async (page) => {
  await open(page);
  const cap=page.getByRole('textbox',{name:'Available h, period 1'});
  await cap.fill('-3');
  assert.equal(await cap.getAttribute('aria-invalid'),'true');
  assert.match(await text(page,'#input-error'),/Enter 0 to 9,999/);
  assert.equal(await page.getByRole('button',{name:'Copy brief'}).isDisabled(),true);
  assert.equal(await page.locator('#brief').inputValue(),'');
  await cap.fill('14,5');
  assert.equal(await cap.getAttribute('aria-invalid'),null);
  assert.equal(await text(page,'#baseline-gap'),'3.5 h');
  await page.getByRole('textbox',{name:'Period, period 1'}).fill('<img src=x>');
  assert.equal(await page.locator('#results img').count(),0);
  assert.match(await text(page,'#results'),/<img src=x>/);
  await page.getByRole('textbox',{name:'Period, period 1'}).fill('Friday');
  assert.match(await text(page,'#input-error'),/different period label/);
  assert.equal(await page.getByRole('button',{name:'Download .txt'}).isDisabled(),true);
  await page.getByRole('textbox',{name:'Period, period 1'}).fill('Thursday');
  await page.getByRole('button',{name:'Add change'}).click();
  await page.getByRole('combobox',{name:'Change type 1'}).selectOption('move');
  await page.getByRole('textbox',{name:'Hours, change 1'}).fill('8');
  assert.match(await text(page,'#a-0-error'),/Only 6 h/);
  assert.equal(await page.locator('#brief').inputValue(),'');
}));

test('Episode 07 works as an extracted single file with network blocked', async () => {
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'aaiaw-07-'));
  const local=path.join(temp,'Can-We-Cover-It.html');
  await fs.copyFile(file,local);
  try {
    await withPage(async (page, context) => {
      await context.route(/^https?:\/\//,route=>route.abort());
      await page.goto(pathToFileURL(local).href);
      assert.equal(await text(page,'#scenario-gap'),'6 h');
      const leaving=()=>page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
      assert.equal(await leaving(),false);
      await page.getByRole('button',{name:'Move 2 h from Thursday to Friday'}).click();
      assert.equal(await leaving(),true);
      assert.equal(await text(page,'#scenario-gap'),'4 h');
      await page.evaluate(() => {
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw new Error('test denial');}}});
      });
      await page.getByRole('button',{name:'Copy brief'}).click();
      await page.getByText('Copy didn’t go through automatically.',{exact:false}).waitFor();
      assert.equal(await page.locator('#brief').evaluate((x)=>x.selectionEnd-x.selectionStart), (await page.locator('#brief').inputValue()).length);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2),true);
      const accept=dialog=>dialog.accept();
      page.on('dialog',accept);
      try {await page.reload();} finally {page.off('dialog',accept);}
      assert.equal(await text(page,'#scenario-gap'),'6 h','reload resets in-memory changes');
      assert.equal(await leaving(),false);
    }, {viewport:{width:360,height:800}});
  } finally {await fs.rm(temp,{recursive:true,force:true});}
});

test('Episode 07 guides multiple short periods and identifies the invalid move field', async () => withPage(async (page) => {
  await open(page);
  await page.getByRole('textbox',{name:'Available h, period 2'}).fill('20');
  assert.match(await text(page,'#verdict-detail'),/Thursday: 6 h, Friday: 2 h/);
  await page.getByRole('button',{name:'Add 6 h of help in Thursday'}).click();
  assert.equal(await text(page,'#scenario-gap'),'2 h');
  await page.getByRole('button',{name:'Add 2 h of help in Friday'}).click();
  assert.equal(await text(page,'#scenario-gap'),'0 h');
  await page.getByRole('combobox',{name:'Change type 1'}).selectOption('move');
  const to = page.getByRole('combobox',{name:'Later period, change 1'});
  await to.selectOption('0');
  assert.equal(await to.getAttribute('aria-invalid'),'true');
  assert.equal(await to.getAttribute('aria-describedby'),'a-0-error');
  assert.equal(await page.getByRole('textbox',{name:'Hours, change 1'}).getAttribute('aria-invalid'),null);
  assert.equal(await page.getByRole('button',{name:'Copy brief'}).isDisabled(),true);
  await to.selectOption('1');
  assert.equal(await to.getAttribute('aria-invalid'),null);
  assert.match(await text(page,'#verdict-detail'),/Friday: 6 h/);
}));

const card=(page,key)=>page.locator('.alternative-card[data-plan="'+key+'"]');
const metric=(page,key,name)=>card(page,key).locator('dl div').filter({hasText:name}).locator('dd').textContent();
const planButton=(page,key)=>page.locator('#edit-plan-'+key);

test('Episode 07 compares independent named plans offline and exports the active brief only',()=>withPage(async(page,context)=>{
  await context.route(/^https?:\/\//,route=>route.abort());
  await page.goto(pathToFileURL(file).href);
  await context.setOffline(true);
  assert.equal(await page.locator('#alternatives-comparison').isVisible(),false);
  await page.getByRole('button',{name:'Move 2 h from Thursday to Friday'}).click();
  await page.getByRole('button',{name:'Copy into a second plan'}).click();
  const name=page.getByRole('textbox',{name:'Active plan name'});
  assert.equal(await name.evaluate(el=>el===document.activeElement),true);
  await name.fill('Defer work');
  await page.getByRole('button',{name:'Defer 4 h from Thursday'}).click();
  await planButton(page,'a').click();
  assert.equal(await planButton(page,'a').getAttribute('aria-pressed'),'true');
  await name.fill('Ask for help');
  await page.getByRole('button',{name:'Add 4 h of help in Thursday'}).click();
  assert.equal(await card(page,'a').getByRole('heading').textContent(),'Plan A · Ask for help');
  assert.equal(await card(page,'b').getByRole('heading').textContent(),'Plan B · Defer work');
  assert.deepEqual(await Promise.all(['Remaining shortfall','Extra help','Deferred past deadline'].map(m=>metric(page,'a',m))),['0 h','4 h','0 h']);
  assert.deepEqual(await Promise.all(['Remaining shortfall','Extra help','Deferred past deadline'].map(m=>metric(page,'b',m))),['0 h','0 h','4 h']);
  assert.match(await page.locator('#brief').inputValue(),/^Plan A · Ask for help\n/);
  await planButton(page,'b').click();
  assert.match(await page.locator('#period-scope').textContent(),/Plan B · Defer work/);
  const dl=page.waitForEvent('download');await page.locator('#download-brief').click();
  const written=await fs.readFile(await (await dl).path(),'utf8');
  assert.match(written,/^Plan B · Defer work\n/);
  assert.match(written,/agree a new due date/);
  assert.doesNotMatch(written,/Ask for help/);
  await page.getByRole('textbox',{name:'Hours, change 1'}).fill('1');
  assert.equal(await metric(page,'b','Remaining shortfall'),'1 h');
  assert.equal(await metric(page,'a','Remaining shortfall'),'0 h');
  await planButton(page,'a').click();
  assert.equal(await page.getByRole('textbox',{name:'Hours, change 1'}).inputValue(),'2');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
},{viewport:{width:360,height:800}}));

test('Episode 07 hides stale results until recalculated and isolates invalid actions',()=>withPage(async page=>{
  await open(page);
  await page.getByRole('button',{name:'Move 2 h from Thursday to Friday'}).click();
  await page.getByRole('button',{name:'Copy into a second plan'}).click();
  await page.getByRole('button',{name:'Defer 4 h from Thursday'}).click();
  await planButton(page,'a').click();
  await page.getByRole('button',{name:'Add 4 h of help in Thursday'}).click();
  await page.getByRole('textbox',{name:'Available h, period 1'}).fill('11');
  assert.equal(await page.locator('.alternative-card dl').count(),0);
  assert.equal(await page.locator('#period-results').isVisible(),false);
  await planButton(page,'b').click();
  assert.equal(await page.locator('#brief').inputValue(),'');
  assert.equal(await page.locator('#download-brief').isDisabled(),true);
  await page.getByRole('button',{name:'Recalculate both plans'}).click();
  assert.equal(await metric(page,'a','Remaining shortfall'),'1 h');
  assert.equal(await metric(page,'b','Remaining shortfall'),'1 h');
  await page.getByRole('textbox',{name:'Hours, change 2'}).fill('9');
  assert.match(await card(page,'b').textContent(),/Fix this plan/);
  assert.equal(await card(page,'b').locator('dl').count(),0);
  assert.equal(await metric(page,'a','Extra help'),'4 h');
  assert.equal(await page.locator('#brief').inputValue(),'');
  await planButton(page,'a').click();
  assert.match(await page.locator('#brief').inputValue(),/1 h still short/);
}));

test('Episode 07 never retargets moves in either plan after removing and readding a period',()=>withPage(async page=>{
  await open(page);
  await page.getByRole('button',{name:'Move 2 h from Thursday to Friday'}).click();
  await page.getByRole('button',{name:'Copy into a second plan'}).click();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Remove last period'}).click();
  await page.getByRole('button',{name:'Add period'}).click();
  await page.getByRole('textbox',{name:'Period, period 2'}).fill('Friday');
  await page.getByRole('textbox',{name:'Available h, period 2'}).fill('2');
  await page.getByRole('button',{name:'Recalculate both plans'}).click();
  assert.equal(await page.locator('.alternative-card dl').count(),0);
  const destination=page.getByRole('combobox',{name:'Later period, change 1'});
  assert.equal(await destination.inputValue(),'');
  assert.match(await page.locator('#a-0-error').textContent(),/period was removed/);
  await destination.selectOption({label:'Friday'});
  assert.equal(await metric(page,'b','Remaining shortfall'),'4 h');
  await planButton(page,'a').click();
  assert.equal(await destination.inputValue(),'');
  assert.equal(await page.locator('#copy-brief').isDisabled(),true);
}));

test('Episode 07 keeps both named plans readable at phone width in either theme',()=>withPage(async page=>{
  await open(page);
  await page.getByRole('button',{name:'Copy into a second plan'}).click();
  await page.getByRole('textbox',{name:'Active plan name'}).fill('LongAlternativeNameWithoutSpaces');
  for(const name of ['light','dark']){
    const toggle=page.getByRole('button',{name:'Switch to '+name+' theme'});if(await toggle.count())await toggle.click();
    assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),name);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    assert.equal(await card(page,'b').getByRole('heading').textContent(),'Plan B · LongAlternativeNameWithoutSpaces');
  }
},{viewport:{width:360,height:800},colorScheme:'dark'}));

test('Episode 07 discards the second plan only on confirmation and ignores outdated copy feedback',()=>withPage(async page=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>new Promise((_resolve,reject)=>{
      window.finishOldBrief=()=>reject(Error('test clipboard denial'));
    })}});
  });
  await open(page);
  await page.getByRole('button',{name:'Copy into a second plan'}).click();
  await page.getByRole('textbox',{name:'Active plan name'}).fill('Second alternative');
  await page.locator('#copy-brief').click();
  await page.waitForFunction(()=>typeof window.finishOldBrief==='function');
  await planButton(page,'a').click();
  await page.evaluate(()=>window.finishOldBrief());
  assert.equal(await planButton(page,'a').evaluate(el=>el===document.activeElement),true);
  assert.equal(await page.locator('#copy-state').textContent(),'');
  assert.match(await page.locator('#brief').inputValue(),/^Plan A\n/);
  page.once('dialog',dialog=>dialog.dismiss());
  await page.getByRole('button',{name:'Remove second plan'}).click();
  assert.match(await card(page,'b').textContent(),/Second alternative/);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Remove second plan'}).click();
  assert.equal(await page.locator('#alternatives-comparison').isVisible(),false);
  assert.match(await page.locator('#brief').inputValue(),/^Decision:/);
}));
