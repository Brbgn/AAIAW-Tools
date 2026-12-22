'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {root,withPage,getBase}=require('../../development/tests/browser-harness.cjs');
const registry=require('../../development/config/apps.json');
const fs=require('node:fs/promises');
const path=require('node:path');
const meeting=registry.find(a=>a.episode===5).slug;
async function createWorkspace(page,name) {
  page.once('dialog', dialog => dialog.accept(name));
  await page.locator('#newspace').click();
  await page.waitForFunction(value => [...document.querySelector('#workspace').options].some(o=>o.text===value && o.selected),name);
}
async function section(page,name) {await page.locator('#nav').getByRole('button',{name,exact:true}).click()}
test('Meeting: three real example imports, search, manual amendments and backup', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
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

test('Meeting: accepted AI proposals retain the right action in history without changing the follow-up',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+meeting+'/');
  await section(page,'Data');
  const previousEvidence='Lee will check intake.';
  const previousText='Accept: Intake check | Current: Lee, No deadline, Open | Evidence: '+previousEvidence;
  const previousChange={text:previousText,status:'Open'};
  const previousHistory={date:'2026-12-01',text:previousText};
  const item=id=>({id,title:'Intake check',owner:'Lee',due:'',status:'Open',kind:'Action',evidence:previousEvidence,updated:'2026-12-01'});
  const oldBackup={version:1,active:'legacy-shift',spaces:[{
    id:'legacy-shift',name:'Fictional audit',items:[item('A-001'),item('A-002')],
    meetings:[{id:'legacy-meeting',date:'2026-12-01',notes:previousEvidence,changes:[previousChange]}],
    history:[previousHistory]
  }]};
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#restore').setInputFiles({name:'fictional-previous-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(oldBackup))});
  await page.getByText('Backup restored.',{exact:true}).waitFor();
  await section(page,'New meeting');
  const date='2026-12-09';
  const renameQuote='Lee: Rename the second intake check to Handover refresh.';
  const addQuote='Lee will add a returns checklist.';
  await page.locator('#date').fill(date);
  await page.locator('#notes').fill(renameQuote+'\n'+addQuote);
  await page.locator('#prompt').click();
  const context=(await page.locator('#promptout').inputValue()).match(/"context":"([^"]+)"/)[1];
  await page.locator('#response').fill(JSON.stringify({context,proposals:[
    {op:'update',id:'A-002',title:'Handover refresh',owner:'Lee',due:'',status:'Open',kind:'Action',evidence:renameQuote},
    {op:'new',id:'',title:'Returns checklist',owner:'Lee',due:'',status:'Open',kind:'Action',evidence:addQuote}
  ]}));
  await page.locator('#import').click();
  assert.equal(await page.locator('[data-choice]').count(),2);
  for(const select of await page.locator('[data-choice]').all())await select.selectOption('Accept');
  await page.locator('#apply').click();
  await page.getByText('Meeting recorded. Approved changes applied.',{exact:true}).waitFor();
  await section(page,'Tracker');
  await page.getByRole('button',{name:'Edit Intake check (A-001)',exact:true}).waitFor();
  await page.getByRole('button',{name:'Edit Handover refresh (A-002)',exact:true}).waitFor();
  await page.getByRole('button',{name:'Edit Returns checklist (A-003)',exact:true}).waitFor();
  const renamedText='Accept: Handover refresh | Previous: Lee, No deadline, Open | Current: Lee, No deadline, Open | Evidence: '+renameQuote;
  const addedText='Accept: Returns checklist | Current: Lee, No deadline, Open | Evidence: '+addQuote;
  await section(page,'Agenda & email');
  const expectedEmail=[
    'Subject: Fictional audit follow-up | '+date,'','Hello team,','','Confirmed meeting updates:',
    '- '+renamedText.slice('Accept: '.length),'- '+addedText.slice('Accept: '.length),'','Unconfirmed suggestions:',
    'None.','','Please review the updates and flag any corrections.','','Thank you.'
  ].join('\n');
  assert.equal(await page.locator('#email').inputValue(),expectedEmail);
  const renameAudit='Record ID: A-002 · Previous title: Intake check | '+renamedText;
  const addAudit='Record ID: A-003 | '+addedText;
  async function checkHistory(){
    await section(page,'History');
    const meetings=page.locator('#view details');
    await meetings.nth(0).locator('summary').click();
    await meetings.nth(1).locator('summary').click();
    assert.deepEqual(await meetings.nth(0).locator('p').allTextContents(),[renameAudit,addAudit]);
    assert.deepEqual(await meetings.nth(1).locator('p').allTextContents(),[previousText]);
    assert.deepEqual(await page.locator('#view .panel').nth(1).locator('p').allTextContents(),[
      date+' · '+addAudit,date+' · '+renameAudit,'2026-12-01 · '+previousText
    ]);
  }
  await checkHistory();
  await page.reload();
  await checkHistory();
  await section(page,'Data');
  const exported=page.waitForEvent('download');
  await page.locator('#backup').click();
  const backup=JSON.parse(await fs.readFile(await (await exported).path(),'utf8'));
  assert.equal(backup.version,1);
  const room=backup.spaces[0];
  assert.deepEqual(room.meetings[0].changes,[previousChange]);
  assert.deepEqual(room.history[0],previousHistory);
  assert.deepEqual(room.meetings[1].changes[0],{text:renamedText,status:'Open',recordAudit:{recordId:'A-002',previousTitle:'Intake check'}});
  assert.deepEqual(room.history[1],{date,text:renamedText,recordAudit:{recordId:'A-002',previousTitle:'Intake check'}});
  assert.deepEqual(room.meetings[1].changes[1],{text:addedText,status:'Open',recordAudit:{recordId:'A-003'}});
}));

