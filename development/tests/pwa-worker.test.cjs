/* Worker logic with deterministic Cache Storage and public HTTP response fixtures.
 * This is not a browser or native-installation test. */
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { root, fixture, snapshot, sha256 } = require('./pwa-harness.cjs');

const scope = 'https://example.invalid/AAIAW-Tools/';
const marker = scope + '.aaiaw-offline-complete';
const name = build => 'aaiaw-pwa-v1:' + scope + ':' + build;
const key = value => String(value.url ?? value);
const request = url => ({ url: new URL(url, scope).href, method: 'GET', mode: 'navigate', headers: new Headers() });

function memoryCaches() {
  const values = new Map(), writes = [];
  let refuseWrite = () => false;
  return {
    writes,
    failWrites(predicate) { refuseWrite = predicate; },
    async keys() { return [...values.keys()]; },
    async delete(cache) { return values.delete(cache); },
    async open(cache) {
      if (!values.has(cache)) values.set(cache, new Map());
      const files = values.get(cache);
      return {
        async match(input) { return files.get(key(input))?.clone(); },
        async put(input, response) {
          if (refuseWrite(cache, key(input))) throw new DOMException('Test quota reached', 'QuotaExceededError');
          writes.push([cache, key(input)]);
          files.set(key(input), response.clone());
        },
        async delete(input) { return files.delete(key(input)); }
      };
    }
  };
}

async function worker(repo, caches, serve = () => repo, registration = { scope }) {
  const handlers = new Map(), messages = [];
  const self = {
    registration,
    clients: { matchAll: async () => [{ url: scope, postMessage: value => messages.push(value) }] },
    addEventListener(event, callback) { handlers.set(event, callback); }
  };
  const fetch = async (url, opts) => {
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.redirect, 'error');
    const target = new URL(url);
    const directory = serve(target.pathname.slice('/AAIAW-Tools/'.length));
    if (!directory) throw new Error('Public asset unavailable in this test');
    const bytes = await fs.readFile(path.join(directory, target.pathname.slice('/AAIAW-Tools/'.length)));
    const response = new Response(bytes);
    Object.defineProperties(response, { type: { value: 'basic' }, url: { value: url } });
    return response;
  };
  vm.runInNewContext(await fs.readFile(path.join(repo, 'service-worker.js'), 'utf8'),
    { self, URL, caches, crypto: crypto.webcrypto, fetch, Response, Uint8Array });
  return {
    messages,
    async command(type) {
      let work, reply;
      handlers.get('message')({
        source: { url: scope },
        data: { type },
        ports: [{ postMessage(value) { reply = value; } }],
        waitUntil(task) { work = task; }
      });
      await work;
      return reply;
    },
    lifecycle(event) {
      let work;
      handlers.get(event)({ waitUntil(task) { work = task; } });
      assert.ok(work, 'Worker must extend its ' + event + ' lifecycle');
      return work;
    },
    fetch(req) {
      let response;
      handlers.get('fetch')({ request: req, respondWith(promise) { response = promise; } });
      return response;
    }
  };
}

test('Incomplete or incompatible staging cannot replace the verified active snapshot, and exact rollback is possible', async t => {
  const { a, b, next, changed } = await fixture(t);
  const stores = memoryCaches();
  const unrelated = await stores.open('unrelated-project-assets');
  await unrelated.put('https://example.invalid/sibling/', new Response('unrelated'));
  const original = await worker(root, stores);
  await original.lifecycle('install');
  const before = await stores.open(name(a.build));
  assert.equal(await (await before.match(marker)).text(), a.build);
  assert.deepEqual(stores.writes.at(-1), [name(a.build), marker], 'Completion marker must be the last write');
  await original.lifecycle('activate');

  // A publishing edge returning old bytes must fail closed even if it is an HTTP success.
  const mixed = await worker(next, stores, file => file === changed ? root : next);
  await assert.rejects(mixed.lifecycle('install'), /integrity/);
  assert.ok(!(await stores.keys()).some(key => key.includes(':staging:')), 'Broken isolated staging cache must be discarded');
  const pending = await stores.open(name(b.build));
  assert.equal(await pending.match(marker), undefined);
  assert.equal(await (await before.match(marker)).text(), a.build);

  stores.failWrites((cache, url) => cache === name(b.build) && url === scope + changed);
  const quota = await worker(next, stores);
  await assert.rejects(quota.lifecycle('install'), /quota/i);
  assert.ok(!(await stores.keys()).some(key => key.includes(':staging:')), 'Quota failure discards only the attempted staging cache');
  assert.equal(await pending.match(marker), undefined);
  stores.failWrites(() => false);
  await quota.lifecycle('install');
  const ready = await stores.open(name(b.build));
  assert.equal(await (await ready.match(marker)).text(), b.build);
  assert.equal(await (await before.match(marker)).text(), a.build, 'Staging does not evict an active snapshot');
  await quota.lifecycle('activate');
  assert.deepEqual((await stores.keys()).sort(), [name(b.build), 'unrelated-project-assets'].sort());

  const rollback = await worker(root, stores);
  await rollback.lifecycle('install');
  await rollback.lifecycle('activate');
  assert.equal(await (await (await stores.open(name(a.build))).match(marker)).text(), a.build);
  assert.equal(await (await unrelated.match('https://example.invalid/sibling/')).text(), 'unrelated');
});

