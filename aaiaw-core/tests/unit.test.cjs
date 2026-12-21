'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const sandbox = vm.createContext({});
vm.runInContext(read('.build/core.js'), sandbox);
const core = sandbox.AAIAWCore;

test('Core package version and discriminated results', () => {
  assert.equal(core.VERSION, JSON.parse(read('package.json')).version);
  const notices = [{ severity: 'warning', code: 'test.warning', message: 'Example' }];
  const ok = core.success('001', notices);
  notices.push({ severity: 'info', code: 'test.extra', message: 'Example' });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.value, '001');
  assert.equal(ok.diagnostics.length, 1);
  assert.equal(core.success(null).value, null);
  const loc = { datasetId: 'fictional', row: 5 };
  const error = core.failure('test.invalid', 'Invalid fixture', loc);
  loc.row = 9;
  assert.equal(error.status, 'error');
  assert.equal(error.diagnostics[0].severity, 'error');
  assert.equal(error.diagnostics[0].location.row, 5);
  assert.equal(core.cancelled().status, 'cancelled');
  assert.equal(core.cancelled().diagnostics.length, 0);
});

test('Standalone build has matching CSP hashes and no external source links', () => {
  const html = read('.build/index.html');
  for (const [tag, directive] of [['script', 'script-src'], ['style', 'style-src']]) {
    const start = '<' + tag + '>', end = '</' + tag + '>';
    const source = html.split(start)[1].split(end)[0];
    const hash = crypto.createHash('sha256').update(source).digest('base64');
    assert.ok(html.includes(directive + " 'sha256-" + hash + "'"));
  }
  assert.ok(html.includes("connect-src 'none'"));
  assert.doesNotMatch(html, /<(?:script|link)\b[^>]*(?:src|href)\s*=/i);
  assert.doesNotMatch(html, /\{\{(?:CSP|STYLE|SCRIPT)\}\}/);
});

test('Standalone builder is deterministic and rejects malformed template/source', async () => {
  const first = read('.build/index.html');
  execFileSync(process.execPath, [path.join(root, 'scripts/build-demo.mjs')]);
  assert.equal(read('.build/index.html'), first);
  const { buildStandalone } = await import('../scripts/standalone.mjs');
  const template = '{{CSP}}<style>{{STYLE}}</style><script>{{SCRIPT}}</script>';
  assert.throws(() => buildStandalone({ template, script: '</script>', style: '' }), /closing HTML tag/);
  assert.throws(() => buildStandalone({ template, script: '', style: '</style>' }), /closing HTML tag/);
  assert.throws(() => buildStandalone({ template: template + '{{CSP}}', script: '', style: '' }), /exactly one/);
  assert.throws(() => buildStandalone({ template: '{{CSP}}', script: '', style: '' }), /exactly one/);
  const options = { template, script: 'const x = 1;\r\n', style: '' };
  assert.equal(buildStandalone(options), buildStandalone({ ...options, script: 'const x = 1;\n' }));
});

test('Delimited text preserves IDs, decimal text, row positions, quotes, and blanks', () => {
  const result = core.parseDelimited('\uFEFFTitle\nID;Rate;Note\n001;0,89;"a; b\nsecond"\n002;;"escaped ""quote"""', 'fictional.csv', 'csv', ';');
  assert.equal(result.status, 'ok');
  assert.equal(result.value.rows.length, 4);
  assert.equal(result.value.columnCount, 3);
  assert.equal(result.value.rows[2].cells[0].raw, '001');
  assert.equal(result.value.rows[2].cells[1].raw, '0,89');
  assert.equal(result.value.rows[2].cells[2].raw, 'a; b\nsecond');
  assert.equal(result.value.rows[3].cells[1].status, 'missing');
  assert.equal(result.value.rows[3].cells[2].raw, 'escaped "quote"');
  assert.equal(core.parseDelimited('A\tB\nx\ty', 'f.tsv', 'tsv').value.delimiter, '\t');
  assert.equal(core.parseDelimited('Title\nID;Rate;Note\n001;89;yes', 'f.csv', 'csv').value.delimiter, ';');
});
test('CSV auto-detection prefers consistent columns to repeated decimal commas', () => {
  const csv = 'Weekly revenue export\r\n\r\nRevenue;Tax\r\n12,50;2,40\r\n45,50;9,40\r\n54,00;4,32\r\n45,00;3,90';
  const parsed = core.parseDelimited(csv, 'fictional.csv', 'csv');
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.value.delimiter, ';');
  assert.equal(parsed.value.columnCount, 2);
  assert.deepEqual(Array.from(parsed.value.rows[3].cells, cell => cell.raw), ['12,50', '2,40']);

  const quoted = core.parseDelimited('ID,Note\r\n001,"one;\nsecond; line"\r\n002,"a; ""quote"""', 'fictional.csv', 'csv');
  assert.equal(quoted.status, 'ok');
  assert.equal(quoted.value.delimiter, ',');
  assert.equal(quoted.value.rows[1].cells[1].raw, 'one;\nsecond; line');

  const longField = ';,\n'.repeat(22000);
  const boundedSample = core.parseDelimited('ID;Note\n001;"'+longField+'"', 'fictional.csv', 'csv');
  assert.equal(boundedSample.status, 'ok');
  assert.equal(boundedSample.value.delimiter, ';');
  assert.equal(boundedSample.value.rows[1].cells[1].raw, longField);
  const longFirstRecord = core.parseDelimited('ID;'+('label'.repeat(14000))+'\n001;10', 'fictional.csv', 'csv');
  assert.equal(longFirstRecord.status, 'ok');
  assert.equal(longFirstRecord.value.delimiter, ';');
  assert.equal(longFirstRecord.value.rows[1].cells[1].raw, '10');
  assert.equal(core.parseDelimited('Name\nAda\nOliver', 'fictional.csv', 'csv').value.columnCount, 1);
});