test('Meeting: cancel workspace switch and keep an unsaved draft', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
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

test('Meeting: keyboard keeps its place when changing sections', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await page.locator('#demo').click();
  const nav=page.locator('#nav');
  const current=nav.getByRole('button',{name:'New meeting',exact:true});
  await nav.getByRole('button',{name:'Dashboard',exact:true}).focus();
  await page.keyboard.press('Tab');
  assert.equal(await current.evaluate(el=>document.activeElement===el),true);
  await page.keyboard.press('Enter');
  assert.equal(await current.getAttribute('aria-pressed'),'true');
  assert.equal(await current.evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.locator('#notes').isVisible(),true);
  await page.keyboard.press('Tab');
  const next=nav.getByRole('button',{name:'Review',exact:true});
  assert.equal(await next.evaluate(el=>document.activeElement===el),true);
}));

test('Meeting: the latest file selection wins when reads complete out of order', async () => withPage(async page => {
  await page.addInitScript(() => {
    const nativeText=File.prototype.text;
    const pending=new Map();
    File.prototype.text=function() {
      if (!this.name.startsWith('queued-')) return nativeText.call(this);
      return new Promise((resolve,reject) => pending.set(this.name,{resolve,reject}));
    };
    window.settleUpload=(name,value,error=false) => {
      const read=pending.get(name);
      pending.delete(name);
      if (error) read.reject(new Error(value));
      else read.resolve(value);
    };
  });
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Fictional upload test');
  await section(page,'New meeting');
  const select=(id,name) => page.locator(id).setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from('Fictional example')});
  await select('#textfile','queued-old.txt');
  await select('#textfile','queued-new.txt');
  await select('#jsonfile','queued-response.json');
  await page.evaluate(() => {
    window.settleUpload('queued-old.txt','Older notes');
    window.settleUpload('queued-response.json','Independent response');
    window.settleUpload('queued-new.txt','Latest notes');
  });
  assert.equal(await page.locator('#notes').inputValue(),'Latest notes');
  assert.equal(await page.locator('#response').inputValue(),'Independent response');

  await select('#textfile','queued-obsolete.txt');
  await select('#textfile','queued-current.txt');
  await page.evaluate(() => {
    window.settleUpload('queued-current.txt','Current notes');
    window.settleUpload('queued-obsolete.txt','Superseded read failed',true);
  });
  assert.equal(await page.locator('#notes').inputValue(),'Current notes');
  assert.doesNotMatch(await page.locator('#notice').textContent(),/Superseded read failed/);

  await select('#textfile','queued-manual.txt');
  await page.locator('#notes').fill('Manual edit after selection');
  await page.evaluate(() => window.settleUpload('queued-manual.txt','Delayed notes'));
  assert.equal(await page.locator('#notes').inputValue(),'Manual edit after selection');
}));

