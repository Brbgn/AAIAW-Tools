'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const vm=require('node:vm');
const compiled=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').match(/<script id="catch-up-script">([\s\S]*?)<\/script>/)[1];
// Evaluate the model that shipped in the HTML, without starting the browser UI.
const prefix=compiled.slice(0,compiled.indexOf('(() => {'));
const model=vm.runInNewContext(prefix+'\nCatchUp;');
const day=(label,arrivals,capacityA,capacityB)=>({label,arrivals,capacityA,...(capacityB===undefined?{}:{capacityB})});
const request=(days,opening=0,buckets=[])=>({days,opening,deadlines:!!buckets.length,buckets});
const group=(source,due,count)=>({source,due,count});
test('Backlog model carries work forward but never carries unused capacity forward',()=>{
  const result=model.project(request([day('Mon',3,20),day('Tue',15,4),day('Wed',0,11)]));
  assert.equal(result.firstZero,0);
  assert.equal(result.results[0].unused,17);
  assert.equal(result.results[1].remaining,11);
  assert.equal(result.results[2].opening,11);
  assert.equal(result.remaining,0);
});
test('Backlog model: equal final total and effort can hide different cumulative known misses',()=>{
  const input=request([day('Mon',30,15,20),day('Tue',15,35,30),day('Wed',0,40,40),day('Thu',0,15,15)],60,
    [group(0,1,20),group(0,2,40),group(1,3,30),group(2,4,15)]);
  const a=model.project(input),b=model.project(input,true);
  assert.equal(a.results[1].remaining,55);
  assert.equal(b.results[1].remaining,55);
  assert.deepEqual(Array.from(a.results,r=>r.newlyOverdue),[5,10,0,0]);
  assert.deepEqual(Array.from(b.results,r=>r.newlyOverdue),[0,10,0,0]);
  assert.equal(a.results[1].openOverdue,10);
  assert.equal(b.results[1].openOverdue,10);
  assert.equal(a.firstZero,3);
  assert.equal(b.firstZero,3);
  assert.equal(a.remaining,0);
  assert.equal(b.remaining,0);
  assert.equal(a.openOverdue,0);
  assert.equal(b.openOverdue,0);
  assert.equal(a.newlyOverdue,15);
  assert.equal(b.newlyOverdue,10);
  assert.equal(input.buckets[0].count,20);
});
test('Backlog model separates prior misses, same-day misses, later groups and unknown dates',()=>{
  const input=request([day('Mon',4,3),day('Tue',0,1),day('Wed',0,3)],6,
    [group(0,0,4),group(0,'later',1),group(1,1,2)]);
  const r=model.project(input);
  assert.equal(r.priorOverdue,4);
  assert.equal(r.unknownTotal,3);
  assert.deepEqual(Array.from(r.results,d=>d.newlyOverdue),[2,0,0]);
  assert.deepEqual(Array.from(r.results,d=>d.openOverdue),[3,2,0]);
  assert.deepEqual(Array.from(r.results,d=>d.unknown),[3,3,3]);
  assert.equal(r.remaining,3);
  assert.equal(r.firstZero,null);
});
test('Backlog model rejects invalid counts, horizons, allocation order and double allocation',()=>{
  assert.match(model.validate(request([day('Mon',1,0)],1_000_000)),/Opening backlog/);
  assert.match(model.validate(request([day('Mon',1.25,4)])),/arrivals/);
  assert.match(model.validate(request([day('Mon',1,4),day('mon',1,4)])),/different label/);
  assert.match(model.validate(request([day('Mon',1,4,1),day('Tue',1,4)])),/Day 2/);
  assert.match(model.validate(request([day('Mon',1,0)],1,[group(1,0,1)])),/on or after/);
  assert.match(model.validate(request([day('Mon',1,0)],1,[group(0,1,1),group(0,1,1)])),/exceed/);
  assert.throws(()=>model.project(request([day('Mon',0,0)]),true),/not enabled/);
});
test('Backlog model conserves all work across varied queue sizes and both plans',()=>{
  let seed=41003;
  const rand=limit=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%limit;};
  for(let trial=0;trial<150;trial++){
    const days=Array.from({length:1+rand(21)},(_,i)=>day('Day '+i,rand(400),rand(400),rand(400)));
    const opening=rand(400), buckets=[group(0,0,opening)];
    if(!opening)buckets.pop();
    for(const [i,d] of days.entries())if(d.arrivals)buckets.push(group(i+1,i+1,d.arrivals));
    const input=request(days,opening,buckets);
    for(const alternative of [false,true]){
      const r=model.project(input,alternative);let awaiting=opening,newly=0;
      for(const d of r.results){
        assert.equal(d.opening,awaiting);
        assert.equal(d.completed,Math.min(d.opening+d.arrivals,d.capacity));
        assert.equal(d.completed+d.unused,d.capacity);
        awaiting+=d.arrivals-d.completed;
        assert.equal(d.remaining,awaiting);
        assert.ok(d.openOverdue<=d.remaining);
        newly+=d.newlyOverdue;
      }
      assert.equal(r.remaining,awaiting);
      assert.equal(r.newlyOverdue,newly);
      assert.ok(newly<=days.reduce((n,d)=>n+d.arrivals,0));
    }
  }
});