test('Equally plausible CSV delimiters require a choice but explicit selection always works', () => {
  const csv = 'Area, Group;Count\nEast, A;12\nWest, B;8';
  const ambiguous = core.parseDelimited(csv, 'fictional.csv', 'csv');
  assert.equal(ambiguous.status, 'error');
  assert.equal(ambiguous.diagnostics[0].code, 'import.delimiter_ambiguous');
  for (const [separator, expected] of [[';', ['East, A', '12']], [',', ['East', ' A;12']]]) {
    const chosen = core.parseDelimited(csv, 'fictional.csv', 'csv', separator);
    assert.equal(chosen.status, 'ok');
    assert.deepEqual(Array.from(chosen.value.rows[1].cells, cell => cell.raw), expected);
  }
});

test('Delimited malformed and bounded input fails without partial output', () => {
  for (const input of ['a,"b', 'a,"b"x', 'a,b"c']) assert.equal(core.parseDelimited(input, 'f.csv', 'csv').status, 'error');
  assert.equal(core.parseDelimited('x,'.repeat(202), 'f.csv', 'csv').diagnostics[0].code, 'import.cell_limit');
  assert.equal(core.parseDelimited('x\n'.repeat(25001), 'f.csv', 'csv').diagnostics[0].code, 'import.row_limit');
  assert.equal(core.parseDelimited('x'.repeat(262145), 'f.csv', 'csv').diagnostics[0].code, 'import.field_limit');
  assert.equal(core.parseDelimited('a,b', 'f.csv', 'csv', ',', {aborted:true}).status, 'cancelled');
});
test('JSON accepts flat row arrays and object union keys, preserves strings and rejects unsafe shapes', () => {
  const r = core.parseJsonTable('[{"ID":"001","Rate":0.89},{"ID":"002","__proto__":"text","Flag":false}]', 'f.json');
  assert.equal(r.status, 'ok');
  assert.equal(JSON.stringify(r.value.objectKeys), '["ID","Rate","__proto__","Flag"]');
  assert.equal(r.value.rows[0].cells[0].raw, '001');
  assert.equal(r.value.rows[1].cells[1].sourceColumn, 3);
  assert.equal(r.value.rows[1].cells[2].raw, false);
  assert.equal(core.parseJsonTable('[[1,null],["x",true]]', 'f.json').status, 'ok');
  for (const bad of ['{"a":1}', '[]', '[{"x":{"y":2}}]', '[{},[]]', '[{"x":9007199254740993}]', '[{"x":1e999}]', '[x]'])
    assert.equal(core.parseJsonTable(bad, 'f.json').status, 'error', bad);
});

