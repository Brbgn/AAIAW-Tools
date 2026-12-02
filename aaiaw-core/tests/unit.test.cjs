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
