// updateOnReturn (lib/updates.ts) must not put in a waiting update while the
// app is busy (lib/busy.ts) — a recording in the background, or a composer
// with text not yet sent — even on a tab page it would otherwise trust.
require('./ts-hook.cjs');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

let changeHandler = null;
stub('react-native', {
  AppState: {
    addEventListener: (event, fn) => {
      changeHandler = fn;
      return { remove: () => { changeHandler = null; } };
    },
  },
});

const calls = { check: 0, fetch: 0, reload: 0 };
let available = true;
stub('expo-updates', {
  isEnabled: true,
  checkForUpdateAsync: async () => { calls.check++; return { isAvailable: available }; },
  fetchUpdateAsync: async () => { calls.fetch++; return { isNew: true }; },
  reloadAsync: async () => { calls.reload++; },
});

global.__DEV__ = false;

const { setBusy } = require('../src/lib/busy.ts');
const { updateOnReturn } = require('../src/lib/updates.ts');

const realNow = Date.now;
let now;

beforeEach(() => {
  now = 1_000_000;
  Date.now = () => now;
  changeHandler = null;
  available = true;
  calls.check = 0; calls.fetch = 0; calls.reload = 0;
  setBusy('test-recording', false);
});

afterEach(() => { Date.now = realNow; });

async function awayThenBack(awayMs) {
  await changeHandler('background');
  now += awayMs;
  await changeHandler('active');
}

test('away long enough, a safe page, nothing busy: the update goes in', async () => {
  updateOnReturn(() => true);
  await awayThenBack(6 * 60_000);
  assert.equal(calls.reload, 1);
});

test('not away long enough: no check is even made', async () => {
  updateOnReturn(() => true);
  await awayThenBack(60_000);
  assert.equal(calls.check, 0);
  assert.equal(calls.reload, 0);
});

test('away long enough but not a safe page: fetched, never put in', async () => {
  updateOnReturn(() => false);
  await awayThenBack(6 * 60_000);
  assert.equal(calls.fetch, 1);
  assert.equal(calls.reload, 0);
});

test('a safe page but something busy (a recording, or unsent text): fetched, never put in', async () => {
  updateOnReturn(() => true);
  setBusy('test-recording', true);
  await awayThenBack(6 * 60_000);
  assert.equal(calls.fetch, 1);
  assert.equal(calls.reload, 0, 'the recorder (or a composer) in the background must survive this restart');
  setBusy('test-recording', false);
});

test('busy when the app goes away but clear again by the time it comes back: goes in', async () => {
  updateOnReturn(() => true);
  setBusy('test-recording', true);
  await changeHandler('background');
  setBusy('test-recording', false); // the recording stopped while the app was away
  now += 6 * 60_000;
  await changeHandler('active');
  assert.equal(calls.reload, 1, 'only the state at the moment of return matters');
});

test('no update waiting: never reloads, busy or not', async () => {
  available = false;
  updateOnReturn(() => true);
  await awayThenBack(6 * 60_000);
  assert.equal(calls.check, 1);
  assert.equal(calls.fetch, 0);
  assert.equal(calls.reload, 0);
});