test('Meeting: changing tracker filters preserves keyboard focus', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await page.locator('#demo').click();
  await section(page,'Tracker');
  for (const [id,value] of [['#statusfilter','Open'],['#kindfilter','Action']]) {
    const filter=page.locator(id);
    await filter.focus();
    await filter.selectOption(value);
    assert.equal(await filter.evaluate(el=>document.activeElement===el),true);
  }
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#add').evaluate(el=>document.activeElement===el),true);
}));

test('Meeting: saving an edit restores focus or returns to the filter if the row is gone', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await page.locator('#demo').click();
  await section(page,'Tracker');
  await page.locator('#statusfilter').selectOption('Open');
  const edit=page.locator('tbody tr:visible [data-record]').first();
  await edit.focus();
  await page.keyboard.press('Enter');
  await page.locator('#recordowner').fill('Fictional facilitator');
  await page.locator('#recordform button[type=submit]').click();
  assert.equal(await edit.evaluate(el=>document.activeElement===el),true);
  await page.keyboard.press('Enter');
  await page.locator('#recordstatus').selectOption('Completed');
  await page.locator('#recordform button[type=submit]').click();
  assert.equal(await page.locator('#statusfilter').evaluate(el=>document.activeElement===el),true);
}));

test('Meeting: saving a proposal edit returns focus to that proposal', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Fictional proposal test');
  await section(page,'New meeting');
  await page.locator('#date').fill('2026-11-27');
  await page.locator('#notes').fill(await fs.readFile(path.join(root,meeting,'examples','01-meeting-transcript.txt'),'utf8'));
  await page.locator('#response').fill(await fs.readFile(path.join(root,meeting,'examples','01-ai-response.json'),'utf8'));
  await page.locator('#import').click();
  const edit=page.locator('[data-edit="0"]');
  await edit.focus();
  await page.keyboard.press('Enter');
  await page.locator('#recordowner').fill('Fictional facilitator');
  await page.locator('#recordform button[type=submit]').click();
  assert.equal(await edit.evaluate(el=>document.activeElement===el),true);
}));

test('Meeting: assistive technology can distinguish record and proposal edit controls', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Fictional labels test');
  await section(page,'New meeting');
  await page.locator('#date').fill('2026-11-27');
  await page.locator('#notes').fill(await fs.readFile(path.join(root,meeting,'examples','01-meeting-transcript.txt'),'utf8'));
  const response=JSON.parse(await fs.readFile(path.join(root,meeting,'examples','01-ai-response.json'),'utf8'));
  await page.locator('#response').fill(JSON.stringify(response));
  await page.locator('#import').click();
  for (const [i,proposal] of response.proposals.entries()) {
    assert.equal(await page.getByRole('button',{name:'Edit proposal '+(i+1)+': '+proposal.title,exact:true}).count(),1);
  }
  for (const select of await page.locator('[data-choice]').all()) await select.selectOption('Accept');
  await page.locator('#apply').click();
  await section(page,'Tracker');
  assert.equal(await page.getByRole('columnheader',{name:'Actions',exact:true}).count(),1);
  for (const [i,proposal] of response.proposals.entries()) {
    const id='A-'+String(i+1).padStart(3,'0');
    assert.equal(await page.getByRole('button',{name:'Edit '+proposal.title+' ('+id+')',exact:true}).count(),1);
  }
}));

test('Meeting: CSV export can include only the records shown by search and filters', async () => withPage(async page => {
  await page.goto(getBase()+'/'+meeting+'/');
  await page.locator('#demo').click();
  await section(page,'Tracker');
  await page.locator('#statusfilter').selectOption('Completed');
  await page.locator('#kindfilter').selectOption('Action');
  await page.locator('#search').fill('repeat contact');
  assert.equal(await page.locator('tbody tr:visible').count(),1);
  const filtered=page.getByRole('button',{name:'Export shown records (CSV)',exact:true});
  assert.equal(await filtered.count(),1);
  const visibleDownload=page.waitForEvent('download');
  await filtered.click({timeout:2000});
  const visible=await visibleDownload;
  assert.equal(visible.suggestedFilename(),'action-tracker-filtered.csv');
  const visibleLines=(await fs.readFile(await visible.path(),'utf8')).split('\r\n');
  assert.equal(visibleLines.length,2);
  assert.match(visibleLines[1],/Repeat contact analysis/);
  assert.doesNotMatch(visibleLines[1],/staffing|onboarding|training/i);

  const fullDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export all records (CSV)',exact:true}).click();
  const full=await fullDownload;
  assert.equal(full.suggestedFilename(),'action-tracker.csv');
  assert.equal((await fs.readFile(await full.path(),'utf8')).split('\r\n').length,5);
  await page.locator('#search').fill('no matching fictional record');
  assert.equal(await filtered.isEnabled(),false);
  assert.equal(await page.getByRole('button',{name:'Export all records (CSV)',exact:true}).isEnabled(),true);
}));