const tableFrom=(text,delimiter=',')=>{const r=core.parseDelimited(text,'fictional.csv','csv',delimiter);assert.equal(r.status,'ok');return r.value;};
const field=(id,label=id,required=false,aliases=[])=>({id,label,required,aliases});
const mapped=(layout,index,target,type='text',extra={})=>({sourceColumnId:'column-'+index,observedHeader:layout.columns[index-1].header,targetFieldId:target,type,...extra});
const makeProfile=(table,row,fields,mappings)=>core.createImportProfile(table,row,fields,mappings);
test('Mapping suggests late headers, preserves duplicates/blanks and distinguishes JSON keys',()=>{
  const table=tableFrom('Report\nGenerated today\n\nTeam,ID,ID,,CSAT\nA,001,002,,89%');
  assert.equal(core.suggestHeaderRows(table)[0].sourceRow,4);
  const layout=core.getHeaderLayout(table,4).value;
  assert.equal(JSON.stringify(layout.signature),'["Team","ID","ID","","CSAT"]');
  assert.notEqual(layout.columns[1].id,layout.columns[2].id);
  const suggestions=core.suggestMappings(layout,[field('employee_id','Employee identifier',true,['ID']),field('satisfaction','Satisfaction',false,['CSAT'])]).value;
  assert.equal(suggestions[0].ambiguous,true);
  assert.equal(suggestions[1].candidates[0].sourceColumnId,'column-5');
  const json=core.parseJsonTable('[{"Agent":"001","Score":0.89}]','fictional.json').value;
  assert.equal(core.suggestHeaderRows(json)[0].sourceRow,0);
  assert.equal(core.getHeaderLayout(json,1).status,'error');
  assert.equal(core.getHeaderLayout(json,0).value.columns[0].header,'Agent');
});
test('Mapping requires distinct sources/targets, required fields and explicit conventions',()=>{
  const table=tableFrom('ID,CSAT\n001,89%');
  const layout=core.getHeaderLayout(table,1).value;
  const fields=[field('id','ID',true),field('satisfaction','Satisfaction')];
  const id=mapped(layout,1,'id');
  const percent=mapped(layout,2,'satisfaction','number',{unit:'%',numberFormat:'decimal-dot',numberInput:'percent-text'});
  assert.equal(makeProfile(table,1,fields,[percent]).diagnostics[0].code,'mapping.required');
  assert.equal(makeProfile(table,1,fields,[id,mapped(layout,1,'satisfaction')]).status,'error');
  assert.equal(makeProfile(table,1,fields,[id,mapped(layout,2,'satisfaction','number')]).status,'error');
  assert.equal(makeProfile(table,1,fields,[id,percent]).status,'ok');
  assert.equal(makeProfile(table,1,[field('constructor')],[mapped(layout,1,'constructor')]).status,'error');
});
test('Normalization preserves IDs and original values, explicitly converts percents, decimal conventions and dates',()=>{
  const table=tableFrom('ID;CSAT;Fraction;Count;Date;Flag;Duration\n001;89%;0,91;1.234,5;03/12/2026;true;1,5\n002;wrong;0,7;bad;31/02/2026;maybe;-2',';');
  const layout=core.getHeaderLayout(table,1).value;
  const fields=['id','sat','fraction','count','date','flag','duration'].map(id=>field(id));
  const options={numberFormat:'decimal-comma',numberInput:'number'};
  const profile=makeProfile(table,1,fields,[
    mapped(layout,1,'id'),
    mapped(layout,2,'sat','number',{...options,unit:'%',numberInput:'percent-text'}),
    mapped(layout,3,'fraction','number',{...options,unit:'%',numberInput:'fraction-as-percent'}),
    mapped(layout,4,'count','number',options),
    mapped(layout,5,'date','date',{dateFormat:'dmy'}),
    mapped(layout,6,'flag','boolean'),
    mapped(layout,7,'duration','duration',{...options,unit:'hours'})
  ]);
  assert.equal(profile.status,'ok',JSON.stringify(profile));
  const result=core.applyImportProfile(table,profile.value,'dataset');
  assert.equal(result.status,'ok');
  const [a,b]=result.value.rows;
  assert.equal(a.sourceRow,2);
  assert.equal(a.cells.id.value,'001');
  assert.equal(a.cells.sat.value,89);
  assert.equal(a.cells.fraction.value,91);
  assert.equal(a.cells.count.value,1234.5);
  assert.equal(a.cells.date.value,'2026-12-03');
  assert.equal(a.cells.flag.value,true);
  assert.equal(a.cells.duration.value,1.5);
  for(const id of ['sat','count','date','flag','duration']) assert.equal(b.cells[id].status,'invalid');
  assert.equal(b.cells.sat.raw,'wrong');
  assert.equal(b.cells.sat.value,null);
  assert.equal(result.diagnostics.filter(d=>d.code==='mapping.invalid_value').length,5);
});
test('Profile round trip is data-free, detects ordered header/delimiter drift and rejects untrusted transformations',()=>{
  const table=tableFrom('ID,Score\n001,89'),layout=core.getHeaderLayout(table,1).value;
  const profile=makeProfile(table,1,[field('id')],[mapped(layout,1,'id')]).value;
  const encoded=JSON.stringify(profile);
  assert.ok(!encoded.includes('001'));
  const restored=core.decodeImportProfile(encoded);
  assert.equal(restored.status,'ok');
  assert.equal(core.checkProfileDrift(tableFrom('ID,Score\n002,90'),restored.value).status,'ok');
  assert.equal(core.checkProfileDrift(tableFrom('Score,ID\n90,002'),restored.value).diagnostics[0].code,'mapping.drift');
  assert.equal(core.checkProfileDrift(tableFrom('ID;Score\n002;90',';'),restored.value).diagnostics[0].code,'mapping.drift');
  assert.equal(core.decodeImportProfile(JSON.stringify({...profile,transformations:[{operation:'eval'}]})).status,'error');
  assert.equal(core.decodeImportProfile('{"schemaVersion":2}').status,'error');
  assert.equal(core.decodeImportProfile('x'.repeat(524289)).diagnostics[0].code,'mapping.profile_limit');
});
test('Excel serial dates use workbook date system and reject fictitious leap day',()=>{
  const raw={sourceLabel:'fictional.xlsx',sheet:'Sheet',format:'xlsx',excelDateSystem:'1900',columnCount:1,
    rows:[{sourceRow:1,cells:[{raw:'Date',status:'value',sourceColumn:1,excelType:'s'}]},
      ...['59','60','61','9007199254740993'].map((raw,i)=>({sourceRow:i+2,cells:[{raw,status:'value',sourceColumn:1,excelType:'n'}]}))]};
  const layout=core.getHeaderLayout(raw,1).value;
  const p=makeProfile(raw,1,[field('date')],[mapped(layout,1,'date','date',{dateFormat:'excel-serial'})]).value;
  const result=core.applyImportProfile(raw,p,'date-test');
  assert.equal(result.value.rows[0].cells.date.value,'1900-02-28');
  assert.equal(result.value.rows[1].cells.date.status,'invalid');
  assert.equal(result.value.rows[2].cells.date.value,'1900-03-01');
  assert.equal(result.value.rows[3].cells.date.status,'invalid');
  assert.equal(core.checkProfileDrift({...raw,excelDateSystem:'1904'},p).status,'error');
});

