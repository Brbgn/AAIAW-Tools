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

  function ask(worker, type) {
    if (!worker || worker.scriptURL !== workerURL) return Promise.reject(new Error('Worker unavailable'));
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => {
        channel.port1.close();
        reject(new Error('Worker did not answer'));
      }, type === 'aaiaw-repair' ? 120000 : 5000);
      channel.port1.onmessage = ({ data }) => {
        clearTimeout(timer);
        channel.port1.close();
        if (typeof data?.complete === 'boolean') resolve(data);
        else reject(new Error('Could not verify offline files'));
      };
      worker.postMessage({ type }, [channel.port2]);
    });
  }

  button.addEventListener('click', async () => {
    button.disabled = true;
    open.hidden = true;
    show('checking', 'Checking for an update and verifying the offline files…');
    try {
      const reg = await navigator.serviceWorker.getRegistration(base);
      if (reg?.scope !== base) throw new Error('Registration unavailable');
      if (!reg.waiting) {
        try {
          await reg.update();
        } catch { /* An exact repair of the current snapshot may still be possible. */ }
      }
      const installing = reg.installing;
      if (installing?.state === 'installing') {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            installing.removeEventListener('statechange', changed);
            reject(new Error('Update still preparing'));
          }, 120000);
          function changed() {
            if (installing.state === 'installing') return;
            clearTimeout(timer);
            installing.removeEventListener('statechange', changed);
            resolve();
          }
          installing.addEventListener('statechange', changed);
          changed();
        });
      }
      const waiting = reg.waiting;
      const worker = waiting || reg.active;
      let info = await ask(worker, 'aaiaw-status');
      if (!info.complete) info = await ask(worker, 'aaiaw-repair');
      if (worker !== (reg.waiting || reg.active) || !info.complete) {
        show('recovery-required', 'The offline copy is not ready. Reconnect and check again, or use the standalone download.');
      } else if (waiting) {
        show('update-waiting', 'Update downloaded and verified. Save or export work in any other AAIAW windows, then close all AAIAW tabs and app windows (including this one) and reopen AAIAW.');
      } else {
        open.hidden = false;
        show('ready', 'The offline copy is verified again. Open AAIAW when ready.');
      }
    } catch {
      show('failed', 'Could not verify an update. Reconnect and check again, or use the standalone download.');
    } finally {
      button.disabled = false;
    }
  });
  button.hidden = false;
})();