test('Meeting: only the latest backup can request a workspace replacement', async () => withPage(async page => {
  await page.addInitScript(() => {
    const originalText=File.prototype.text;
    const pending=new Map();
    File.prototype.text=function() {
      if (!this.name.startsWith('queued-backup-')) return originalText.call(this);
      return new Promise(resolve=>pending.set(this.name,resolve));
    };
    window.confirmations=[];
    window.confirm=message=>{window.confirmations.push(message);return true};
    window.finishBackup=(name,id)=>pending.get(name)(JSON.stringify({
      version:1,active:id,spaces:[{id,name:id,items:[],meetings:[],history:[]}]
    }));
  });
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Current fictional workspace');
  await section(page,'Data');
  const select=name=>page.locator('#restore').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from('{}')});
  await select('queued-backup-old.json');
  await select('queued-backup-latest.json');
  await page.evaluate(()=>window.finishBackup('queued-backup-latest.json','latest-fictional'));
  await page.waitForFunction(()=>document.querySelector('#workspace').value==='latest-fictional');
  await page.evaluate(()=>window.finishBackup('queued-backup-old.json','older-fictional'));
  assert.equal(await page.locator('#workspace').inputValue(),'latest-fictional');
  const confirmations=await page.evaluate(()=>window.confirmations);
  assert.equal(confirmations.length,1);
  assert.match(confirmations[0],/queued-backup-latest\.json/);
  assert.match(confirmations[0],/discard any unsaved meeting draft/);

  await select('queued-backup-left-data.json');
  await section(page,'Dashboard');
  await page.evaluate(()=>window.finishBackup('queued-backup-left-data.json','not-selected'));
  assert.equal(await page.locator('#workspace').inputValue(),'latest-fictional');
  assert.equal((await page.evaluate(()=>window.confirmations)).length,1);
}));

test('Meeting: empty workspace control explains how to start', async () => withPage(async page => {
  await page.goto(getBase()+'/05-Meeting-Intelligence-Tracker/');
  const workspace = page.getByRole('combobox',{name:'Workspace'});
  assert.equal(await workspace.isDisabled(),true);
  assert.equal(await workspace.locator('option').textContent(),'No workspace yet');
  await page.getByRole('button',{name:'Try demo',exact:true}).click();
  assert.equal(await workspace.isEnabled(),true);
  assert.notEqual(await workspace.inputValue(),'');
}));

test('Meeting: failed browser save guards in-memory work until a later save succeeds',async()=>withPage(async page=>{
  await page.goto(getBase()+'/'+meeting+'/');
  const leaving=()=>page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
  await createWorkspace(page,'Saved fictional workspace');
  assert.equal(await leaving(),false);
  await page.evaluate(()=>{
    const descriptor=Object.getOwnPropertyDescriptor(Storage.prototype,'setItem');
    const write=descriptor.value;
    window.restoreTestStorage=()=>Object.defineProperty(Storage.prototype,'setItem',descriptor);
    Storage.prototype.setItem=function(key,value){
      if(key==='aaiaw.meeting.v1')throw new Error('Test storage unavailable');
      return write.call(this,key,value);
    };
  });
  await createWorkspace(page,'In-memory fictional workspace');
  await page.getByText('Changes are not saved to browser storage.',{exact:true}).waitFor();
  assert.equal(await leaving(),true);
  await page.evaluate(()=>window.restoreTestStorage());
  await createWorkspace(page,'Storage available again');
  assert.equal(await leaving(),false);
}));

