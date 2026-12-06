/* A real worker-enabled, project-subpath server for AAIAW PWA tests. */
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const root = path.resolve(__dirname, '../..');
const projectPath = '/AAIAW-Tools/';
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8', '.csv': 'text/csv', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2'
};
const run = promisify(execFile);

async function snapshot(repo) {
  const worker = await fs.readFile(path.join(repo, 'service-worker.js'), 'utf8');
  const build = worker.match(/^const BUILD = "([0-9a-f]{64})";$/m)?.[1];
  const json = worker.match(/^const SNAPSHOT = (\{[\s\S]*?\});$/m)?.[1];
  assert.ok(build && json, 'Expected generated version and resource inventory in worker');
  const data = JSON.parse(json);
  assert.ok(data.resources && data.aliases);
  return { build, ...data };
}

async function fixture(t) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aaiaw-pwa-'));
  t.after(() => fs.rm(temporary, { recursive: true, force: true }));
  const next = path.join(temporary, 'next');
  const omit = new Set(['.git', 'node_modules', 'release-assets', '.build', '__pycache__']);
  await fs.cp(root, next, { recursive: true, filter: source => !omit.has(path.basename(source)) });
  // A harmless byte difference in a real required local asset. Use the actual
  // generator for B so the test is not a second implementation of hashing.
  const changed = 'assets/site.css';
  await fs.appendFile(path.join(next, changed), '\n/* AAIAW PWA browser test build B. */\n');
  const changedApp = '07-Can-We-Cover-It/index.html';
  await fs.appendFile(path.join(next, changedApp), '\n<!-- AAIAW PWA browser test tool build B. -->\n');
  const homepage = path.join(next, 'index.html');
  await fs.writeFile(homepage, (await fs.readFile(homepage, 'utf8')).replace('</body>', '<!-- AAIAW PWA browser test homepage build B. -->\n</body>'));
  await run('python3', ['development/scripts/generate_pwa.py'], { cwd: next });
  const a = await snapshot(root);
  const b = await snapshot(next);
  assert.notEqual(a.resources['index.html'], b.resources['index.html'], 'B must contain distinct homepage bytes');
  assert.notEqual(a.build, b.build, 'A real asset change must advance the worker build ID');
  return { a, b, next, changed, changedApp };
}

async function projectServer(t) {
  let directory = root, blocked = new Set(), offline = false;
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    requests.push({ path: url.pathname, query: url.search, method: req.method });
    try {
      if (url.pathname === '/sibling/') {
        res.writeHead(200, { 'Content-Type': mime['.html'], 'Cache-Control': 'no-store' });
        return res.end('<!doctype html><title>Sibling project</title><p>Sibling project</p>');
      }
      if (!url.pathname.startsWith(projectPath)) return res.writeHead(404).end();
      // Keep navigator/Playwright transport available so all engines dispatch
      // request events to the real worker, but no project request can succeed.
      if (offline) return res.writeHead(503, { 'Cache-Control': 'no-store' }).end('Project network unavailable in this test');
      const relative = decodeURIComponent(url.pathname.slice(projectPath.length));
      const repo = directory;
      let file = path.resolve(repo, relative);
      if (file !== repo && !file.startsWith(repo + path.sep)) return res.writeHead(404).end();
      if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
      const key = path.relative(repo, file).split(path.sep).join('/');
      if (blocked.has(key)) return res.writeHead(503, { 'Cache-Control': 'no-store' }).end('Temporarily unavailable in this test');
      const bytes = await fs.readFile(file);
      res.writeHead(200, {
        'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      return res.end(bytes);
    } catch (error) {
      if (!res.headersSent) res.writeHead(['ENOENT', 'ENOTDIR'].includes(error.code) ? 404 : 500);
      return res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    origin, base: origin + projectPath, requests,
    setOffline(value) { offline = value; },
    release(repo, missing = []) { directory = repo; blocked = new Set(missing); },
    async waitForRequest(expected, since = 0) {
      for (let attempt = 0; attempt < 300; attempt += 1) {
        if (requests.slice(since).some(item => item.path === expected)) return;
        await delay(50);
      }
      assert.fail('Expected request was not made: ' + expected);
    }
  };
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

module.exports = { root, projectPath, snapshot, fixture, projectServer, sha256 };