test('Worker serves canonical public aliases only and returns honest recovery for an evicted resource', async () => {
  const a = await snapshot(root);
  const stores = memoryCaches();
  let network = true;
  const sw = await worker(root, stores, () => network ? root : null);
  await sw.lifecycle('install');
  assert.equal((await sw.fetch(request(''))).status, 200);
  const query = await sw.fetch(request('index.html?view=demo'));
  assert.equal(sha256(Buffer.from(await query.arrayBuffer())), a.resources['index.html']);
  const slashless = await sw.fetch(request('07-Can-We-Cover-It?view=demo'));
  assert.equal(slashless.status, 302);
  assert.equal(slashless.headers.get('location'), scope + '07-Can-We-Cover-It/');
  assert.equal(sw.fetch({ ...request('index.html?view=demo'), mode: 'cors' }), undefined);
  assert.equal(sw.fetch(request('/sibling/')), undefined);
  assert.equal(sw.fetch(request('unlisted.html')), undefined);
  assert.equal(sw.fetch({ ...request('index.html'), method: 'POST' }), undefined);

  const css = 'assets/site.css';
  await (await stores.open(name(a.build))).delete(scope + css);
  network = false;
  const unavailable = await sw.fetch(request(css));
  assert.equal(unavailable.status, 503);
  assert.match(await unavailable.text(), /not available offline/i);
  network = true;
  assert.equal((await sw.fetch(request(css))).status, 200);
  assert.ok(await (await stores.open(name(a.build))).match(scope + css));
});

test('Total eviction serves actionable recovery and a waiting snapshot cannot report complete after eviction', async t => {
  const { a, b, next, changed } = await fixture(t);
  const stores = memoryCaches();
  let deployed = root;
  const active = await worker(root, stores, () => deployed);
  await active.lifecycle('install');
  const waiting = await worker(next, stores);
  await waiting.lifecycle('install');
  assert.equal((await waiting.command('aaiaw-status')).complete, true);
  await (await stores.open(name(b.build))).delete(scope + changed);
  assert.equal((await waiting.command('aaiaw-status')).complete, false);
  assert.equal((await active.command('aaiaw-status')).complete, true);
  // A browser can naturally activate after all project windows close. If
  // B is incomplete during that handover, it must not clean up healthy A.
  await waiting.lifecycle('activate');
  assert.equal((await active.command('aaiaw-status')).complete, true);
  assert.equal((await waiting.command('aaiaw-repair')).complete, true);

  await stores.delete(name(a.build));
  deployed = next;
  const recovery = await active.fetch(request(''));
  assert.equal(recovery.status, 503);
  assert.match(recovery.headers.get('Content-Type'), /^text\/html/);
  const html = await recovery.text();
  assert.match(html, /id="pwa-recovery-check"/);
  assert.match(html, /id="pwa-recovery-status"/);
  assert.match(html, /clear site data/i);
  assert.ok(active.messages.some(message => message.type === 'aaiaw-snapshot-missing' && message.build === a.build));
  assert.equal((await waiting.command('aaiaw-status')).complete, true);
});