function normalized(text,fields,mappings,delimiter=',',row=1,id='data'){
  const table=tableFrom(text,delimiter);const layout=core.getHeaderLayout(table,row).value;
  const profile=makeProfile(table,row,fields,mappings(layout));
  assert.equal(profile.status,'ok',JSON.stringify(profile));
  const result=core.applyImportProfile(table,profile.value,id);
  assert.equal(result.status,'ok',JSON.stringify(result));return result.value;
}
const numeric={numberFormat:'decimal-dot',numberInput:'number'};
test('Three export layouts normalize to the same fictional business fields',()=>{
  const fields=[field('id'),field('score')];
  const a=normalized('Agent ID,CSAT\n001,89%',fields,l=>[mapped(l,1,'id'),mapped(l,2,'score','number',{...numeric,unit:'%',numberInput:'percent-text'})]);
  const b=normalized('Report\nEmployee;Satisfaction\n001;0,89',fields,l=>[mapped(l,1,'id'),mapped(l,2,'score','number',{numberFormat:'decimal-comma',numberInput:'fraction-as-percent',unit:'%'})],';',2);
  const j=core.parseJsonTable('[{"User":"001","Score":89}]','fixture.json').value;
  const layout=core.getHeaderLayout(j,0).value;
  const p=makeProfile(j,0,fields,[mapped(layout,1,'id'),mapped(layout,2,'score','number',{...numeric,unit:'%'})]).value;
  const c=core.applyImportProfile(j,p,'json').value;
  for(const d of [a,b,c]){assert.equal(d.rows[0].cells.id.value,'001');assert.equal(d.rows[0].cells.score.value,89);}
});
test('Filter, sort, select and reset semantics preserve source records and typed values',()=>{
  const d=normalized('ID,Score\n001,89\n002,90\n003,bad\n004,90\n005,', [field('id'),field('score')],l=>[mapped(l,1,'id'),mapped(l,2,'score','number',numeric)]);
  assert.equal(core.checkDataset(d).status,'ok');
  const filtered=core.filterRows(d,{columnId:'score',operator:'gte',value:90}).value;
  assert.equal(JSON.stringify(filtered.rows.map(r=>r.cells.id.value)),'["002","004"]');
  assert.equal(core.filterRows(d,{columnId:'score',operator:'gte',value:'90'}).status,'error');
  assert.equal(core.filterRows(d,{columnId:'score',operator:'invalid'}).value.rows[0].sourceRow,4);
  const sorted=core.sortRows(d,[{columnId:'score',direction:'desc'}]).value;
  assert.equal(JSON.stringify(sorted.rows.map(r=>r.cells.id.value)),'["002","004","001","003","005"]');
  const selected=core.selectColumns(sorted,['id']).value;
  assert.equal(selected.columns.length,1);assert.equal(selected.rows[0].cells.score,undefined);
  assert.equal(d.rows[0].cells.id.value,'001');assert.equal(d.columns.length,2);
});
test('Quality report reconciles statuses and duplicates; dedup retains blank keys',()=>{
  const d=normalized('ID,Score\n001,89\n001,90\n002,bad\n,', [field('id'),field('score')],l=>[mapped(l,1,'id'),mapped(l,2,'score','number',numeric)]);
  const q=core.validateDataset(d,{required:['id','score'],uniqueKeys:['id']}).value;
  assert.equal(q.rows,4);assert.equal(q.duplicateGroups,1);assert.equal(q.duplicateRows,2);assert.equal(q.duplicateExcess,1);assert.equal(q.unusableKeys,1);
  assert.equal(q.requiredIssues,3);assert.equal(q.rowsWithRequiredIssues,2);
  for(const c of q.columns)assert.equal(c.value+c.missing+c.invalid+c.unavailable,q.rows);
  const first=core.deduplicateRows(d,['id'],'first').value,last=core.deduplicateRows(d,['id'],'last').value;
  assert.equal(first.removed,1);assert.equal(first.unresolved,1);assert.equal(first.dataset.rows[0].cells.score.value,89);
  assert.equal(last.dataset.rows[0].cells.score.value,90);assert.equal(first.dataset.rows.length,3);assert.equal(d.rows.length,4);
});
test('Joins enforce cardinality, preserve provenance and account for unmatched and unusable keys',()=>{
  const left=normalized('ID,Score\n001,89\n001,90\n002,85\n,80',[field('id'),field('score')],l=>[mapped(l,1,'id'),mapped(l,2,'score','number',numeric)],',',1,'left');
  const right=normalized('Employee,Team\n001,A\n003,B\n,C',[field('id'),field('team')],l=>[mapped(l,1,'id'),mapped(l,2,'team')],',',1,'right');
  const cfg={leftKey:'id',rightKey:'id',mode:'left',cardinality:'many-to-one',outputId:'joined'};
  const r=core.joinDatasets(left,right,cfg);
  assert.equal(r.status,'ok',JSON.stringify(r));const j=r.value;
  assert.equal(j.matched,2);assert.equal(j.unmatchedLeft,2);assert.equal(j.unmatchedRight,2);assert.equal(j.unusableLeftKeys,1);assert.equal(j.unusableRightKeys,1);
  assert.equal(j.dataset.rows.length,4);assert.equal(j.dataset.rows[0].cells.right_team.value,'A');
  assert.equal(j.dataset.rows[0].origins.length,2);assert.equal(j.dataset.rows[2].cells.right_team.status,'missing');
  assert.equal(core.joinDatasets(left,right,{...cfg,mode:'inner'}).value.dataset.rows.length,2);
  assert.equal(core.joinDatasets(left,right,{...cfg,cardinality:'one-to-one'}).diagnostics[0].code,'transform.join_duplicate_left');
  assert.equal(core.joinDatasets(left,{...right,rows:[...right.rows,right.rows[0]]},cfg).diagnostics[0].code,'transform.join_duplicate_right');
  assert.equal(core.joinDatasets(left,right,{...cfg,leftKey:'score'}).status,'error');
});
test('CSV export quotes content, neutralizes formula text and preserves signed numeric values',()=>{
  const d=normalized('ID,Score,Note\n001,-12,=SUM(A1)\n002,bad,"a,b"\n003,0,"a""b"',[field('id'),field('score'),field('note')],l=>[mapped(l,1,'id'),mapped(l,2,'score','number',numeric),mapped(l,3,'note')]);
  const r=core.exportDatasetCsv(d,{includeSourceRow:true,includeStatus:true});
  assert.equal(r.status,'ok');assert.ok(r.value.includes('"001"'));assert.ok(r.value.includes('"-12"'));
  assert.ok(r.value.includes("\"'=SUM(A1)\""));assert.ok(r.value.includes('"","invalid"'));assert.ok(r.value.includes('"a,b"'));assert.ok(r.value.includes('"a""b"'));
  assert.ok(r.value.includes('"score [status]"'));assert.ok(r.value.startsWith('\uFEFF'));
});

