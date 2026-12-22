// Deleting a Scribe note never leaves the microphone on: a recording running
// for it is stopped and its audio thrown away, and its recordings still on
// the phone go with it — from the page, the list's row menu, Load saved… or
// the website having deleted it (checkLatest's 404). A note deleted on the
// website while this phone records for it is kept and saved again instead.
// And should a recording ever be left with no note, the now-recording bar
// still shows it, with Pause and Stop (orphanItem).
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' } });
stub('expo', { requireOptionalNativeModule: () => null });
class Directory { constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; } create() {} }
class File { constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; } async move(dest) { this.uri = dest.uri; } delete() {} }
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' }, cache: { uri: 'file:///app/Caches/' } } });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: {
    getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); },
    getAllKeys: async () => [...stored.keys()], multiGet: async (keys) => keys.map((k) => [k, stored.get(k) ?? null]), multiRemove: async (keys) => { keys.forEach((k) => stored.delete(k)); },
  },
});
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => true, onOnlineChange: () => () => {}, useOnline: () => true });
const queued = [];
stub(path.join(__dirname, '../src/lib/outbox.ts'), { send: async (...args) => { queued.push(args); } });
stub(path.join(__dirname, '../src/lib/filePart.ts'), { filePart: (uri, name, type) => ({ name, type, bytes: async () => new Uint8Array() }) });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});
let reply = () => ({ status: 200, body: { success: true, id: 51 } });
global.fetch = async (url, opts = {}) => {
  const p = url.replace('https://example.test/api', '');
  const r = reply(p, opts.method || 'GET');
  return { ok: r.status < 300, status: r.status, json: async () => r.body, text: async () => JSON.stringify(r.body) };
};
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

const recorder = require('../src/lib/recorder.ts');
const recordings = require('../src/lib/recordings.ts');
const drafts = require('../src/lib/scribe/drafts.ts');
const store = require('../src/lib/scribe/store.ts');
const save = require('../src/lib/scribe/save.ts');

// The recorder as RecorderProvider drives it, minus the microphone.
const calls = [];
let stopFailed = false;
recorder.registerController({
  start: async () => true,
  pauseResume: () => {},
  stop: async () => {
    calls.push('stop');
    if (stopFailed) recorder.pushRecorderState({ phase: 'unsaved' });
    else recorder.resetRecorderState();
    return undefined;
  },
  discard: async () => { calls.push('discard'); recorder.resetRecorderState(); },
});
const recordFor = (draftId) => recorder.pushRecorderState({ phase: 'recording', kind: 'encounter', noteType: 'hpi', durationMs: 42_000, draftId, target: 'transcript' });

beforeEach(() => { calls.length = 0; queued.length = 0; recorder.resetRecorderState(); reply = () => ({ status: 200, body: { success: true, id: 51 } }); });

test('Delete encounter while it is recording: the recording is thrown away, not left running', async () => {
  const d = drafts.newDraft('encounter');
  recordFor(d.id);
  await save.deleteEncounter(d.id);
  assert.deepEqual(calls, ['discard']);
  assert.equal(recorder.getRecorderSnapshot().phase, 'idle');
  assert.equal(drafts.getDraft(d.id), undefined);
});

test('deleting another note leaves the recording going', async () => {
  const live = drafts.newDraft('encounter');
  const other = drafts.newDraft('sickvisit');
  recordFor(live.id);
  await save.deleteEncounter(other.id);
  assert.deepEqual(calls, []);
  assert.equal(recorder.getRecorderSnapshot().phase, 'recording');
});

test('a note whose Stop is still saving: the save is let finish, and its recording deleted with the note', async () => {
  const d = drafts.newDraft('encounter');
  recorder.pushRecorderState({ phase: 'finishing', draftId: d.id, kind: 'encounter' });
  await store.forgetDraft(d.id);
  assert.deepEqual(calls, ['stop']);
});

test('explicit deletion while Stop fails also clears the closed recording for that encounter', async () => {
  const d = drafts.newDraft('encounter');
  recorder.pushRecorderState({ phase: 'finishing', draftId: d.id, kind: 'encounter' });
  stopFailed = true;
  try { await save.deleteEncounter(d.id); } finally { stopFailed = false; }
  assert.deepEqual(calls, ['stop', 'discard']);
  assert.equal(recorder.getRecorderSnapshot().phase, 'idle');
  assert.equal(drafts.getDraft(d.id), undefined);
});

test('its recordings on the phone go with it: none comes back later as a note of its own', async () => {
  const d = drafts.newDraft('encounter');
  await recordings.addRecording('file:///tmp/a.m4a', 'encounter', 30_000, 'rec-del-1', 'hpi', { draftId: d.id, target: 'transcript' });
  assert.ok(recordings.getRecording('rec-del-1'));
  await save.deleteEncounter(d.id);
  assert.equal(recordings.getRecording('rec-del-1'), undefined);
  await store.adoptRecordings();
  assert.equal(drafts.getDrafts().filter((x) => x.recorded.some((r) => r.id === 'rec-del-1')).length, 0);
});

test('deleted on the website while this phone records for it: kept, and saved again as a new encounter', async () => {
  const d = drafts.newDraft('encounter', undefined, { transcript: 'Earlier part.', encounterId: 77, version: 2, saveState: 'saved' });
  recordFor(d.id);
  reply = (p, method) => (method === 'GET' ? { status: 404, body: { error: 'Not found' } } : { status: 200, body: { success: true, id: 78 } });
  await save.checkLatest(d.id);
  assert.deepEqual(calls, [], 'the recording carries on');
  const now = drafts.getDraft(d.id);
  assert.ok(now, 'the note is kept');
  assert.equal(now.encounterId, undefined);
  assert.equal(now.saveState, 'local');
});

test('deleted on the website, nothing recording or unsent: let go of here too', async () => {
  const d = drafts.newDraft('encounter', undefined, { transcript: 'Done.', encounterId: 88, version: 1, saveState: 'saved' });
  reply = () => ({ status: 404, body: { error: 'Not found' } });
  await save.checkLatest(d.id);
  await settle();
  assert.equal(drafts.getDraft(d.id), undefined);
});

test('a recording with no note still has a row on the bar, with its state', () => {
  const snap = { ...recorder.getRecorderSnapshot(), phase: 'recording', kind: 'encounter', noteType: 'hpi', durationMs: 5000, draftId: 'gone' };
  const item = store.orphanItem(snap, drafts.getDrafts());
  assert.ok(item);
  assert.equal(item.orphan, true);
  assert.equal(item.state.k, 'recording');
  assert.equal(store.barRank(item.state, item.draft), 0);
  const d = drafts.newDraft('encounter');
  assert.equal(store.orphanItem({ ...snap, draftId: d.id }, drafts.getDrafts()), null, 'one with its note is the note\'s own row');
  assert.equal(store.orphanItem({ ...snap, phase: 'idle' }, drafts.getDrafts()), null);
});
