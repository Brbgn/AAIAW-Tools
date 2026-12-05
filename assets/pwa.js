(() => {
  'use strict';
  const panel = document.getElementById('pwa-tools');
  if (!panel || !['https:', 'http:'].includes(location.protocol)) return;
  const status = document.getElementById('pwa-status');
  const connection = document.getElementById('pwa-connection');
  const prepare = document.getElementById('pwa-prepare');
  const update = document.getElementById('pwa-update');
  const install = document.getElementById('pwa-install');
  const reopen = document.getElementById('pwa-reopen');
  const base = new URL('../', document.currentScript.src);
  const workerURL = new URL('service-worker.js', base).href;
  let registration;
  let installEvent;
  let preparing = false;
  let checking = false;
  let operation;
  let failed = false;
  const observed = new WeakSet();

  panel.hidden = false;
  function setStatus(state, message) {
    status.dataset.state = state;
    reopen.hidden = state !== 'prepared';
    if (status.textContent !== message) status.textContent = message;
  }

  function showConnection() {
    connection.textContent = navigator.onLine
      ? 'Browser reports online. Offline readiness is checked separately.'
      : 'Browser reports offline. Internet links and AI services may not work.';
  }
  showConnection();

  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    setStatus('unavailable', 'Offline preparation is not supported in this browser or address. Use the standalone downloads.');
    return;
  }

  addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installEvent = event;
    install.hidden = false;
  });
  install.addEventListener('click', async () => {
    if (!installEvent) return;
    const event = installEvent;
    installEvent = undefined;
    install.hidden = true;
    try {
      await event.prompt();
    } catch { /* Browser instructions are still available. */ }
  });
  addEventListener('appinstalled', () => {
    install.hidden = true;
    installEvent = undefined;
  });

  function ask(worker, type) {
    if (!worker || worker.scriptURL !== workerURL) return Promise.reject(new Error('AAIAW worker unavailable'));
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => {
        channel.port1.close();
        reject(new Error('AAIAW worker did not answer'));
      }, type === 'aaiaw-repair' ? 120000 : 5000);
      channel.port1.onmessage = event => {
        clearTimeout(timer);
        channel.port1.close();
        if (event.data?.error) reject(new Error('AAIAW offline action failed'));
        else resolve(event.data);
      };
      worker.postMessage({ type }, [channel.port2]);
    });
  }

  let updateCounter = 0;
  async function render() {
    const current = ++updateCounter;
    prepare.disabled = preparing || !navigator.onLine;
    update.disabled = checking || !navigator.onLine;
    update.hidden = !registration?.active;
    if (registration?.waiting) {
      setStatus('update-waiting', 'Update downloaded. Save or export your work, then close all AAIAW tabs and app windows and reopen. Nothing reloads automatically.');
      return;
    }
    if (preparing || registration?.installing) {
      setStatus('preparing', 'Preparing and verifying the offline collection…');
      return;
    }
    if (checking) {
      setStatus('checking', 'Checking for an update…');
      return;
    }
    if (!registration?.active) {
      if (failed) {
        setStatus('failed', 'The offline collection could not be verified. Reconnect and try again, or use the standalone downloads.');
      } else {
        setStatus('not-prepared', 'This browser has not prepared AAIAW for offline use.');
      }
      return;
    }
    const controller = navigator.serviceWorker.controller;
    const controlled = controller?.scriptURL === workerURL;
    try {
      const info = await ask(controlled ? controller : registration.active, 'aaiaw-status');
      if (current !== updateCounter) return;
      if (failed && info.complete) {
        setStatus('failed', 'The update could not be verified. The last verified offline collection is still available. Reconnect and try again.');
      } else if (failed) {
        setStatus('failed', 'The offline collection could not be repaired. Reconnect and try again, or use the standalone downloads.');
      } else if (!info.complete) {
        setStatus('recovery-required', 'Some offline files are missing. Reconnect and prepare again without clearing site data.');
      } else if (controlled) {
        setStatus('ready', 'AAIAW is ready for offline use in this browser. Keep backups of important projects.');
      } else {
        setStatus('prepared', 'Offline files verified. Open AAIAW again after saving your work to start using the prepared copy.');
      }
    } catch {
      if (current === updateCounter) setStatus('recovery-required', 'Could not verify offline files. Reconnect and prepare again without clearing site data.');
    }
  }

  function observe(worker) {
    if (!worker || observed.has(worker)) return;
    observed.add(worker);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !registration?.waiting) failed = true;
      if (worker.state === 'activated') failed = false;
      if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') preparing = false;
      void render();
    });
  }

  function attach(value) {
    if (!value || value.scope !== base.href) return;
    if (registration !== value) {
      registration = value;
      value.addEventListener('updatefound', () => {
        failed = false;
        observe(value.installing);
        void render();
      });
    }
    observe(value.installing);
    observe(value.waiting);
    observe(value.active);
  }

  prepare.addEventListener('click', async () => {
    if (operation) return;
    failed = false;
    preparing = true;
    void render();
    operation = (async () => {
      try {
        if (!registration?.active && !registration?.installing) {
          attach(await navigator.serviceWorker.register(workerURL, { scope: base.href, updateViaCache: 'none' }));
        }
        if (registration?.active && !registration.installing && !registration.waiting) {
          await ask(registration.active, 'aaiaw-repair');
        }
        if (!registration?.active && !registration?.installing && !registration?.waiting) failed = true;
      } catch {
        failed = true;
      } finally {
        preparing = !!registration?.installing;
        operation = undefined;
        void render();
      }
    })();
  });

  update.addEventListener('click', async () => {
    if (!registration || checking) return;
    failed = false;
    checking = true;
    void render();
    try {
      await registration.update();
      observe(registration.installing);
    } catch {
      failed = true;
    } finally {
      checking = false;
      void render();
    }
  });

  navigator.serviceWorker.addEventListener('message', event => {
    if (event.source?.scriptURL !== workerURL || event.data?.type !== 'aaiaw-progress') return;
    const { done, total } = event.data;
    if (!Number.isInteger(done) || !Number.isInteger(total) || done < 0 || done > total) return;
    setStatus('preparing', `Preparing offline files: ${done} of ${total} checked…`);
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => void render());
  for (const evt of ['online', 'offline']) {
    addEventListener(evt, () => { showConnection(); void render(); });
  }
  addEventListener('pageshow', () => void render());
  addEventListener('focus', () => void render());
  prepare.hidden = false;
  navigator.serviceWorker.getRegistration(base.href).then(value => {
    attach(value);
    void render();
  }).catch(() => {
    failed = true;
    void render();
  });
})();