function analyticsFixture(){
  return normalized('ID,Team,Positive,Surveys,Contacts,Hours\n001,A,9,10,20,4\n002,A,1,2,18,6\n003,B,6,10,10,2\n004,B,4,10,12,4',
    ['id','team','positive','surveys','contacts','hours'].map(id=>field(id)),
    l=>[mapped(l,1,'id'),mapped(l,2,'team'),...['positive','surveys','contacts','hours'].map((id,i)=>mapped(l,i+3,id,'number',numeric))]);
}
const analysisOptions={groupBy:['team'],independentRowsConfirmed:false,missingGroupPolicy:'error'};
const ratioMetric={id:'csat',name:'CSAT',unit:'%',direction:'higher',target:80,weight:60,aggregation:'ratio',numeratorField:'positive',denominatorField:'surveys',ratioScale:100,grain:['id'],missingPolicy:'error',zeroDenominatorPolicy:'error',precision:2};
test('Ratios aggregate paired counts, not averages of row percentages; groups and targets reconcile',()=>{
  const d=analyticsFixture(),r=core.analyzeMetrics(d,[ratioMetric],analysisOptions);
  assert.equal(r.status,'ok',JSON.stringify(r));const [a,b]=r.value.groups;
  assert.equal(a.metrics[0].numerator,10);assert.equal(a.metrics[0].denominator,12);
  assert.ok(Math.abs(a.metrics[0].value-83.33333333333334)<1e-10);
  assert.equal(a.metrics[0].targetMet,true);assert.equal(b.metrics[0].value,50);assert.equal(b.metrics[0].targetMet,false);
  assert.equal(a.metrics[0].includedRows,2);
  assert.equal(core.analyzeMetrics({...d,rows:[...d.rows,d.rows[0]]},[ratioMetric],analysisOptions).diagnostics[0].code,'metric.grain');
  assert.equal(core.analyzeMetrics(d,[{...ratioMetric,grain:[]}],analysisOptions).diagnostics[0].code,'metric.grain');
});
test('Ratio exclusions are paired, missing and zero policies explicit; negative denominator rejected',()=>{
  const d=analyticsFixture();
  const replace=(row,id,cell)=>({...row,cells:{...row.cells,[id]:cell}});
  const z={raw:'0',value:0,status:'value'},missing={raw:null,value:null,status:'missing'};
  const modified={...d,rows:[replace(d.rows[0],'surveys',z),replace(d.rows[1],'positive',missing),...d.rows.slice(2)]};
  const r=core.analyzeMetrics(modified,[{...ratioMetric,missingPolicy:'exclude',zeroDenominatorPolicy:'unavailable'}],analysisOptions);
  assert.equal(r.status,'ok');const a=r.value.groups[0].metrics[0];
  assert.equal(a.value,null);assert.equal(a.includedRows,0);assert.equal(a.zeroRows,1);assert.equal(a.missingRows,1);assert.equal(a.numerator,0);assert.equal(a.denominator,0);
  assert.equal(core.analyzeMetrics(modified,[ratioMetric],analysisOptions).diagnostics[0].code,'metric.zero_denominator');
  const negative={...d,rows:[replace(d.rows[0],'surveys',{raw:'-1',value:-1,status:'value'}),...d.rows.slice(1)]};
  assert.equal(core.analyzeMetrics(negative,[ratioMetric],analysisOptions).diagnostics[0].code,'metric.negative_denominator');
});
test('Allowlisted arithmetic, sum and direct metrics; malformed expression trees rejected',()=>{
  const d=analyticsFixture();
  const metric={id:'net',name:'Example arithmetic',unit:'count',direction:'neutral',aggregation:'sum',grain:['id'],missingPolicy:'error',zeroDenominatorPolicy:'error',precision:2,
    expression:{kind:'operation',operator:'subtract',left:{kind:'field',columnId:'contacts'},right:{kind:'constant',value:1}}};
  assert.equal(core.analyzeMetrics(d,[metric],analysisOptions).value.groups[0].metrics[0].value,36);
  assert.equal(core.analyzeMetrics(d,[{...metric,expression:{kind:'operation',operator:'eval',left:{kind:'constant',value:1},right:{kind:'constant',value:1}}}],analysisOptions).status,'error');
  assert.equal(core.analyzeMetrics(d,[{...metric,aggregation:'direct'}],analysisOptions).diagnostics[0].code,'metric.direct_grain');
  const divide={...metric,expression:{kind:'operation',operator:'divide',left:{kind:'field',columnId:'contacts'},right:{kind:'constant',value:0}}};
  assert.equal(core.analyzeMetrics(d,[divide],analysisOptions).diagnostics[0].code,'metric.zero_denominator');
});
test('Weighted scorecard caps achievement, respects lower direction and refuses silent reweighting',()=>{
  const d=analyticsFixture();
  const productivity={...ratioMetric,id:'cph',name:'CPH',unit:'contacts/hour',direction:'higher',target:5,weight:40,numeratorField:'contacts',denominatorField:'hours',ratioScale:1};
  const a=core.analyzeMetrics(d,[ratioMetric,productivity],analysisOptions).value.groups[0];
  const items=[{definition:ratioMetric,result:a.metrics[0]},{definition:productivity,result:a.metrics[1]}];
  const score=core.weightedScorecard(items,100);
  assert.equal(score.status,'ok');assert.ok(Math.abs(score.value.score-90.4)<1e-10);
  assert.equal(core.weightedScorecard(items.slice(0,1),100).diagnostics[0].code,'scorecard.weights');
  assert.equal(core.weightedScorecard([items[0],{...items[1],result:{...items[1].result,value:null,status:'unavailable'}}],100).value.score,null);
  const lower={...productivity,direction:'lower',weight:100,target:5};
  assert.equal(core.weightedScorecard([{definition:lower,result:{...a.metrics[1],value:0}}],120).value.score,120);
});
test('Percentiles and competition ranks handle ties, missing values, and descriptive outliers',()=>{
  assert.equal(core.percentile([1,2,3,4],.25).value,1.75);
  assert.equal(core.percentile([], .9).value,null);
  assert.equal(core.percentile([1],2).status,'error');
  const r=core.rankValues([{key:'a',value:100},{key:'b',value:100},{key:'c',value:10},{key:'d',value:null}],'higher').value;
  assert.equal(JSON.stringify(r.map(x=>x.rank)),'[1,1,3,null]');
  const o=core.rankValues([1,2,2,3,100].map((value,i)=>({key:String(i),value})),'lower').value;
  assert.equal(o[4].outlier,true);assert.equal(o[0].rank,1);
});

