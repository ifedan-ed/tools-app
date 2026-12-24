// A dictation (a form's Listen in or Dictate, My Notes' dictation, the
// Assistant's spoken question) has no length cap any more, so a whole visit
// can be in one. Its audio on the phone is deleted only once the server has
// answered in full; when the upload or the transcription fails, the
// recording goes into Scribe's list (src/lib/recordings.ts) and is sent again
// from there, and the error says so (src/lib/dictation.ts). Here with the
// real api.ts, dictation.ts and recordings.ts, on a fake phone disk.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

// The phone's disk: uri → still there.
const disk = new Map();
stub('react-native', { Platform: { OS: 'ios' } });
stub('expo', { requireOptionalNativeModule: () => null });
class Directory {
  constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; }
  create() {}
}
class File {
  constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; }
  get exists() { return disk.get(this.uri) === true; }
  async move(dest) { disk.delete(this.uri); this.uri = dest.uri; disk.set(this.uri, true); }
  delete() { disk.delete(this.uri); }
  async bytes() { return new Uint8Array(4); }
}
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' } } });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); } },
});
// Offline for the queue, so a kept recording stays waiting where the test can see it.
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => false, onOnlineChange: () => () => {} });
let keys = 0;
stub(path.join(__dirname, '../src/lib/chats.ts'), { newKey: () => `kept-${++keys}` });

const { configure } = require('../src/lib/api.ts');
const { transcribeClip } = require('../src/lib/dictation.ts');
const recordings = require('../src/lib/recordings.ts');

const settle = () => new Promise((resolve) => setImmediate(resolve));
const clip = (n) => { const uri = `file:///app/Caches/clip-${n}.m4a`; disk.set(uri, true); return uri; };
const answering = (status, body) => { global.fetch = async () => ({ status, ok: status < 400, json: async () => JSON.parse(body) }); };
const kept = () => JSON.parse(stored.get('pa:recordings') || '[]');

beforeEach(async () => {
  configure('https://example.test', 'token', () => {});
  await recordings.clearRecordings();
});

test('the upload fails (no connection): the audio is kept, in Scribe\'s list, and the error says so', async () => {
  await settle();
  const uri = clip(1);
  global.fetch = async () => { throw new TypeError('Network request failed'); };
  await assert.rejects(transcribeClip(uri, 'encounter', 45 * 60_000),
    { message: "No connection — check your network. The recording is kept in Scribe's list and will be sent again from there" });
  const [rec] = kept();
  assert.equal(rec.kind, 'encounter');
  assert.equal(rec.status, 'waiting');
  assert.equal(rec.durationMs, 45 * 60_000);
  assert.equal(disk.get(rec.uri), true, 'the recording is still on the phone');
});

test('the upload took too long (408), or a 5xx: the audio is kept and queued', async () => {
  answering(408, '{}');
  await assert.rejects(transcribeClip(clip(2), 'dictation'), { message: /took too long.*kept in Scribe's list/ });
  answering(503, '{"error":"Service unavailable"}');
  await assert.rejects(transcribeClip(clip(3), 'notes'), { message: "Service unavailable. The recording is kept in Scribe's list and will be sent again from there" });
  assert.deepEqual(kept().map((r) => [r.kind, disk.get(r.uri)]), [['dictation', true], ['dictation', true]]);
});

test('a keepalive 200 cut off before its JSON: the audio is kept, not "nothing was heard"', async () => {
  answering(200, '   ');
  await assert.rejects(transcribeClip(clip(4), 'encounter'), { message: /^The connection closed before the transcript arrived; it will be sent again\. The recording is kept/ });
  assert.equal(kept().length, 1);
  assert.equal(disk.get(kept()[0].uri), true);
});

test('a transcript back: the audio is deleted and nothing is queued', async () => {
  const uri = clip(5);
  answering(200, '{"success":true,"text":" the whole visit ","backupId":12}');
  assert.equal(await transcribeClip(uri, 'encounter'), 'the whole visit');
  assert.equal(disk.has(uri), false);
  assert.equal(kept().length, 0);
});

test('no words, but the server kept the recording: deleted; no words and no copy anywhere: kept', async () => {
  const backedUp = clip(6);
  answering(200, '{"success":true,"text":"","backupId":13}');
  assert.equal(await transcribeClip(backedUp, 'assistant'), '');
  assert.equal(disk.has(backedUp), false);

  const only = clip(7);
  answering(200, '{"success":true,"text":"","backupId":null}');
  await assert.rejects(transcribeClip(only, 'assistant'), { message: /^Nothing was heard, and the server kept no copy\. The recording is kept/ });
  assert.equal(kept().length, 1);
  assert.equal(disk.get(kept()[0].uri), true);
});

test('the session is over (401): kept for the same person\'s next sign-in', async () => {
  const uri = clip(8);
  answering(401, '{"error":"Session revoked"}');
  await assert.rejects(transcribeClip(uri, 'encounter'), { message: "Signed out. The recording is kept in Scribe's list and will be sent again from there" });
  assert.equal(disk.get(kept()[0].uri), true);
});
