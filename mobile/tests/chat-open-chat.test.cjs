// lib/openChat.ts: the chat that was open is reopened on a cold start only
// if it was used within 12 hours; kept per account; cleared by New chat and
// on sign-out (lib/chats.ts's clearDrafts). The screen reopening it on a
// cold start (quietly, skipping a chat deleted elsewhere, without counting
// the reopening as use) is held by chat-redesign.spec.js in the browser build.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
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
  getAllKeys: async () => Array.from(store.keys()),
  multiRemove: async (keys) => { keys.forEach((k) => store.delete(k)); },
} });
stub('expo-crypto', { __esModule: true, randomUUID: () => 'aaaaaaaa-0000-4000-8000-000000000000' });

const open = require('../src/lib/openChat.ts');
const { clearDrafts, saveDraft, draftKey } = require('../src/lib/chats.ts');

const HOUR = 3600_000;
const NOW = Date.UTC(2026, 9, 8, 15);

beforeEach(() => store.clear());

test('12 hours is the window', () => {
  assert.equal(open.REOPEN_MS, 12 * HOUR);
});

test('a chat used within 12 hours is reopened; one used longer ago is not', async () => {
  await open.rememberOpenChat('7', 31, NOW - 11 * HOUR);
  assert.equal(await open.chatToReopen('7', NOW), 31);
  await open.rememberOpenChat('7', 31, NOW - 13 * HOUR);
  assert.equal(await open.chatToReopen('7', NOW), null);
  await open.rememberOpenChat('7', 31, NOW - 12 * HOUR);
  assert.equal(await open.chatToReopen('7', NOW), null, 'exactly 12 hours is too long');
});

test('per account: another account on the phone has its own, or none', async () => {
  await open.rememberOpenChat('7', 31, NOW);
  await open.rememberOpenChat('8', 44, NOW);
  assert.equal(await open.chatToReopen('7', NOW), 31);
  assert.equal(await open.chatToReopen('8', NOW), 44);
  assert.equal(await open.chatToReopen('9', NOW), null);
  assert.equal(await open.chatToReopen(null, NOW), null, 'no account known yet: nothing');
  assert.deepEqual(JSON.parse(store.get('pa:openChat:7')), { id: 31, at: NOW });
});

test('asking a question refreshes the time; New chat forgets it', async () => {
  await open.rememberOpenChat('7', 31, NOW - 20 * HOUR);
  await open.rememberOpenChat('7', 31, NOW - HOUR);
  assert.equal(await open.chatToReopen('7', NOW), 31);
  await open.forgetOpenChat('7');
  assert.equal(await open.chatToReopen('7', NOW), null);
});

test('signing out clears every account\'s open chat with the drafts', async () => {
  await open.rememberOpenChat('7', 31, NOW);
  await open.rememberOpenChat('8', 44, NOW);
  await saveDraft(draftKey('7', 31), 'half a question');
  store.set('pa:chatModel:7', 'model-b');
  await clearDrafts();
  assert.equal(await open.chatToReopen('7', NOW), null);
  assert.equal(await open.chatToReopen('8', NOW), null);
  assert.equal(store.has('pa:draft:7:31'), false);
  assert.equal(store.get('pa:chatModel:7'), 'model-b', 'a model choice is not a draft');
});

test('nonsense kept on the phone reopens nothing', async () => {
  store.set('pa:openChat:7', 'not json');
  assert.equal(await open.chatToReopen('7', NOW), null);
  store.set('pa:openChat:7', JSON.stringify({ id: 'x', at: NOW }));
  assert.equal(await open.chatToReopen('7', NOW), null);
});

test('the account key is the user\'s id', () => {
  assert.equal(open.accountKey({ id: 7, email: 'A@B.C' }), '7');
  assert.equal(open.accountKey(null), null);
});