function storageFixture(id='p1',name='Fictional project'){
  return {id,name,dataset:analyticsFixture(),analysis:{definitions:[ratioMetric],options:analysisOptions,cap:100}};
}
test('Project snapshots validate raw values, nested metadata, configuration and size',()=>{
  const p=storageFixture();
  const valid=core.validateProjectSnapshot(p);assert.equal(valid.status,'ok',JSON.stringify(valid));
  assert.equal(valid.value.dataset.rows[0].cells.id.raw,'001');
  assert.equal(valid.value.analysis.definitions[0].id,'csat');
  assert.equal(core.validateProjectSnapshot({...p,id:'../unsafe'}).status,'error');
  assert.equal(core.validateProjectSnapshot({...p,dataset:{...p.dataset,unknown:'extra'}}).status,'error');
  const malformed={...p,dataset:{...p.dataset,rows:[{...p.dataset.rows[0],cells:{...p.dataset.rows[0].cells,id:{raw:'001',value:'001',status:'value',formula:{cached:'yes'}}}}]}};
  assert.equal(core.validateProjectSnapshot(malformed).status,'error');
  assert.equal(core.validateProjectSnapshot({...p,analysis:{...p.analysis,definitions:[{...ratioMetric,numeratorField:'absent'}]}}).status,'error');
});
test('Memory project storage saves explicitly, validates revisions and prevents stale overwrite after delete/recreate',async()=>{
  const store=core.createProjectStore('test',core.memoryProjectStorage());
  assert.equal((await store.list()).value.length,0);
  const a=await store.save(storageFixture(),null);assert.equal(a.status,'ok');
  assert.equal((await store.save(storageFixture(),null)).diagnostics[0].code,'storage.conflict');
  const b=await store.save(storageFixture('p1','Updated'),a.value.revision);assert.equal(b.value.revision,2);
  assert.equal((await store.remove('p1',a.value.revision)).status,'error');
  assert.equal((await store.remove('p1',b.value.revision)).status,'ok');
  const c=await store.save(storageFixture(),null);assert.equal(c.value.revision,3);
  assert.equal((await store.save(storageFixture(),a.value.revision)).status,'error');
  const loaded=await store.load('p1');assert.equal(loaded.value.payload.name,'Fictional project');
  store.close();assert.equal((await store.list()).status,'error');
});
test('Backup round trip validates namespace/schema and never mutates a store until explicit save',async()=>{
  const store=core.createProjectStore('test',core.memoryProjectStorage());
  const saved=(await store.save(storageFixture(),null)).value;
  const encoded=core.encodeProjectBackup(saved);assert.equal(encoded.status,'ok');
  const restored=core.decodeProjectBackup(encoded.value,'test');assert.equal(restored.status,'ok');
  assert.equal(restored.value.payload.dataset.rows[0].cells.id.value,'001');
  assert.equal(core.decodeProjectBackup(encoded.value,'other').status,'error');
  assert.equal(core.decodeProjectBackup(JSON.stringify({...saved,schemaVersion:2}),'test').diagnostics[0].code,'storage.schema');
  assert.equal(core.decodeProjectBackup('not json','test').status,'error');
  assert.equal(core.decodeProjectBackup('x'.repeat(2*1024*1024+1025),'test').status,'error');
  assert.equal((await store.list()).value.length,1);
});

