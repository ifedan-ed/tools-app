// The chat model is kept per account on this phone (pa:chatModel:<account>),
// as the website keeps it per account. A choice made before that (the
// phone-wide pa:chatModel) moves to the first account that reads it.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const store = new Map();
const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('@react-native-async-storage/async-storage', { __esModule: true, default: {
  getItem: async (k) => (store.has(k) ? store.get(k) : null),
  setItem: async (k, v) => { store.set(k, String(v)); },
  removeItem: async (k) => { store.delete(k); },
} });

const models = require('../src/lib/models.ts');
const tick = () => new Promise((r) => setImmediate(r));

test('the old phone-wide choice moves to the first account that reads it', async () => {
  store.set('pa:chatModel', 'model-b');
  assert.equal(await models.loadChatModel('7'), 'model-b');
  assert.equal(store.get('pa:chatModel:7'), 'model-b');
  assert.equal(store.has('pa:chatModel'), false, 'the old key is gone');
  assert.equal(await models.loadChatModel('8'), '', 'another account starts on the default');
});

test('each account keeps its own choice', async () => {
  models.setChatModel('model-c', '8');
  await tick();
  assert.equal(store.get('pa:chatModel:8'), 'model-c');
  assert.equal(store.get('pa:chatModel:7'), 'model-b');
  assert.equal(await models.loadChatModel('8'), 'model-c');
  models.setChatModel('', '8');
  await tick();
  assert.equal(store.has('pa:chatModel:8'), false, 'the default is no key at all');
});

test('before the account is known, a choice lives in memory only', async () => {
  models.setChatModel('model-d', null);
  await tick();
  assert.equal(await models.loadChatModel(null), 'model-d');
  assert.equal([...store.keys()].some((k) => k.endsWith(':') || k === 'pa:chatModel'), false);
});

test('an empty old key is simply removed', async () => {
  store.set('pa:chatModel', '');
  assert.equal(await models.loadChatModel('9'), '');
  assert.equal(store.has('pa:chatModel'), false);
  assert.equal(store.has('pa:chatModel:9'), false);
});
