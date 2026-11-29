// Recordings waiting to be transcribed are raw visit audio: on iPhone their
// folder is left out of iCloud and computer backups (src/lib/recordings.ts,
// through the app's own module in modules/no-backup), from the start and for
// every recording kept.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const excluded = [];
const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' } });
stub('expo', { requireOptionalNativeModule: (name) => (name === 'NoBackup' ? { exclude: (uri) => { excluded.push(uri); return true; } } : null) });
class Directory {
  constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; }
  create() {}
}
const moved = [];
class File {
  constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; }
  async move(dest) { moved.push(dest.uri); this.uri = dest.uri; }
  delete() {}
}
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' } } });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); } },
});
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => false, onOnlineChange: () => () => {} });

const recordings = require('../src/lib/recordings.ts');
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the recordings folder is left out of backups on start and with each recording kept', async () => {
  await settle();
  assert.deepEqual(excluded, ['file:///app/Documents/recordings/']);
  const rec = await recordings.addRecording('file:///app/Caches/rec-1.m4a', 'encounter', 60_000, 'r1');
  assert.equal(rec.uri, 'file:///app/Documents/recordings/r1.m4a');
  assert.equal(excluded.length, 2);
  assert.ok(excluded.every((u) => u === 'file:///app/Documents/recordings/'));
});

// Scribe records ADTS (src/lib/voice.ts SCRIBE_VOICE): the file keeps its
// ending in the queue's folder. A recording found after a kill
// (src/lib/liveRecording.ts) keeps the time of its file's last write, and may
// already be in the queue's folder (killed between the move and the queue
// being saved): queued where it is.
test('a Scribe recording keeps its .aac ending, the time it is given, and is not moved onto itself', async () => {
  const rec = await recordings.addRecording('file:///app/Documents/ExpoAudio/recording-1.aac', 'encounter', 60_000, 'r2', 'hpi', {}, 1_700_000_000_000);
  assert.equal(rec.uri, 'file:///app/Documents/recordings/r2.aac');
  assert.equal(rec.at, 1_700_000_000_000);
  const before = moved.length;
  const there = await recordings.addRecording('file:///app/Documents/recordings/r3.aac', 'encounter', 60_000, 'r3');
  assert.equal(there.uri, 'file:///app/Documents/recordings/r3.aac');
  assert.equal(moved.length, before, 'no move');
  assert.ok(Math.abs(there.at - Date.now()) < 5_000, 'no time given: now');
  assert.equal((await recordings.addRecording('file:///app/Caches/rec-4', 'dictation', 1_000, 'r4')).uri, 'file:///app/Documents/recordings/r4.m4a', 'no ending: .m4a, as before');
});