async function openManual(page,date,notes){
  await section(page,'New meeting');
  await page.locator('#date').fill(date);
  await page.locator('#notes').fill(notes);
  await page.locator('#manual-details summary').click();
}
const submitManual=page=>page.getByRole('button',{name:'Review manual proposal'}).click();

test('Meeting: manual proposal records a new action and its exact quote only after approval',()=>withPage(async(page,context)=>{
  const {pathToFileURL}=require('node:url');
  await context.setOffline(true);
  await page.goto(pathToFileURL(path.join(root,meeting,'index.html')).href);
  await createWorkspace(page,'Fictional weekly sync');
  const quote='Lea will review the handover checklist.';
  await openManual(page,'2026-12-10',quote+'\nNext topic: staffing.');
  await page.locator('#manual-target').selectOption('new');
  await page.locator('#manual-title').fill('Review the handover checklist');
  await page.locator('#manual-owner').fill('Lea');
  await page.locator('#manual-due').fill('2026-12-12');
  await page.locator('#manual-state').selectOption('Open');
  await page.locator('#manual-quote').fill('Incorrect quotation.');
  await submitManual(page);
  await page.locator('#manual-status').getByText(/exact, continuous quote/).waitFor();
  await page.locator('#notes').evaluate((node,n)=>node.setSelectionRange(0,n),quote.length);
  await page.getByRole('button',{name:'Use selected notes text'}).click();
  assert.equal(await page.locator('#manual-quote').inputValue(),quote);
  await submitManual(page);
  assert.equal(await page.locator('#view h2').evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.locator('[data-choice]').inputValue(),'Pending');
  await page.locator('#apply').click();
  await page.locator('#notice').getByText('Review every proposal first.').waitFor();
  await section(page,'Tracker');
  assert.equal(await page.locator('tbody tr').count(),0);
  await section(page,'Review');
  assert.equal(await page.locator('#view pre').textContent(),quote);
  await page.locator('[data-choice]').selectOption('Accept');
  await page.locator('#apply').click();
  await page.locator('#notice').getByText(/Meeting recorded/).waitFor();
  await section(page,'Tracker');
  assert.match(await page.locator('tbody').textContent(),/Review the handover checklist.*A-001.*Lea.*2026-12-12/);
  await section(page,'History');
  await page.locator('#view details summary').click();
  assert.match(await page.locator('#view details').innerText(),/Source: Manual proposal · A-001/);
  assert.match(await page.locator('#view details').innerText(),/Evidence: Lea will review the handover checklist/);
  await section(page,'Data');
  const exported=page.waitForEvent('download');await page.locator('#backup').click();
  const backup=JSON.parse(await fs.readFile(await (await exported).path(),'utf8'));
  assert.equal(backup.version,1);
  assert.equal(backup.spaces[0].items[0].evidence,quote);
  assert.equal(backup.spaces[0].meetings[0].date,'2026-12-10');
  assert.deepEqual(Object.keys(backup.spaces[0].meetings[0].changes[0]).sort(),['status','text']);
},{viewport:{width:360,height:800}}));

test('Meeting: manual updates reject a changed record and a rejected proposal leaves the tracker untouched',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+meeting+'/');
  await page.locator('#demo').click();
  await openManual(page,'2099-12-11','Daniel will reopen the staffing review.');
  const choose=async()=>{
    await page.locator('#manual-target').selectOption('action:A-002');
    await page.locator('#manual-state').selectOption('Open');
    await page.locator('#manual-quote').fill('Daniel will reopen the staffing review.');
    await submitManual(page);
  };
  await choose();
  assert.match(await page.locator('#view').textContent(),/Current: Staffing review · Action · Daniel/);
  await page.locator('[data-choice]').selectOption('Accept');
  await section(page,'Tracker');
  await page.getByRole('button',{name:'Edit Staffing review (A-002)',exact:true}).click();
  await page.locator('#recordowner').fill('Fictional lead');
  await page.locator('#recordform button[type=submit]').click();
  await section(page,'Review');
  await page.locator('#apply').click();
  await page.locator('#notice').getByText(/Records or notes changed/).waitFor();
  await submitManual(page);
  await page.locator('#manual-status').getByText(/changed since you selected it/).waitFor();
  await choose();
  await page.locator('[data-choice]').selectOption('Reject');
  await page.locator('#apply').click();
  await page.locator('#notice').getByText(/Meeting recorded/).waitFor();
  await section(page,'Tracker');
  const row=page.locator('tbody tr').filter({hasText:'A-002'});
  assert.match(await row.textContent(),/Fictional lead.*Completed/);
  await section(page,'History');
  await page.locator('#view details summary').first().click();
  await page.locator('#view details').first().getByText(/Reject: Staffing review/).waitFor();
}));

