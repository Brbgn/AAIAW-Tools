/* Browser regression tests. Run with Node 22+ and Playwright installed. */
'use strict';
const assert = require('node:assert/strict');
const { before, after } = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const playwright = require('playwright');
const engine = process.env.BROWSER || 'chromium';
assert.ok(['chromium','firefox','webkit'].includes(engine), 'Unsupported browser engine');

const root = path.resolve(__dirname, '../..');
let browser, server, base;

before(async () => {
  server = http.createServer(async (req, res) => {
    try {
      let file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
      if (file !== root && !file.startsWith(root + path.sep)) {
        res.writeHead(403).end(); return;
      }
      if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
      const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.txt':'text/plain; charset=utf-8','.csv':'text/csv','.svg':'image/svg+xml','.png':'image/png'};
      res.writeHead(200, {'Content-Type': types[path.extname(file)] || 'application/octet-stream'});
      res.end(await fs.readFile(file));
    } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject); server.listen(0, '127.0.0.1', resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await playwright[engine].launch({headless:true});
});
after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});
async function withPage(callback, options = {}) {
  const context = await browser.newContext({acceptDownloads:true, ...options, serviceWorkers:'block'});
  const page = await context.newPage();
  const errors = [], external = [];
  page.on('pageerror', e => errors.push(e.message));
  // Block outbound traffic before it can leave the test environment.
  context.on('request', r => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base + '/')) external.push('External HTTP(S) request');
  });
  await context.route(/^https?:\/\//, route => {
    if (route.request().url().startsWith(base + '/')) return route.continue();
    return route.abort();
  });
  await context.routeWebSocket('**/*', socket => {
    external.push('WebSocket connection');
    socket.close();
  });
  try { await callback(page, context); assert.deepEqual(errors, [], 'Browser script errors'); assert.deepEqual(external, [], 'Unexpected external network requests'); }
  finally { await context.close(); }
}

module.exports={root,withPage,getBase:()=>base};
