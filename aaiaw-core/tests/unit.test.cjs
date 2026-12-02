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