test('Meeting: notes edits invalidate a manual review, but AI draft edits do not replace it',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Manual evidence');
  await openManual(page,'2026-12-11','We will review the handover.');
  await page.locator('#manual-target').selectOption('new');
  await page.locator('#manual-title').fill('Review the handover');
  await page.locator('#manual-state').selectOption('Open');
  await page.locator('#manual-quote').fill('We will review the handover.');
  await submitManual(page);
  await page.locator('[data-choice]').selectOption('Accept');
  await section(page,'New meeting');
  await page.locator('#response').fill('not JSON');
  await page.locator('#import').click();
  await page.locator('#notice').getByText(/Invalid JSON/).waitFor();
  await page.locator('#prompt').click();
  const contextCode=(await page.locator('#promptout').inputValue()).match(/"context":"([^"]+)"/)[1];
  await page.locator('#response').fill(JSON.stringify({context:contextCode,proposals:[]}));
  page.once('dialog',dialog=>dialog.dismiss());
  await page.locator('#import').click();
  assert.equal(await page.locator('#notes').isVisible(),true);
  await section(page,'Review');
  assert.equal(await page.locator('[data-choice]').inputValue(),'Accept');
  await section(page,'New meeting');
  await page.locator('#notes').fill('This note no longer supports that action.');
  await section(page,'Review');
  assert.equal(await page.locator('#apply').isEnabled(),false);
  assert.equal(await page.locator('[data-choice]').count(),0);
}));

test('Meeting: manual proposal form fits at phone width in light and dark',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Narrow view');
  await openManual(page,'2026-12-11','We will review the handover.');
  await page.locator('#manual-target').selectOption('new');
  for(const name of ['light','dark']){
    const toggle=page.getByRole('button',{name:'Switch to '+name+' theme'});if(await toggle.count())await toggle.click();
    assert.equal(await page.locator('html').getAttribute('data-aaiaw-theme'),name);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    assert.equal(await page.getByRole('button',{name:'Review manual proposal'}).isVisible(),true);
  }
},{viewport:{width:360,height:800},colorScheme:'dark'}));

test('Meeting: manual review waits on pending notes, and typing supersedes the older upload',()=>withPage(async page=>{
  await page.addInitScript(()=>{
    const read=File.prototype.text;
    File.prototype.text=function(){
      if(this.name!=='delayed-notes.txt')return read.call(this);
      return new Promise(resolve=>{window.finishMeetingNotes=resolve;});
    };
  });
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Source ownership');
  const quote='Lea will review the handover.';
  await openManual(page,'2026-12-11',quote);
  await page.locator('#manual-target').selectOption('new');
  await page.locator('#manual-title').fill('Review the handover');
  await page.locator('#manual-state').selectOption('Open');
  await page.locator('#manual-quote').fill(quote);
  await page.locator('#textfile').setInputFiles({name:'delayed-notes.txt',mimeType:'text/plain',buffer:Buffer.from('older upload')});
  await page.waitForFunction(()=>typeof window.finishMeetingNotes==='function');
  await submitManual(page);
  await page.locator('#manual-status').getByText(/Wait for the notes file/).waitFor();
  await page.locator('#notes').fill(quote+'\nAdd the summary to Friday’s agenda.');
  await submitManual(page);
  await page.locator('[data-choice]').waitFor();
  await page.evaluate(()=>window.finishMeetingNotes('Older upload that no longer applies.'));
  await page.locator('[data-choice]').selectOption('Accept');
  await page.locator('#apply').click();
  await page.locator('#notice').getByText(/Meeting recorded/).waitFor();
  await section(page,'History');
  await page.locator('#view details summary').click();
  assert.match(await page.locator('#view details pre').textContent(),/Friday’s agenda/);
}));