test('Report models preserve full group results and bounded chart subsets without recomputation',()=>{
  const result=core.analyzeMetrics(analyticsFixture(),[ratioMetric],analysisOptions);
  assert.equal(result.status,'ok');const report=core.analysisReport(result.value,[ratioMetric]);
  assert.equal(report.status,'ok');assert.equal(report.value.rows.length,2);
  assert.equal(report.value.rows[0][14],10);assert.equal(report.value.rows[0][15],12);
  const chart=core.metricChart(result.value,ratioMetric,1);
  assert.equal(chart.value.points.length,1);assert.equal(chart.value.totalGroups,2);assert.equal(chart.value.target,80);
  assert.equal(core.metricChart(result.value,ratioMetric,51).status,'error');
});
test('OOXML writer encodes text, IDs, numeric/boolean values and blanks without formulas',()=>{
  const table={name:'Example',headers:['ID','Text','Number','Flag','Missing'],rows:[['001','=SUM(A1)&<tag>',-12,true,null]]};
  const result=core.worksheetXml(table);assert.equal(result.status,'ok',JSON.stringify(result));
  assert.match(result.value,/<c r="A2" t="inlineStr"><is><t xml:space="preserve">001<\/t>/);
  assert.match(result.value,/=SUM\(A1\)&amp;&lt;tag&gt;/);assert.doesNotMatch(result.value,/<f[ >]/);
  assert.match(result.value,/<c r="C2" t="n"><v>-12<\/v>/);
  assert.match(result.value,/<c r="D2" t="b"><v>1<\/v>/);assert.doesNotMatch(result.value,/r="E2"/);
  assert.equal(core.worksheetXml({...table,rows:[['bad\u0000','x',1,true,null]]}).status,'error');
  assert.equal(core.worksheetXml({...table,rows:[['x'.repeat(32768),'x',1,true,null]]}).status,'error');
  assert.equal(core.worksheetXml({...table,rows:[['x']]}).status,'error');
});

const recipeText=(steps,outputId,analysis)=>JSON.stringify({schemaVersion:1,steps,outputId,...(analysis?{analysis}:{})});
test('Workflow executes deterministically, traces each operation and never mutates source',async()=>{
  const d=analyticsFixture(),steps=[
    {operation:'validate',inputIds:['input'],outputId:'checked',parameters:{required:['id','team'],uniqueKeys:['id'],strict:true}},
    {operation:'filter',inputIds:['checked'],outputId:'filtered',parameters:{columnId:'team',operator:'eq',value:'A'}},
    {operation:'sort',inputIds:['filtered'],outputId:'sorted',parameters:{columnId:'positive',direction:'desc'}}
  ];
  const text=recipeText(steps,'sorted',{definitions:[{...ratioMetric,weight:100}],options:analysisOptions,cap:100});
  const first=await core.runWorkflow(text,d),second=await core.runWorkflow(text,d);
  assert.equal(first.status,'ok',JSON.stringify(first));assert.equal(JSON.stringify(first),JSON.stringify(second));
  assert.equal(first.value.dataset.rows.length,2);assert.equal(d.rows.length,4);assert.equal(first.value.trace.length,3);
  assert.equal(first.value.trace[1].inputRows,4);assert.equal(first.value.trace[1].outputRows,2);
  assert.ok(Math.abs(first.value.analysis.groups[0].metrics[0].value-83.33333333333334)<1e-10);
  assert.equal(first.value.scores[0].score,100);
});
test('Workflow rejects unknown operations, forward references, extra parameters and failed gates',async()=>{
  const d=analyticsFixture();
  const invalid=[
    {operation:'eval',inputIds:['input'],outputId:'x',parameters:{}},
    {operation:'sort',inputIds:['later'],outputId:'x',parameters:{columnId:'team',direction:'asc'}},
    {operation:'sort',inputIds:['input'],outputId:'input',parameters:{columnId:'team',direction:'asc'}},
    {operation:'filter',inputIds:['input'],outputId:'x',parameters:{columnId:'team',operator:'eq',value:'A',script:'x'}}
  ];
  for(const s of invalid)assert.equal(core.decodeWorkflowRecipe(recipeText([s],s.outputId)).status,'error');
  const gate={operation:'validate',inputIds:['input'],outputId:'x',parameters:{required:['id'],uniqueKeys:['team'],strict:true}};
  const failed=await core.runWorkflow(recipeText([gate],'x'),d);
  assert.equal(failed.status,'error');assert.equal(failed.diagnostics[0].code,'workflow.step');assert.equal(failed.value,undefined);
  assert.equal((await core.runWorkflow(recipeText([],'input'),d,undefined,{signal:{aborted:true}})).status,'cancelled');
  assert.equal(core.decodeWorkflowRecipe('x'.repeat(131073)).status,'error');
});
test('Workflow supports controlled reference join and rejects missing reference; cancellation between steps',async()=>{
  const left=normalized('ID,Score\n001,89\n002,85',[field('id'),field('score')],l=>[mapped(l,1,'id'),mapped(l,2,'score','number',numeric)],',',1,'left');
  const right=normalized('ID,Team\n001,A',[field('id'),field('team')],l=>[mapped(l,1,'id'),mapped(l,2,'team')],',',1,'right');
  const steps=[{operation:'join',inputIds:['input','reference'],outputId:'joined',parameters:{leftKey:'id',rightKey:'id',mode:'left',cardinality:'many-to-one'}}];
  const text=recipeText(steps,'joined');
  assert.equal((await core.runWorkflow(text,left)).diagnostics[0].code,'workflow.input');
  const r=await core.runWorkflow(text,left,right);assert.equal(r.status,'ok');assert.equal(r.value.dataset.rows[0].cells.right_team.value,'A');
  assert.equal(r.value.dataset.rows[1].cells.right_team.status,'missing');
  const signal={aborted:false};
  const stopped=await core.runWorkflow(text,left,right,{signal,yieldBetweenSteps:async()=>{signal.aborted=true;}});
  assert.equal(stopped.status,'cancelled');assert.equal(stopped.value,undefined);
});
test('Workflow analysis refuses invalid saved metric configuration',async()=>{
  const d=analyticsFixture();
  const r=await core.runWorkflow(recipeText([],'input',{definitions:[{...ratioMetric,numeratorField:'absent'}],options:analysisOptions,cap:100}),d);
  assert.equal(r.status,'error');assert.equal(r.diagnostics[0].code,'workflow.analysis_config');
});
test('Studio standalone build is reproducible and uses the same CSP-protected code',()=>{
  const html=read('.build/performance-studio.html');assert.match(html,/<h1>Performance Management Studio<\/h1>/);
  execFileSync(process.execPath,[path.join(root,'scripts/build-demo.mjs')]);assert.equal(read('.build/performance-studio.html'),html);
  assert.equal(html.split('<script>')[1],read('.build/index.html').split('<script>')[1]);
});

