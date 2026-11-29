// The queue of changes made on the phone (src/lib/outbox.ts): a second save
// of the same thing, made while the first is still on its way, is the one
// that stays, and nothing else in the queue is lost with it.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// The phone's storage and connection, as plain stand-ins.
const stored = new Map();
const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); } },
});
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => true, onOnlineChange: () => () => {} });

// The server: each request waits until the test lets it answer.
const sent = [];
global.fetch = (url, opts) => new Promise((resolve) => {
  sent.push({ url, method: opts.method, body: JSON.parse(opts.body || 'null'),
    answer: (status = 200, body = '{}') => resolve({ status, ok: status >= 200 && status < 300, text: async () => body }) });
});
const settle = () => new Promise((resolve) => setImmediate(resolve));
// Answers requests as they come, up to `count`; one that never comes ends the wait.
const answerAll = async (count) => {
  for (let i = 0; i < count; i++) {
    for (let tries = 0; sent.length <= i && tries < 50; tries++) await settle();
    if (sent.length <= i) return;
    sent[i].answer();
  }
};

const { configure } = require('../src/lib/api.ts');
const outbox = require('../src/lib/outbox.ts');
configure('https://example.test', 'token', () => {});

test('a newer save of a note made while the older is on its way is sent, and so is the change after it', async () => {
  await settle();
  sent.length = 0;
  const first = outbox.send('PUT', '/notes/5', { body: 'one' }, { key: 'note:5' });
  await settle();
  assert.equal(sent.length, 1);
  // While the first is with the server: the same note again, then a new note.
  const second = outbox.send('PUT', '/notes/5', { body: 'two' }, { key: 'note:5' });
  const third = outbox.send('POST', '/notes', { body: 'new' }, { key: 'note-new:-1' });
  await settle();
  await answerAll(3);
  await Promise.all([first, second, third]);
  assert.deepEqual(sent.map((s) => [s.method, s.url.replace('https://example.test/api', ''), s.body.body]), [
    ['PUT', '/notes/5', 'one'],
    ['PUT', '/notes/5', 'two'],
    ['POST', '/notes', 'new'],
  ]);
  assert.equal(outbox.pending(), 0);
});

test('a change that has not gone yet can be taken back by its key', async () => {
  sent.length = 0;
  const first = outbox.send('PATCH', '/clinical-assistant/chats/1', { pinned: true });
  await settle();
  const queued = outbox.send('POST', '/notes', { body: 'offline note' }, { key: 'note-new:-2' });
  await settle();
  await outbox.drop('note-new:-2');
  await answerAll(1);
  await Promise.all([first, queued]);
  assert.deepEqual(sent.map((s) => s.method), ['PATCH']);
  assert.equal(outbox.pending(), 0);
});

// A change the server refuses for good used to leave the queue without a
// word: a note typed offline and refused was simply gone.
test('a change the server refuses for good is kept with its reason and its text, and the person is told', async () => {
  await outbox.dismissRefused();
  sent.length = 0;
  const told = [];
  const stop = outbox.onRefused((r) => told.push(r));
  const queued = outbox.send('PUT', '/notes/9', { title: 'Clinic follow-up', body: '<p>Call mum <b>Friday</b></p><p>Recheck ear</p>' }, { key: 'note:9', label: 'Save note' });
  for (let tries = 0; sent.length < 1 && tries < 50; tries++) await settle();
  sent[0].answer(404, JSON.stringify({ error: 'Note not found' }));
  await queued;
  stop();
  assert.equal(outbox.pending(), 0, 'it leaves the queue');
  assert.equal(told.length, 1, 'said once');
  const [r] = outbox.refused();
  assert.equal(r.what, 'Save note “Clinic follow-up”');
  assert.equal(r.reason, 'Note not found');
  assert.equal(r.status, 404);
  assert.equal(r.text, 'Clinic follow-up\n\nCall mum Friday\nRecheck ear');
  assert.deepEqual(told[0], r);
  // Kept on the phone until dismissed.
  assert.match(stored.get('pa:outbox-refused'), /Note not found/);
  await outbox.dismissRefused(r.id);
  assert.deepEqual(outbox.refused(), []);
});

test('server trouble is not a refusal: the change waits to be sent again', async () => {
  await outbox.dismissRefused();
  sent.length = 0;
  const queued = outbox.send('POST', '/notes', { title: 'Later', body: 'x' }, { key: 'note-new:-9' });
  for (let tries = 0; sent.length < 1 && tries < 50; tries++) await settle();
  sent[0].answer(503, JSON.stringify({ error: 'busy' }));
  await queued;
  assert.equal(outbox.pending(), 1, 'still waiting');
  assert.deepEqual(outbox.refused(), []);
  await outbox.clear();
});