test('Meeting: accepted manual update keeps the target ID, previous title and meeting quote',()=>withPage(async page=>{
  await page.goto(getBase()+'/'+meeting+'/');
  await page.locator('#demo').click();
  const quote='Daniel: Rename the staffing review to Weekend staffing review, due 2026-12-12.';
  await openManual(page,'2026-12-10',quote);
  await page.locator('#manual-target').selectOption('action:A-002');
  assert.equal(await page.locator('#manual-owner').inputValue(),'Daniel');
  await page.locator('#manual-title').fill('Weekend staffing review');
  await page.locator('#manual-due').fill('2026-12-12');
  await page.locator('#manual-quote').fill(quote);
  await submitManual(page);
  await page.getByRole('button',{name:/Edit proposal 1/}).click();
  assert.equal(await page.locator('#recordkind').isEnabled(),false);
  await page.locator('#recordcancel').click();
  await page.locator('[data-choice]').selectOption('Accept');
  await page.locator('#apply').click();
  await page.locator('#notice').getByText(/Meeting recorded/).waitFor();
  await section(page,'History');
  await page.locator('#view details summary').first().click();
  const history=await page.locator('#view details').first().innerText();
  assert.match(history,/Weekend staffing review.*Manual proposal · A-002.*Previous: Staffing review · Daniel, No deadline, Completed.*Current: Daniel, 2026-12-12, Completed/);
  assert.ok(history.includes('Evidence: '+quote));
}));

test('Meeting: a completed upload refreshes visible Review rather than leaving stale controls',()=>withPage(async page=>{
  await page.addInitScript(()=>{
    const read=File.prototype.text;
    const awaiting=new Map();
    File.prototype.text=function(){
      if(!this.name.startsWith('pending-review'))return read.call(this);
      return new Promise(resolve=>awaiting.set(this.name,resolve));
    };
    window.reviewFileReady=name=>awaiting.has(name);
    window.finishReviewFile=(name,value)=>awaiting.get(name)(value);
  });
  await page.goto(getBase()+'/'+meeting+'/');
  await createWorkspace(page,'Async review');
  const quote='Lea will review the handover.';
  await openManual(page,'2026-12-11',quote);
  await page.locator('#manual-target').selectOption('new');
  await page.locator('#manual-title').fill('Review the handover');
  await page.locator('#manual-state').selectOption('Open');
  await page.locator('#manual-quote').fill(quote);
  await submitManual(page);
  await page.locator('[data-choice]').selectOption('Accept');

  async function uploadWhileReviewing(id,name,value,message,invalidates){
    await section(page,'New meeting');
    await page.locator(id).setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(value)});
    await page.waitForFunction(n=>window.reviewFileReady(n),name);
    await section(page,'Review');
    await page.locator('[data-choice]').waitFor();
    await page.evaluate(([n,v])=>window.finishReviewFile(n,v),[name,value]);
    if(invalidates){
      await page.locator('#notice').getByText(message).waitFor();
      assert.equal(await page.locator('[data-choice],[data-edit]').count(),0);
      assert.equal(await page.locator('#apply').isEnabled(),false);
    }else{
      await section(page,'New meeting');
      await page.waitForFunction(v=>document.getElementById('response')?.value===v,value);
      await section(page,'Review');
      assert.equal(await page.locator('[data-choice]').inputValue(),'Accept');
      assert.equal(await page.locator('#apply').isEnabled(),true);
    }
  }

  await uploadWhileReviewing('#jsonfile','pending-review-manual.json','Unrelated response',null,false);
  await uploadWhileReviewing('#textfile','pending-review-notes.txt','Lea will review a different checklist.',/Meeting notes changed/,true);
  await section(page,'New meeting');
  const newQuote=await page.locator('#notes').inputValue();
  await page.locator('#prompt').click();
  const contextCode=(await page.locator('#promptout').inputValue()).match(/"context":"([^"]+)"/)[1];
  await page.locator('#response').fill(JSON.stringify({context:contextCode,proposals:[{
    op:'new',id:'',title:'Review a different checklist',kind:'Action',owner:'Lea',due:'',status:'Open',evidence:newQuote
  }]}));
  await page.locator('#import').click();
  await uploadWhileReviewing('#jsonfile','pending-review-ai.json','New AI response',/AI response changed/,true);
}));
