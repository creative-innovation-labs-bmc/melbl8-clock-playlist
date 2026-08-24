(function () {
  'use strict';

  const Core = window.ClockPlaylistCore;
  const CONFIG_URL = 'playlist.json';
  const CONFIG_REFRESH_MS = 5 * 60 * 1000;
  const LOAD_TIMEOUT_MS = 15000;
  const RETRY_DELAY_MS = 900;
  const FALLBACKS = Object.freeze({ defaultDuration: 60, transitionMs: 350, preloadSeconds: 0, clocks: [] });

  const elements = {
    frames: [document.getElementById('frame-a'), document.getElementById('frame-b')],
    statusCard: document.getElementById('status-card'),
    statusTitle: document.getElementById('status-title'),
    statusDetail: document.getElementById('status-detail')
  };

  const frameLoadIds = new WeakMap();
  const frameLoadCancels = new WeakMap();

  let config = null;
  let configSignature = '';
  let queue = [];
  let currentClock = null;
  let lastPlayedId = null;
  let activeFrameIndex = 0;
  let preloaded = null;
  let preloadAttemptedId = null;
  let deadline = 0;
  let tickTimer = 0;
  let refreshTimer = 0;
  let transitionToken = 0;
  let transitionInProgress = false;

  initialise();

  async function initialise() {
    try {
      await refreshPublishedConfig(true);
      refreshTimer = window.setInterval(() => refreshPublishedConfig(false), CONFIG_REFRESH_MS);
    } catch (error) {
      showStatus('Playlist unavailable', error.message);
      console.error(error);
    }
  }

  async function refreshPublishedConfig(initialLoad) {
    try {
      const response = await fetch(`${CONFIG_URL}?v=${Date.now()}`, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer'
      });
      if (!response.ok) throw new Error(`Published playlist returned HTTP ${response.status}.`);
      const raw = await response.json();
      const clean = Core.sanitiseConfig(raw, FALLBACKS);
      if (!clean.clocks.length) throw new Error('Published playlist contains no clock entries.');
      if (!clean.clocks.some((clock) => clock.enabled)) throw new Error('Published playlist has no enabled clocks.');

      const nextSignature = JSON.stringify(clean);
      if (nextSignature === configSignature) return;

      config = clean;
      configSignature = nextSignature;
      document.documentElement.style.setProperty('--transition-ms', `${config.transitionMs}ms`);
      startPlaylist();
    } catch (error) {
      if (initialLoad || !config) throw error;
      console.warn('Playlist refresh rejected. Continuing with the last valid published configuration.', error);
    }
  }

  function startPlaylist() {
    window.clearInterval(tickTimer);
    queue = [];
    currentClock = null;
    lastPlayedId = null;
    preloaded = null;
    preloadAttemptedId = null;
    deadline = 0;
    transitionInProgress = false;
    transitionToken += 1;
    elements.frames.forEach(clearFrame);
    hideStatus();
    playNext();
    tickTimer = window.setInterval(tick, 250);
  }

  function playNext() {
    if (transitionInProgress) return;

    const candidates = config.clocks.filter((clock) => clock.enabled);
    if (!candidates.length) {
      showStatus('No clocks enabled', 'The published playlist contains no enabled clocks.');
      return;
    }
    if (!queue.length) queue = Core.buildShuffleBag(candidates, lastPlayedId);
    const nextId = queue.shift();
    const next = candidates.find((clock) => clock.id === nextId);
    if (!next) {
      queue = [];
      window.setTimeout(playNext, 250);
      return;
    }
    transitionTo(next);
  }

  function transitionTo(clock) {
    if (transitionInProgress) return;
    transitionInProgress = true;

    const token = ++transitionToken;
    const matchingPreload = preloaded && preloaded.clock.id === clock.id ? preloaded : null;
    const targetIndex = matchingPreload ? matchingPreload.frameIndex : 1 - activeFrameIndex;
    const frame = elements.frames[targetIndex];
    const usePreloaded = Boolean(matchingPreload && matchingPreload.ready);
    const preloadPromise = matchingPreload ? matchingPreload.promise : null;
    preloaded = null;

    const activate = function () {
      if (token !== transitionToken) return;
      const oldIndex = activeFrameIndex;
      activeFrameIndex = targetIndex;
      elements.frames[activeFrameIndex].classList.add('is-active');
      elements.frames[activeFrameIndex].classList.remove('is-loading');
      elements.frames[oldIndex].classList.remove('is-active', 'is-loading');
      window.setTimeout(() => {
        if (oldIndex !== activeFrameIndex) clearFrame(elements.frames[oldIndex]);
      }, config.transitionMs + 80);

      currentClock = clock;
      lastPlayedId = clock.id;
      preloadAttemptedId = null;
      deadline = Date.now() + clock.duration * 1000;
      transitionInProgress = false;
      hideStatus();
    };

    const fail = function (error) {
      console.warn('Clock failed to load.', clock.url, error);
      if (token !== transitionToken) return;

      clearFrame(frame);
      if (!currentClock) showStatus('Skipping unavailable clock', clock.name);
      else hideStatus();

      window.setTimeout(() => {
        if (token !== transitionToken) return;
        preloadAttemptedId = null;
        transitionInProgress = false;
        playNext();
      }, RETRY_DELAY_MS);
    };

    if (usePreloaded) {
      activate();
      return;
    }

    // Once the installation is running, keep the current clock cleanly on screen
    // while the next frame finishes loading. Only show the loading card on startup.
    if (!currentClock) showStatus('Loading clock', clock.name);
    else hideStatus();

    const readyPromise = preloadPromise || loadFrame(frame, clock);
    readyPromise.then(activate).catch(fail);
  }

  function cancelPendingFrameLoad(frame) {
    const cancel = frameLoadCancels.get(frame);
    if (!cancel) return;
    frameLoadCancels.delete(frame);
    cancel();
  }

  function loadFrame(frame, clock) {
    cancelPendingFrameLoad(frame);

    const loadId = (frameLoadIds.get(frame) || 0) + 1;
    frameLoadIds.set(frame, loadId);

    return new Promise((resolve, reject) => {
      let settled = false;
      let timeout = 0;

      function cleanup() {
        if (timeout) window.clearTimeout(timeout);
        frame.removeEventListener('load', onLoad);
        frame.removeEventListener('error', onError);
        if (frameLoadCancels.get(frame) === cancel) frameLoadCancels.delete(frame);
      }

      function finish(ok, reason) {
        if (settled) return;
        settled = true;
        cleanup();

        if (frameLoadIds.get(frame) !== loadId) {
          reject(new Error('Superseded.'));
          return;
        }
        if (ok) resolve();
        else reject(new Error(reason || 'Load timeout or frame error.'));
      }

      function cancel() { finish(false, 'Cancelled.'); }
      function onLoad() { finish(true); }
      function onError() { finish(false); }

      frameLoadCancels.set(frame, cancel);
      frame.addEventListener('load', onLoad, { once: true });
      frame.addEventListener('error', onError, { once: true });
      frame.classList.add('is-loading');
      timeout = window.setTimeout(() => finish(false), LOAD_TIMEOUT_MS);

      try {
        frame.src = Core.normaliseUrl(clock.url);
      } catch (error) {
        finish(false, error.message);
      }
    });
  }

  function clearFrame(frame) {
    frameLoadIds.set(frame, (frameLoadIds.get(frame) || 0) + 1);
    cancelPendingFrameLoad(frame);
    frame.classList.remove('is-active', 'is-loading');
    frame.removeAttribute('src');
  }

  function tick() {
    if (!currentClock || transitionInProgress) return;

    const remaining = Math.max(0, deadline - Date.now());
    if (!preloaded && queue.length && remaining <= config.preloadSeconds * 1000 && config.preloadSeconds > 0) preloadNext();
    if (remaining <= 0) playNext();
  }

  function preloadNext() {
    const nextId = queue[0];
    const clock = config.clocks.find((item) => item.enabled && item.id === nextId);
    if (!clock || preloadAttemptedId === nextId) return;

    preloadAttemptedId = nextId;
    const frameIndex = 1 - activeFrameIndex;
    const frame = elements.frames[frameIndex];
    const entry = { clock, frameIndex, ready: false, promise: null };
    const promise = loadFrame(frame, clock);
    entry.promise = promise;
    preloaded = entry;

    promise.then(() => {
      if (preloaded === entry) preloaded.ready = true;
    }).catch(() => {
      if (preloaded === entry) preloaded = null;
    });
  }

  function showStatus(title, detail) {
    elements.statusTitle.textContent = title;
    elements.statusDetail.textContent = detail;
    elements.statusCard.hidden = false;
  }

  function hideStatus() {
    elements.statusCard.hidden = true;
  }
})();