test('Audit: non-string metric policies/operators and non-boolean grain confirmation fail closed',()=>{
  const d=analyticsFixture();
  for(const field of ['direction','aggregation','missingPolicy','zeroDenominatorPolicy']){
    assert.equal(core.validateMetricDefinition(d,{...ratioMetric,[field]:[ratioMetric[field]]}).status,'error',field);
  }
  const m={...ratioMetric,aggregation:'sum',expression:{kind:'operation',operator:['add'],left:{kind:'constant',value:1},right:{kind:'constant',value:2}}};
  delete m.numeratorField;delete m.denominatorField;delete m.ratioScale;
  assert.equal(core.validateMetricDefinition(d,m).status,'error');
  assert.equal(core.analyzeMetrics(d,[{...ratioMetric,grain:[]}],{...analysisOptions,independentRowsConfirmed:'false'}).status,'error');
});
test('Audit: exact 29% ratio meets 29% target without avoidable intermediate rounding',()=>{
  const d=normalized('ID,Positive,Surveys\n001,29,100',[field('id'),field('positive'),field('surveys')],l=>[mapped(l,1,'id'),mapped(l,2,'positive','number',numeric),mapped(l,3,'surveys','number',numeric)]);
  const r=core.analyzeMetrics(d,[{...ratioMetric,target:29}],{...analysisOptions,groupBy:[]});
  assert.equal(r.status,'ok');assert.equal(r.value.groups[0].metrics[0].value,29);assert.equal(r.value.groups[0].metrics[0].targetMet,true);
});
test('Audit: declared scalar bounds reject oversized normalized fields',()=>{
  const d=analyticsFixture(),row=d.rows[0];
  const over={...d,rows:[{...row,cells:{...row.cells,id:{raw:'x'.repeat(262145),value:'001',status:'value'}}}]};
  assert.equal(core.checkDataset(over).status,'error');
});

test('Public episode artifact exactly matches pinned Core build',()=>{
  const generated=read('.build/public-studio.html');
  assert.match(generated,/<title>Performance Management Studio \| AAIAW #06<\/title>/);
  assert.doesNotMatch(generated,/<button id="run-check"/);
  assert.equal(fs.readFileSync(path.join(root,'..','06-Performance-Management-Studio','index.html'),'utf8'),generated,'Public Studio is stale. Rebuild and synchronize the tracked artifact.');
  execFileSync(process.execPath,[path.join(root,'scripts/build-demo.mjs')]);
  assert.equal(read('.build/public-studio.html'),generated);
});

test('Weekly runbook round trips reviewed settings and rejects other schemas and reference inputs', () => {
  const raw = core.parseDelimited('ID,Count\n001,10', 'example.csv', 'csv', ',').value;
  const profile = core.createImportProfile(raw, 1, [{id:'record_id',label:'ID',required:true}], [
    {sourceColumnId:'column-1',observedHeader:'ID',targetFieldId:'record_id',type:'text'}
  ]).value;
  const recipe = {schemaVersion:1,steps:[],outputId:'input',analysis:{definitions:[{id:'visits'}],options:{},cap:100}};
  const value = core.createWeeklyRunbook(profile, recipe);
  assert.equal(value.status,'ok');
  assert.equal(value.value.kind,'aaiaw-weekly-report');
  const headerless = {...profile,headerRow:0};
  assert.equal(core.createWeeklyRunbook(headerless,recipe).diagnostics[0].code,'weekly.headers');
  for (const [headers,observedHeader] of [[['ID',' id '],'ID'],[['','Count'],'']]) {
    const ambiguous = {...profile,headerSignature:headers,mappings:[{...profile.mappings[0],observedHeader}]};
    assert.equal(core.decodeWeeklyRunbook(JSON.stringify({...value.value,profile:ambiguous})).diagnostics[0].code,'weekly.headers');
  }
  const encoded = JSON.stringify(value.value);
  assert.equal(JSON.stringify(core.decodeWeeklyRunbook(encoded).value),encoded);
  assert.doesNotMatch(encoded, /001/);
  const unsupported=[
    ['{','weekly.json'],
    [' '.repeat(core.WEEKLY_RUNBOOK_MAX_BYTES+1),'weekly.size'],
    [JSON.stringify(profile),'weekly.schema'],
    [JSON.stringify({...value.value,schemaVersion:2}),'weekly.schema'],
    [JSON.stringify({...value.value,rows:[]}),'weekly.schema']
  ];
  for (const [data,code] of unsupported) assert.equal(core.decodeWeeklyRunbook(data).diagnostics[0].code,code);
  for (const changed of [
    {...recipe,outputId:'reference'},
    {...recipe,outputId:'checked',steps:[{operation:'validate',inputIds:['reference'],outputId:'checked',parameters:{required:[],uniqueKeys:[],strict:true}}]},
    {...recipe,steps:[{operation:'join',inputIds:['input','reference'],outputId:'joined',parameters:{leftKey:'record_id',rightKey:'record_id',mode:'inner',cardinality:'one-to-one'}}]},
    {schemaVersion:1,steps:[],outputId:'input'}
  ]) assert.equal(core.createWeeklyRunbook(profile,changed).diagnostics[0].code,'weekly.scope');
});
