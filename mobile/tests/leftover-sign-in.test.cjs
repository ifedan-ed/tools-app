// The iPhone's Keychain keeps the session token when the app is deleted. A
// fresh install that finds one forgets it before deciding who is signed in
// (src/lib/storage.ts); an update of an installed app keeps its sign-in.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const keychain = new Map();
const appStorage = new Map();
const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' } });
stub('expo-secure-store', {
  getItemAsync: async (k) => keychain.get(k) ?? null,
  setItemAsync: async (k, v) => { keychain.set(k, v); },
  deleteItemAsync: async (k) => { keychain.delete(k); },
});
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: {
    getItem: async (k) => appStorage.get(k) ?? null,
    setItem: async (k, v) => { appStorage.set(k, v); },
    getAllKeys: async () => [...appStorage.keys()],
  },
});
const { forgetLeftovers, load } = require('../src/lib/storage.ts');

beforeEach(() => {
  keychain.clear();
  appStorage.clear();
  keychain.set('token', 'previous-owner');
  keychain.set('server', 'https://app.example.test');
});

test('a fresh install forgets the sign-in the Keychain kept', async () => {
  await forgetLeftovers();
  assert.equal(await load('token'), null);
  assert.equal(await load('server'), null);
  assert.equal(appStorage.get('pa:installed'), '1');
});

test('an update of an installed app stays signed in', async () => {
  appStorage.set('pa:cache', '{}');
  await forgetLeftovers();
  assert.equal(await load('token'), 'previous-owner');
  // And from then on, whatever the storage holds.
  appStorage.delete('pa:cache');
  await forgetLeftovers();
  assert.equal(await load('token'), 'previous-owner');
});
