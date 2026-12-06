(() => {
  'use strict';
  const base = document.querySelector('main').dataset.scope;
  const workerURL = new URL('service-worker.js', base).href;
  const status = document.getElementById('pwa-recovery-status');
  const button = document.getElementById('pwa-recovery-check');
  const open = document.getElementById('pwa-recovery-open');
  function show(state, message) {
    status.dataset.state = state;
    status.textContent = message;
  }

  const sw = navigator.serviceWorker;
  const requests = new Map();
  const builds = new WeakMap();
  let nextRequest = 0;
  let checking = false;
  const usable = worker => worker?.scriptURL === workerURL && worker.state !== 'redundant';

  sw.addEventListener('message', ({ source, data }) => {
    const request = requests.get(data?.requestId);
    if (data?.type === 'aaiaw-result' && request?.worker === source) request.receive(data);
  });

  function ask(worker, type) {
    if (!usable(worker)) return Promise.reject(new Error('Worker unavailable'));
    return new Promise((resolve, reject) => {
      const requestId = String(++nextRequest);
      const channel = new MessageChannel();
      const cleanup = () => {
        clearTimeout(timer);
        channel.port1.close();
        channel.port2.close();
        requests.delete(requestId);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('Worker did not answer'));
      }, type === 'aaiaw-repair' ? 120000 : 5000);
      const receive = data => {
        cleanup();
        const build = data?.build;
        const earlier = builds.get(worker);
        if (!data?.error && typeof data?.complete === 'boolean' &&
            typeof build === 'string' && /^[a-f0-9]{64}$/.test(build) && (!earlier || earlier === build)) {
          builds.set(worker, build);
          resolve(data);
        } else reject(new Error('Could not verify offline files'));
      };
      requests.set(requestId, { worker, receive });
      channel.port1.onmessage = ({ data }) => receive(data);
      try { worker.postMessage({ type, requestId }, [channel.port2]); }
      catch {
        try { worker.postMessage({ type, requestId }); }
        catch (error) { cleanup(); reject(error); }
      }
    });
  }

  async function getRegistration() {
    const reg = await sw.getRegistration(base);
    return reg?.scope === base ? reg : undefined;
  }

  async function settle(earlier, waitForReplacement) {
    let fallback;
    for (let attempt = 0; 90 > attempt; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, 250));
      const reg = await getRegistration();
      if (usable(reg?.waiting)) return reg.waiting;
      const active = reg?.active;
      if (usable(active) && active.state === 'activated') {
        if (active !== earlier) return active;
        fallback = active;
        if (!waitForReplacement && !usable(reg?.installing) && attempt >= 5) return active;
      }
    }
    return fallback;
  }

  button.addEventListener('click', async () => {
    if (checking) return;
    checking = true;
    button.setAttribute('aria-disabled', 'true');
    open.hidden = true;
    show('checking', 'Checking for an update and verifying the offline files…');
    try {
      const reg = await getRegistration();
      if (!reg) throw new Error('Registration unavailable');
      const earlier = reg.active;
      let updateRejected = false;
      if (!usable(reg.waiting)) {
        try { await reg.update(); }
        catch {
          // A navigation-triggered check may have overlapped the explicit one.
          // Do not mistake the old active worker for the newly staged worker.
          updateRejected = true;
        }
      }
      const worker = await settle(earlier, updateRejected);
      let info = await ask(worker, 'aaiaw-status');
      if (!info.complete) info = await ask(worker, 'aaiaw-repair');
      const current = await getRegistration();
      if (worker !== (current?.waiting || current?.active) || !info.complete) {
        show('recovery-required', 'The offline copy is not ready. Reconnect and check again, or use the standalone download.');
      } else if (worker === current.waiting) {
        show('update-waiting', 'Update downloaded and verified. Save or export work in any other AAIAW windows, then close all AAIAW tabs and app windows (including this one) and reopen AAIAW.');
      } else {
        open.hidden = false;
        show('ready', 'The offline copy is verified again. Open AAIAW when ready.');
      }
    } catch {
      show('failed', 'Could not verify an update. Reconnect and check again, or use the standalone download.');
    } finally {
      checking = false;
      button.setAttribute('aria-disabled', 'false');
    }
  });
  button.hidden = false;
})();
