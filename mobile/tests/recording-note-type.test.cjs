// A recording keeps the note chosen on Scribe before it started
// (src/lib/recordings.ts's addRecording, from RecorderProvider's stop), so
// the Record screen opens on that note once it is transcribed; a change made
// there is kept on the recording too. One from before the choice has none,
// and is the HPI it always was.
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
class Directory {
  constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; }
  create() {}
}
class File {
  constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; }
  async move(dest) { this.uri = dest.uri; }
  delete() {}
}
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' } } });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); } },
});
// Offline: the recordings wait, so nothing here is sent.
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => false, onOnlineChange: () => () => {} });

const recordings = require('../src/lib/recordings.ts');
const settle = () => new Promise((resolve) => setImmediate(resolve));
const saved = (id) => JSON.parse(stored.get('pa:recordings')).find((r) => r.id === id);

test('the note chosen before recording is stored with the recording, on the phone', async () => {
  await settle();
  const rec = await recordings.addRecording('file:///app/Caches/a.m4a', 'encounter', 30_000, 'r-sick', 'sickvisit');
  assert.equal(rec.noteType, 'sickvisit');
  assert.equal(saved('r-sick').noteType, 'sickvisit');
});

test('changing the note on the Record screen is kept, before any note is written', async () => {
  await recordings.addRecording('file:///app/Caches/b.m4a', 'dictation', 30_000, 'r-change', 'soap');
  await recordings.setNoteType('r-change', 'picu');
  assert.equal(recordings.getRecording('r-change').noteType, 'picu');
  assert.equal(saved('r-change').noteType, 'picu');
  assert.equal(recordings.getRecording('r-change').note, undefined);
});

test('a recording made without a choice has none: the HPI, as before', async () => {
  const rec = await recordings.addRecording('file:///app/Caches/c.m4a', 'encounter', 30_000, 'r-old');
  assert.ok(!('noteType' in rec));
});
