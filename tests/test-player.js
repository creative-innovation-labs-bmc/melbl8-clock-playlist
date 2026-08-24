'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../playlist-core.js');

const playerSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...names) { names.forEach((name) => this.values.add(name)); }
  remove(...names) { names.forEach((name) => this.values.delete(name)); }
  contains(name) { return this.values.has(name); }
}

class FakeElement {
  constructor() {
    this.classList = new FakeClassList();
    this.hidden = false;
    this.textContent = '';
  }
}

class FakeFrame extends FakeElement {
  constructor() {
    super();
    this.listeners = new Map();
    this.srcSetCount = 0;
    this._src = '';
  }

  addEventListener(type, listener, options) {
    const list = this.listeners.get(type) || [];
    list.push({ listener, once: Boolean(options && options.once) });
    this.listeners.set(type, list);
  }

  removeEventListener(type, listener) {
    const list = this.listeners.get(type) || [];
    this.listeners.set(type, list.filter((entry) => entry.listener !== listener));
  }

  dispatch(type) {
    const list = (this.listeners.get(type) || []).slice();
    list.forEach((entry) => {
      if (entry.once) this.removeEventListener(type, entry.listener);
      entry.listener();
    });
  }

  set src(value) {
    this._src = value;
    this.srcSetCount += 1;
  }

  get src() { return this._src; }

  removeAttribute(name) {
    if (name === 'src') this._src = '';
  }
}

function buildHarness(preloadSeconds) {
  let now = 0;
  let nextTimerId = 1;
  const timeouts = new Map();
  const intervals = new Map();

  const frames = [new FakeFrame(), new FakeFrame()];
  frames[0].classList.add('is-active');

  const statusCard = new FakeElement();
  const statusTitle = new FakeElement();
  const statusDetail = new FakeElement();
  const elements = {
    'frame-a': frames[0],
    'frame-b': frames[1],
    'status-card': statusCard,
    'status-title': statusTitle,
    'status-detail': statusDetail
  };

  const document = {
    getElementById(id) { return elements[id]; },
    documentElement: { style: { setProperty() {} } }
  };

  function setTimeoutFn(fn, delay) {
    const id = nextTimerId++;
    timeouts.set(id, { fn, due: now + Number(delay || 0) });
    return id;
  }

  function clearTimeoutFn(id) { timeouts.delete(id); }

  function setIntervalFn(fn, delay) {
    const id = nextTimerId++;
    intervals.set(id, { fn, delay: Number(delay || 0) });
    return id;
  }

  function clearIntervalFn(id) { intervals.delete(id); }

  function advance(ms) {
    const target = now + ms;
    for (;;) {
      let nextId = null;
      let next = null;
      for (const [id, timer] of timeouts) {
        if (timer.due <= target && (!next || timer.due < next.due)) {
          nextId = id;
          next = timer;
        }
      }
      if (!next) break;
      now = next.due;
      timeouts.delete(nextId);
      next.fn();
    }
    now = target;
  }

  const clocks = [
    { id: 'a', name: 'Clock A', url: `${Core.ALLOWED_BASE}a/`, duration: 10, enabled: true },
    { id: 'b', name: 'Clock B', url: `${Core.ALLOWED_BASE}b/`, duration: 10, enabled: true }
  ];

  const config = {
    version: 1,
    defaultDuration: 10,
    transitionMs: 350,
    preloadSeconds,
    clocks
  };

  const windowObject = {
    ClockPlaylistCore: Core,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    setInterval: setIntervalFn,
    clearInterval: clearIntervalFn
  };

  class FakeDate extends Date {
    static now() { return now; }
  }

  const context = {
    window: windowObject,
    document,
    Date: FakeDate,
    console: { log() {}, warn() {}, error() {} },
    fetch: async () => ({ ok: true, json: async () => config })
  };

  vm.runInNewContext(playerSource, context, { filename: 'app.js' });

  return {
    frames,
    statusCard,
    advance,
    getTick() {
      const entry = [...intervals.values()].find((item) => item.delay === 250);
      assert.ok(entry, '250ms player tick interval should exist');
      return entry.fn;
    }
  };
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function startFirstClock(harness) {
  await flush();
  await flush();
  assert.equal(harness.frames[1].srcSetCount, 1, 'startup should request exactly one iframe');
  harness.frames[1].dispatch('load');
  await flush();
  assert.equal(harness.frames[1].classList.contains('is-active'), true, 'first clock should activate');
  assert.equal(harness.statusCard.hidden, true, 'startup loading card should disappear after activation');
  harness.advance(500);
}

async function testDeadlineLockWithoutPreload() {
  const harness = buildHarness(0);
  await startFirstClock(harness);
  const tick = harness.getTick();

  harness.advance(9500);
  tick();
  assert.equal(harness.frames[0].srcSetCount, 1, 'deadline should request the next iframe once');
  assert.equal(harness.frames[1].classList.contains('is-active'), true, 'current clock should stay visible while next clock loads');
  assert.equal(harness.statusCard.hidden, true, 'loading overlay must stay hidden during normal transitions');

  for (let i = 0; i < 20; i += 1) tick();
  assert.equal(harness.frames[0].srcSetCount, 1, 'repeated ticks must not start duplicate transitions');

  harness.frames[0].dispatch('load');
  await flush();
  assert.equal(harness.frames[0].classList.contains('is-active'), true, 'next clock should activate after its one load completes');
}

async function testPendingPreloadIsReused() {
  const harness = buildHarness(4);
  await startFirstClock(harness);
  const tick = harness.getTick();

  harness.advance(5500);
  tick();
  assert.equal(harness.frames[0].srcSetCount, 1, 'preload should request the next iframe once');

  harness.advance(4000);
  tick();
  for (let i = 0; i < 20; i += 1) tick();
  assert.equal(harness.frames[0].srcSetCount, 1, 'deadline must reuse an in-flight preload instead of reloading it');

  harness.frames[0].dispatch('load');
  await flush();
  assert.equal(harness.frames[0].classList.contains('is-active'), true, 'in-flight preload should activate when ready');
}

async function testFailedPreloadDoesNotHammerIframe() {
  const harness = buildHarness(4);
  await startFirstClock(harness);
  const tick = harness.getTick();

  harness.advance(5500);
  tick();
  assert.equal(harness.frames[0].srcSetCount, 1, 'preload should start once');
  harness.frames[0].dispatch('error');
  await flush();

  for (let i = 0; i < 20; i += 1) tick();
  assert.equal(harness.frames[0].srcSetCount, 1, 'failed preload must not be retried every 250ms');

  harness.advance(4000);
  tick();
  assert.equal(harness.frames[0].srcSetCount, 2, 'deadline may make one clean foreground retry');
}

(async () => {
  await testDeadlineLockWithoutPreload();
  await testPendingPreloadIsReused();
  await testFailedPreloadDoesNotHammerIframe();
  console.log('Player transition regression tests passed.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
