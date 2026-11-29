// A recording whose upload or transcription fails stays on the phone with
// its audio kept, under "On this phone" with Try again (Scribe reads this
// same list), exactly as the website keeps a failed recording for retry —
// never deleted until it is transcribed or the person deletes it
// (src/lib/recordings.ts's processRecordings/retryRecording).
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' } });
stub('expo', { requireOptionalNativeModule: () => null });

const deleted = [];
class Directory {
  constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; }
  create() {}
}
class File {
  constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; }
  async move(dest) { this.uri = dest.uri; }
  delete() { deleted.push(this.uri); }
}
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' } } });

const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); } },
});
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => true, onOnlineChange: () => () => {} });
// filePart reads the file's bytes for the upload; the content never matters
// to processRecordings itself, only that a part is produced.
stub(path.join(__dirname, '../src/lib/filePart.ts'), { filePart: (uri, name, type) => ({ name, type, bytes: async () => new Uint8Array() }) });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});

// The server's answer for the next /transcribe call; each test sets this
// before calling processRecordings/retryRecording.
let answer = async () => ({ ok: true, status: 200, json: async () => ({ text: 'ok' }) });
global.fetch = (...args) => answer(...args);

const recordings = require('../src/lib/recordings.ts');
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('a failed transcription keeps the audio and the recording, with Try again', async () => {
  await settle(); // let the module's own startup load() + processRecordings() clear first
  answer = async () => ({ ok: false, status: 422, json: async () => ({ error: 'Audio format not supported' }) });
  const rec = await recordings.addRecording('file:///app/Caches/a.m4a', 'encounter', 12_000, 'rec-a');
  await recordings.processRecordings();

  const after = recordings.getRecording('rec-a');
  assert.ok(after, 'the recording stays in the list, not removed on failure');
  assert.equal(after.status, 'failed');
  assert.equal(after.error, 'Audio format not supported');
  assert.ok(!deleted.includes(rec.uri), 'the audio must still be on the phone, ready for Try again');

  // Try again (retryRecording, the same path a tap on a failed recording
  // takes in Scribe and on the Record screen) succeeds this time.
  answer = async () => ({ ok: true, status: 200, json: async () => ({ text: 'the visit, told back', backupId: 9 }) });
  await recordings.retryRecording('rec-a');

  const retried = recordings.getRecording('rec-a');
  assert.equal(retried.status, 'ready');
  assert.equal(retried.transcript, 'the visit, told back');
  assert.ok(deleted.includes(rec.uri), 'audio is only cleared once it has actually been transcribed');
});

test('a dropped connection waits rather than failing, and keeps the audio too', async () => {
  answer = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const rec = await recordings.addRecording('file:///app/Caches/b.m4a', 'dictation', 8_000, 'rec-b');
  await recordings.processRecordings();

  const after = recordings.getRecording('rec-b');
  assert.ok(after);
  assert.equal(after.status, 'waiting');
  assert.ok(!deleted.includes(rec.uri));
});

test('nothing heard in the recording is a failure that keeps the audio, not a silent delete', async () => {
  answer = async () => ({ ok: true, status: 200, json: async () => ({ text: '   ' }) });
  const rec = await recordings.addRecording('file:///app/Caches/c.m4a', 'encounter', 5_000, 'rec-c');
  await recordings.processRecordings();

  const after = recordings.getRecording('rec-c');
  assert.ok(after);
  assert.equal(after.status, 'failed');
  assert.match(after.error, /nothing was heard/i);
  assert.ok(!deleted.includes(rec.uri));
});
