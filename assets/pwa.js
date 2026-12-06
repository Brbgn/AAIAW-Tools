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
  let updateAttempt;
  let operation;
  let repairing;
  let progress;
  const builds = new WeakMap();
  let failed = false;
  const observed = new WeakSet();
  const observedRegistrations = new WeakSet();
  const requests = new Map();
  let nextRequest = 0;
  let refreshCounter = 0;
  const isInstalling = worker => ['installing', 'installed'].includes(worker?.state);
  const installingWorker = () => isInstalling(registration?.installing) ? registration.installing : undefined;
  const isUsable = worker => worker?.scriptURL === workerURL && worker.state !== 'redundant';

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
      const requestId = String(++nextRequest);
      const cleanup = () => {
        clearTimeout(timer);
        channel.port1.close();
        channel.port2.close();
        requests.delete(requestId);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('AAIAW worker did not answer'));
      }, type === 'aaiaw-repair' ? 120000 : 5000);
      const receive = data => {
        cleanup();
        if (data?.error || typeof data?.complete !== 'boolean' || !recordBuild(worker, data?.build)) {
          reject(new Error('AAIAW offline action failed'));
        } else resolve(data);
      };
      requests.set(requestId, { worker, receive });
      channel.port1.onmessage = event => receive(event.data);
      try {
        worker.postMessage({ type, requestId }, [channel.port2]);
      } catch {
        // Some implementations cannot transfer a port to every worker state.
        try { worker.postMessage({ type, requestId }); }
        catch (error) { cleanup(); reject(error); }
      }
    });
  }

  function recordBuild(worker, build) {
    if (typeof build !== 'string' || !/^[a-f0-9]{64}$/.test(build)) return false;
    const known = builds.get(worker);
    if (known && known !== build) return false;
    builds.set(worker, build);
    return true;
  }

  let updateCounter = 0;
  async function render() {
    const current = ++updateCounter;
    prepare.setAttribute('aria-disabled', String(preparing || checking || !navigator.onLine));
    update.setAttribute('aria-disabled', String(checking || preparing || !navigator.onLine));
    update.hidden = !registration?.active;
    const busy = repairing || installingWorker();
    if (preparing || busy && !failed) {
      const currentProgress = busy && progress?.worker === busy ? progress : undefined;
      setStatus('preparing', currentProgress
        ? `Preparing offline files: ${currentProgress.done} of ${currentProgress.total} checked…`
        : 'Preparing and verifying the offline collection…');
      return;
    }
    if (checking) {
      setStatus('checking', 'Checking for an update…');
      return;
    }
    const waiting = registration?.waiting;
    if (waiting) {
      if (!['update-waiting', 'recovery-required'].includes(status.dataset.state)) {
        setStatus('checking', 'Verifying the downloaded update…');
      }
      try {
        const info = await ask(waiting, 'aaiaw-status');
        if (current !== updateCounter || waiting !== registration?.waiting) return;
        if (info.complete) {
          failed = false;
          setStatus('update-waiting', 'Update files last verified in this window. Save or export your work, then close all AAIAW tabs and app windows and reopen. Nothing reloads automatically.');
          return;
        }
      } catch {
        if (current !== updateCounter || waiting !== registration?.waiting) return;
      }
      setStatus('recovery-required', 'The update is missing some files. Reconnect and choose Prepare for offline use to finish downloading it before closing this window.');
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
    const worker = controlled ? controller : registration.active;
    try {
      const info = await ask(worker, 'aaiaw-status');
      if (current !== updateCounter || worker !== (controlled ? navigator.serviceWorker.controller : registration?.active)) return;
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
      if (progress?.worker === worker) progress = undefined;
      void refreshAndRender();
    });
  }

  function attach(value) {
    registration = value?.scope === base.href ? value : undefined;
    if (!registration) return;
    if (!observedRegistrations.has(value)) {
      observedRegistrations.add(value);
      value.addEventListener('updatefound', () => {
        failed = false;
        if (updateAttempt && value.installing) updateAttempt.sawCandidate = true;
        observe(value.installing);
        void refreshAndRender();
      });
    }
    observe(value.installing);
    observe(value.waiting);
    observe(value.active);
  }

  async function rediscover() {
    const current = ++refreshCounter;
    const value = await navigator.serviceWorker.getRegistration(base.href);
    if (current === refreshCounter) attach(value);
    return registration;
  }

  async function refreshAndRender() {
    try { await rediscover(); } catch { /* Retain the last known registration. */ }
    void render();
  }

  async function settle(previousActive, evidence) {
    // Limit rechecks to recent explicit actions: some engines publish the
    // worker's statechange before the registration slots are updated.
    for (let attempt = 0; attempt < 90; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, 250));
      await rediscover();
      const waiting = registration?.waiting;
      const active = registration?.active;
      const installing = registration?.installing;
      if (evidence && installing) evidence.sawCandidate = true;
      if (isUsable(waiting)) return waiting;
      if (active?.state === 'activated' && active !== previousActive) return active;
      if (previousActive && !installingWorker() && active?.state !== 'activating' && attempt >= 5) {
        return isUsable(active) && !evidence?.sawCandidate ? active : undefined;
      }
      if (!previousActive && !installingWorker() && active?.state !== 'activating' && attempt >= 12) return undefined;
    }
    return undefined;
  }

  prepare.addEventListener('click', async () => {
    if (operation || checking || !navigator.onLine) return;
    failed = false;
    progress = undefined;
    preparing = true;
    void render();
    operation = (async () => {
      try {
        await rediscover();
        repairing = registration?.waiting || registration?.active;
        if (!isUsable(repairing) || installingWorker()) {
          repairing = undefined;
          for (let attempt = 0; attempt < 2 && !repairing; attempt++) {
            if (!installingWorker()) {
              try {
                const registered = await navigator.serviceWorker.register(workerURL, { scope: base.href, updateViaCache: 'none' });
                attach(registered);
                if (!isUsable(registered.active) && !isUsable(registered.waiting) && !installingWorker()) {
                  try { await registered.update(); } catch { /* Empty failed registration. */ }
                }
              } catch {
                // Some engines reject the first explicit job while an earlier
                // job is becoming redundant. Read the actual registration slots.
              }
            }
            repairing = await settle();
          }
        }
        if (!isUsable(repairing)) failed = true;
        else {
          const result = await ask(repairing, 'aaiaw-repair');
          failed = !result.complete;
        }
      } catch {
        failed = true;
      } finally {
        preparing = false;
        repairing = undefined;
        progress = undefined;
        operation = undefined;
        void refreshAndRender();
      }
    })();
  });

  update.addEventListener('click', async () => {
    if (checking || operation || !navigator.onLine) return;
    failed = false;
    checking = true;
    const evidence = { sawCandidate: false };
    updateAttempt = evidence;
    void render();
    try {
      await rediscover();
      if (!isUsable(registration?.active)) throw new Error('AAIAW worker unavailable');
      const previousActive = registration.active;
      await registration.update();
      if (registration.installing) evidence.sawCandidate = true;
      observe(registration.installing);
      const settled = await settle(previousActive, evidence);
      failed ||= !isUsable(settled);
    } catch {
      failed = true;
    } finally {
      updateAttempt = undefined;
      checking = false;
      void refreshAndRender();
    }
  });

  navigator.serviceWorker.addEventListener('message', event => {
    const worker = event.source;
    const { type, build, done, total, requestId } = event.data || {};
    if (worker?.scriptURL !== workerURL) return;
    if (type === 'aaiaw-result') {
      const request = requests.get(requestId);
      if (request?.worker === worker) request.receive(event.data);
      return;
    }
    if (type === 'aaiaw-snapshot-missing' &&
        (worker === navigator.serviceWorker.controller || worker === registration?.active)) {
      if (!recordBuild(worker, build)) return;
      setStatus('recovery-required', 'Some offline files could not be recovered. Reconnect and prepare again without clearing site data.');
      void render();
      return;
    }
    const busy = repairing || installingWorker();
    if (type !== 'aaiaw-progress' || !busy || worker !== busy || !recordBuild(worker, build)) return;
    if (!Number.isInteger(done) || !Number.isInteger(total) || done < 0 || done > total) return;
    if (progress?.worker === worker && progress.done >= done) return;
    progress = { worker, done, total };
    void render();
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => void refreshAndRender());
  for (const evt of ['online', 'offline']) {
    addEventListener(evt, () => { showConnection(); void render(); });
  }
  addEventListener('pageshow', () => void refreshAndRender());
  addEventListener('focus', () => void refreshAndRender());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshAndRender();
  });
  prepare.hidden = false;
  void refreshAndRender();
})();
