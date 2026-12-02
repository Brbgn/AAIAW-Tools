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
