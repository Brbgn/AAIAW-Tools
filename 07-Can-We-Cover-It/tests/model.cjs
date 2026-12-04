'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const vm = require('node:vm');
const path = require('node:path');
const {test} = require('node:test');
const file = path.join(__dirname, '../index.html');

test('Episode 07 model separates time buckets and preserves hundredths', async () => {
  const html = await fs.readFile(file, 'utf8');
  const js = html.match(/<script id="coverage-model">([\s\S]*?)<\/script>/)[1];
  const model = vm.runInNewContext(js + '\nCoverage;');
  const rows = [
    {label:'Thu', capacity:'12', committed:'10', ask:'8', flex:'6'},
    {label:'Fri', capacity:'24', committed:'16', ask:'6', flex:'4'},
    {label:'Mon', capacity:'0.3', committed:'0,1', ask:'.20', flex:''},
  ];
  const baseline = model.evaluate(rows, []);
  assert.equal(baseline.baselineGap, 600);
  assert.equal(baseline.scenarioSpare, 200);
  assert.equal(model.delta(baseline.scenario[2]), 0);
  assert.equal(model.amount('10000'), null);
  assert.equal(model.amount('-1'), null);
  assert.equal(model.amount('1.001'), null);
  assert.equal(model.amount('1e2'), null);
  assert.equal(model.amount(''), 0);
  assert.equal(model.amount('9999'), 999900);
  assert.equal(model.h(1010), '10.1 h');
  const plan = [{type:'move', from:0, to:1, hours:'3'}];
  const moved = model.evaluate(rows, plan);
  assert.equal(moved.baselineGap, 600);
  assert.equal(moved.scenarioGap, 400, 'overloading Friday must create a visible gap');
  assert.equal(model.delta(moved.scenario[1]), -100);
  assert.equal(moved.scenario[0].work + moved.scenario[1].work, baseline.baseline[0].work + baseline.baseline[1].work);
  assert.equal(moved.scenario[1].flex, 400, 'incoming work cannot become flexible');
  assert.equal(model.evaluate(rows,[...plan,{type:'defer',from:0,hours:'4'}]).planErrors.length, 1);
  assert.equal(model.evaluate(rows,[{type:'move',from:1,to:0,hours:'1'}]).planErrors.length, 1);
  assert.equal(model.evaluate(rows,[{type:'move',from:1,to:1,hours:'1'}]).planErrors.length, 1);
  const defer = model.evaluate(rows, [{type:'defer', from:0, hours:'6'}]);
  assert.equal(defer.scenarioGap, 0);
  assert.equal(defer.baseline[0].work-defer.scenario[0].work, 600);
  assert.equal(defer.scope, 1420, 'deferring existing work cannot reduce the new ask');
  assert.equal(defer.deferredTotal, 600);
  assert.match(model.brief(defer), /past the deadline/);
  const help = model.evaluate(rows, [{type:'help', from:0, hours:'6'}]);
  assert.equal(help.scenarioGap, 0);
  assert.equal(help.scenario[0].work, baseline.baseline[0].work);
  assert.match(model.brief(help), /if changes are approved/);
  assert.equal(model.evaluate([{label:'A', capacity:0, committed:0, ask:0, flex:0}], []).scope, 0);
  assert.equal(model.evaluate([{label:'Thu'},{label:'thu'}], []).entryErrors.length, 1);
});

test('Episode 07 model resolves stable IDs and checks move direction by period order', async () => {
  const html=await fs.readFile(file,'utf8');
  const model=vm.runInNewContext(html.match(/<script id="coverage-model">([\s\S]*?)<\/script>/)[1]+'\nCoverage;');
  const a={id:19,label:'Thursday',capacity:'12',committed:'10',ask:'8',flex:'6'};
  const b={id:4,label:'Friday',capacity:'24',committed:'16',ask:'6',flex:'4'};
  const move={type:'move',from:19,to:4,hours:'2'};
  const help={type:'help',from:19,hours:'4'},defer={type:'defer',from:19,hours:'4'};
  const first=model.evaluate([a,b],[move,help]),second=model.evaluate([a,b],[move,defer]);
  assert.deepEqual([first.scenarioGap,first.extraHelp,first.deferredTotal],[0,400,0]);
  assert.deepEqual([second.scenarioGap,second.extraHelp,second.deferredTotal],[0,0,400]);
  assert.equal(model.nextActions(model.evaluate([a,b],[]).scenario)[0].to,4);
  assert.match(model.evaluate([b,a],[move]).planErrors[0].reason,/later period/);
  const replaced=model.evaluate([a,{...b,id:27}],[move]);
  assert.match(replaced.planErrors[0].reason,/removed/);
  assert.equal(replaced.ledger.length,0);
});