test('Hosted update status tolerates a missed event, distinguishes a timeout, and recovers on recheck', async () => {
  const script = await fs.readFile(path.join(root, 'assets/pwa.js'), 'utf8');
  for (const outcome of ['missed-event', 'disappeared', 'timeout']) {
    const nodes = new Map();
    function node() {
      const events = new Map();
      return { dataset: {}, addEventListener(type, cb) { events.set(type, cb); },
        setAttribute() {}, fire(type) { return events.get(type)?.(); } };
    }
    const names = ['tools', 'status', 'connection', 'prepare', 'update', 'install', 'reopen'];
    for (const part of names) nodes.set('pwa-' + part, node());
    const swUrl = scope + 'service-worker.js';
    const makeWorker = (state, build) => ({
      state, scriptURL: swUrl, addEventListener() {},
      postMessage({ requestId }, [port]) {
        queueMicrotask(() => port.send({ requestId, complete: true, build }));
      }
    });
    const first = makeWorker('activated', 'a'.repeat(64));
    const later = makeWorker('installing', 'b'.repeat(64));
    let verifying = false, installs = 0;
    const reg = {
      scope, active: first, addEventListener() {},
      async update() { verifying = true; this.installing = later; }
    };
    const serviceWorker = {
      controller: first, addEventListener() {},
      async getRegistration() {
        if (verifying && ++installs === 4) {
          // Browser changes slots but the page receives neither lifecycle event.
          if (outcome === 'missed-event') {
            later.state = 'installed';
            reg.waiting = later;
            reg.installing = undefined;
          } else if (outcome === 'disappeared') {
            later.state = 'redundant';
            reg.installing = undefined;
          }
        }
        return reg;
      }
    };
    const sandbox = {
      location: { protocol: 'https:' }, window: { isSecureContext: true },
      document: { getElementById: id => nodes.get(id), currentScript: { src: scope + 'assets/pwa.js' }, addEventListener() {} },
      navigator: { onLine: true, serviceWorker },
      URL, addEventListener() {}, clearTimeout() {},
      setTimeout(callback, milliseconds) {
        if (milliseconds === 250) queueMicrotask(callback);
        return 1;
      },
      MessageChannel: class {
        constructor() {
          this.port1 = { close() {} };
          this.port2 = { close() {}, send: data => this.port1.onmessage?.({ data }) };
        }
      }
    };
    vm.runInNewContext(script, sandbox);
    await new Promise(resolve => setImmediate(resolve));
    const status = nodes.get('pwa-status');
    assert.equal(status.dataset.state, 'ready');
    await nodes.get('pwa-update').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(status.dataset.state, outcome === 'missed-event' ? 'update-waiting' : 'failed');
    if (outcome !== 'missed-event') {
      assert.match(status.textContent, /last verified offline collection is still available/);
      verifying = false;
      reg.installing = undefined;
      reg.update = async () => {};
      await nodes.get('pwa-update').fire('click');
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(status.dataset.state, 'ready', 'no change after a clean check is not a failure');
    }
  }
});

test('A failed rollback to the active build never removes its canonical cache', async t => {
  const { a, b, next, changed } = await fixture(t);
  const stores = memoryCaches();
  const live = await worker(root, stores);
  await live.lifecycle('install');
  const waiting = await worker(next, stores);
  await waiting.lifecycle('install');
  const old = await stores.open(name(a.build));
  const intact = a.resources['index.html'];
  await old.delete(scope + changed);
  const rollback = await worker(root, stores, file => file === changed ? next : root);
  await assert.rejects(rollback.lifecycle('install'), /integrity/);
  assert.ok((await stores.keys()).includes(name(a.build)));
  assert.ok((await stores.keys()).includes(name(b.build)));
  assert.ok(!(await stores.keys()).some(key => key.includes(':staging:')));
  assert.equal(sha256(Buffer.from(await (await old.match(scope + 'index.html')).arrayBuffer())), intact);
  assert.equal(await (await old.match(marker)).text(), a.build, 'The returning installer cannot revoke an active marker');
  assert.equal((await live.command('aaiaw-status')).complete, false, 'A partial active snapshot cannot claim ready');
  assert.equal((await live.command('aaiaw-repair')).complete, true);
  assert.equal((await waiting.command('aaiaw-status')).complete, true);
});

test('Activation does not delete a newer candidate that starts during cache enumeration', async () => {
  const active = await snapshot(root);
  const stores = memoryCaches();
  const registration = { scope };
  const sw = await worker(root, stores, () => root, registration);
  await sw.lifecycle('install');
  const pending = name('0'.repeat(64)) + ':staging:newer';
  const list = stores.keys;
  stores.keys = async () => {
    registration.installing = { state: 'installing' };
    await (await stores.open(pending)).put(scope + 'index.html', new Response('Test candidate staging entry'));
    return list();
  };
  await sw.lifecycle('activate');
  assert.ok((await list()).includes(pending), 'Keep staging for the concurrently installing worker');
  assert.ok((await list()).includes(name(active.build)));
});
