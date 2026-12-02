'use strict';
// Reproducible synthetic workloads; report observations, not hardware guarantees.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks'),os=require('node:os');
const root=path.resolve(__dirname,'..'),build=path.join(root,'.build'),sandbox=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(build,'core.js'),'utf8'),sandbox);
const c=sandbox.AAIAWCore;
function ok(r){assert.equal(r.status,'ok',JSON.stringify(r.diagnostics));return r.value;}
const timed=(f)=>{const start=performance.now(),value=f();return {value,ms:Number((performance.now()-start).toFixed(2))};};
function normalize(raw,fields,numeric,id){
  const layout=ok(c.getHeaderLayout(raw,1));
  const mappings=fields.map((field,i)=>({targetFieldId:field,sourceColumnId:layout.columns[i].id,observedHeader:layout.columns[i].header,type:numeric.includes(field)?'number':'text',...(numeric.includes(field)?{numberFormat:'decimal-dot',numberInput:'number'}:{})}));
  const p=ok(c.createImportProfile(raw,1,fields.map(id=>({id,label:id,required:true})),mappings));
  return ok(c.applyImportProfile(raw,p,id));
}
async function main(){
  const cases=[];
  for(const n of [1000,10000,24999]){
    const input=['ID,Team,Positive,Surveys',...Array.from({length:n},(_,i)=>String(i+1).padStart(6,'0')+',T'+i%10+',9,10')].join('\n');
    const imp=timed(()=>ok(c.parseDelimited(input,'synthetic.csv','csv',',')));
    const mapped=timed(()=>normalize(imp.value,['id','team','positive','surveys'],['positive','surveys'],'left'));
    const d=mapped.value;
    const directory=normalize(ok(c.parseDelimited('Team,Manager\n'+Array.from({length:10},(_,i)=>'T'+i+',M'+i).join('\n'),'reference.csv','csv',',')),['team','manager'],[],'right');
    const joined=timed(()=>ok(c.joinDatasets(d,directory,{leftKey:'team',rightKey:'team',mode:'left',cardinality:'many-to-one',outputId:'joined'})));
    assert.equal(joined.value.matched,n);
    const metric={id:'csat',name:'CSAT',unit:'%',direction:'higher',aggregation:'ratio',numeratorField:'positive',denominatorField:'surveys',ratioScale:100,target:85,grain:['id'],missingPolicy:'error',zeroDenominatorPolicy:'error',precision:2};
    const options={groupBy:['team'],independentRowsConfirmed:false,missingGroupPolicy:'error'};
    const analysis=timed(()=>ok(c.analyzeMetrics(joined.value.dataset,[metric],options)));
    assert.equal(analysis.value.groups.length,10);for(const g of analysis.value.groups)assert.equal(g.metrics[0].value,90);
    const csv=timed(()=>ok(c.exportDatasetCsv(joined.value.dataset)));
    const start=performance.now();const run=ok(await c.runWorkflow(JSON.stringify({schemaVersion:1,steps:[{operation:'validate',inputIds:['input'],outputId:'checked',parameters:{required:['id'],uniqueKeys:['id'],strict:true}}],outputId:'checked',analysis:{definitions:[metric],options,cap:100}}),d));
    assert.equal(run.dataset.rows.length,n);
    cases.push({dataRows:n,parseMs:imp.ms,mapMs:mapped.ms,joinMs:joined.ms,analyticsMs:analysis.ms,csvMs:csv.ms,workflowMs:Number((performance.now()-start).toFixed(2)),processRssBytes:process.memoryUsage().rss,outputCsvBytes:Buffer.byteLength(csv.value)});
  }
  const rejected=c.parseDelimited('ID\n'+'x\n'.repeat(100000),'stress.csv','csv',',');
  assert.equal(rejected.diagnostics[0].code,'import.row_limit');
  const report={environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model},notes:'Single-run synthetic Node VM measurements; RSS is whole-process observation, not incremental memory or browser memory. 25,000 source rows includes header. No speed SLA.',cases,stress100k:'Rejected at supported row limit',studioBytes:fs.statSync(path.join(build,'performance-studio.html')).size};
  const dir=path.join(build,'audit');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'benchmark.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
