// One vocabulary for where a Scribe note stands (src/lib/scribe/store.ts):
// the recording going, the recordings on the phone (waiting, being sent with
// how much has gone up, failed) and the drafts (transcript, note, save state)
// map to the same words on the list's chips, the now-recording bar and the
// page; the bar shows the most pressing first, with +N for the rest, and
// ends at "Transcript ready · Review" — never a note written by itself; the
// Scribe tab's number counts transcripts to review and failures.
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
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
stub('expo-sharing', { isAvailableAsync: async () => true, shareAsync: async () => {} });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); } },
});
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => false, onOnlineChange: () => () => {}, useOnline: () => false });

const store = require('../src/lib/scribe/store.ts');
const drafts = require('../src/lib/scribe/drafts.ts');

const IDLE = { phase: 'idle', draftId: null, durationMs: 0, interrupted: false };
const draft = (over = {}) => ({
  id: 'd1', type: 'encounter', createdAt: Date.parse('2026-10-08T10:42:00'), updatedAt: Date.now(), label: '',
  patient: { age: '', gender: '', setting: 'outpatient', cc: '' }, details: {}, transcript: '', clinicianNotes: '', note: '',
  idempotencyKey: 'k', saveState: 'local', dirty: false, opened: false, delivered: [], recorded: [], ...over,
});
const rec = (over = {}) => ({ id: 'r1', uri: 'file:///a.m4a', kind: 'encounter', at: Date.now(), durationMs: 60_000, status: 'waiting', draftId: 'd1', ...over });
const chip = (s) => store.chipFor(s);

describe('one state, the same words on the chip, the bar and the page', () => {
  test('the recording going: recording, paused, paused by a call, saving', () => {
    const live = (phase, more = {}) => store.stateOf(draft(), [], { ...IDLE, phase, draftId: 'd1', durationMs: 761_000, ...more }, true);
    assert.deepEqual(live('recording'), { k: 'recording', ms: 761_000 });
    assert.deepEqual(chip(live('recording')), { label: 'Recording 12:41', tone: 'recording' });
    assert.deepEqual(live('paused'), { k: 'paused', ms: 761_000, interrupted: false });
    assert.deepEqual(live('paused', { interrupted: true }).interrupted, true);
    assert.deepEqual(chip(live('paused')), { label: 'Paused', tone: 'attention' });
    assert.deepEqual(chip(live('finishing')), { label: 'Saving…', tone: 'working' });
    assert.deepEqual(live('unsaved'), { k: 'unsaved', ms: 761_000 });
    assert.deepEqual(chip(live('unsaved')), { label: 'Recording not saved', tone: 'attention' });
    assert.equal(store.barRank(live('unsaved'), draft()), 0);
    // Another note's recording doesn't make this one live.
    assert.equal(store.stateOf(draft(), [], { ...IDLE, phase: 'recording', draftId: 'other' }, true).k, 'empty');
  });

  test('on the phone: waiting for signal offline, uploading with its percentage, transcribing once it has all gone up', () => {
    assert.deepEqual(chip(store.stateOf(draft(), [rec()], IDLE, false)), { label: 'Waiting for signal', tone: 'attention' });
    const sending = rec({ status: 'sending' });
    assert.deepEqual(chip(store.stateOf(draft(), [sending], IDLE, true, { r1: 0.64 })), { label: 'Uploading 64%', tone: 'working' });
    assert.deepEqual(chip(store.stateOf(draft(), [sending], IDLE, true, { r1: 1 })), { label: 'Transcribing…', tone: 'working' });
  });

  test('a failure, with the server\'s backup to rescue it from; a server error waiting for its next try counts as one too', () => {
    const failed = store.stateOf(draft(), [rec({ status: 'failed', error: 'Audio format not supported', backupId: 9 })], IDLE, true);
    assert.deepEqual(failed, { k: 'failed', error: 'Audio format not supported', recId: 'r1', backupId: 9 });
    assert.deepEqual(chip(failed), { label: "Couldn't transcribe", tone: 'failed' });
    assert.equal(store.stateOf(draft(), [rec({ error: 'Something went wrong (500)' })], IDLE, true).k, 'failed');
    // The failure speaks for the note over another of its recordings still uploading.
    assert.equal(store.stateOf(draft(), [rec({ id: 'r2', status: 'sending' }), rec({ status: 'failed', error: 'x' })], IDLE, true).k, 'failed');
  });

  test('transcript first: a transcript is "Transcript ready" until a note is written — only when asked for', () => {
    const ready = store.stateOf(draft({ transcript: 'Mum says fever.' }), [], IDLE, true);
    assert.deepEqual(ready, { k: 'ready', opened: false });
    assert.deepEqual(chip(ready), { label: 'Transcript ready', tone: 'ready' });
    assert.deepEqual(store.stateOf(draft({ transcript: 'x', opened: true }), [], IDLE, true), { k: 'ready', opened: true });
    // Still on the phone (not yet handed to the note): the same.
    assert.equal(store.stateOf(draft(), [rec({ status: 'ready', transcript: 'words' })], IDLE, true).k, 'ready');
    // Sick Visit and ED without a chief complaint, Well Visit without an age: needs it.
    assert.deepEqual(chip(store.stateOf(draft({ type: 'sickvisit', transcript: 'x' }), [], IDLE, true)), { label: 'Needs chief complaint', tone: 'attention' });
    assert.deepEqual(chip(store.stateOf(draft({ type: 'wellvisit', transcript: 'x' }), [], IDLE, true)), { label: 'Needs age', tone: 'attention' });
    assert.equal(store.stateOf(draft({ type: 'sickvisit', transcript: 'x', patient: { age: '', gender: '', setting: 'outpatient', cc: 'fever' } }), [], IDLE, true).k, 'ready');
    // A write waiting for a connection.
    assert.deepEqual(chip(store.stateOf(draft({ transcript: 'x', pendingWrite: true }), [], IDLE, false)), { label: 'Writes when online', tone: 'attention' });
  });

  test('a note: saves when online, saving, changed elsewhere, saved; ED drafts and final', () => {
    assert.deepEqual(chip(store.stateOf(draft({ note: 'HPI', dirty: true, saveState: 'offline' }), [], IDLE, false)), { label: 'Saves when online', tone: 'attention' });
    assert.deepEqual(chip(store.stateOf(draft({ note: 'HPI', saveState: 'saving' }), [], IDLE, true)), { label: 'Saving…', tone: 'working' });
    assert.deepEqual(chip(store.stateOf(draft({ note: 'HPI', saveState: 'conflict', dirty: true }), [], IDLE, true)), { label: 'Changed elsewhere', tone: 'failed' });
    assert.equal(chip(store.stateOf(draft({ note: 'HPI', saveState: 'saved', encounterId: 4 }), [], IDLE, true)), null);
    const ed = draft({ type: 'ed', note: 'Stage 2', saveState: 'saved', encounterId: 5, details: { ed: { stage: 2, stages: [{}, {}] } } });
    assert.deepEqual(chip(store.stateOf(ed, [], IDLE, true)), { label: 'Stage 2 draft', tone: 'neutral' });
    assert.deepEqual(chip(store.stateOf({ ...ed, status: 'final' }, [], IDLE, true)), { label: 'Final', tone: 'neutral' });
  });

  test('titles and meta: the label, or the type and time until labelled', () => {
    assert.equal(store.titleOf(draft()), 'Encounter HPI · 10:42');
    assert.equal(store.titleOf(draft({ label: 'Bed 4' })), 'Bed 4');
    // Labelled: the type, its time and length. Unlabelled, the title already says the time.
    assert.equal(store.metaOf(draft({ label: 'Bed 4', recorded: [{ id: 'a', at: 0, durationMs: 14 * 60_000 }] })), 'Encounter HPI · 10:42 · 14 min');
    assert.equal(store.metaOf(draft({ recorded: [{ id: 'a', at: 0, durationMs: 14 * 60_000 }] })), 'Encounter HPI · 14 min');
    // A recording still on the phone (failed, uploading, waiting) counts, once.
    assert.equal(store.metaOf(draft(), [{ id: 'r', durationMs: 6 * 60_000 }]), 'Encounter HPI · 6 min');
    assert.equal(store.metaOf(draft({ recorded: [{ id: 'r', at: 0, durationMs: 6 * 60_000 }] }), [{ id: 'r', durationMs: 6 * 60_000 }]), 'Encounter HPI · 6 min');
  });
});

describe('the bar and the badge', () => {
  const item = (id, d, state) => ({ id, draft: draft({ id, ...d }), type: 'encounter', recordings: [], state, title: id, meta: '' });

  test('most pressing first: the recording, a failure, a transcript to review, transcribing, uploading, waiting', () => {
    const states = [
      ['w', {}, { k: 'waiting' }], ['u', {}, { k: 'uploading', pct: 0.2 }], ['t', {}, { k: 'transcribing' }],
      ['r', {}, { k: 'ready', opened: false }], ['f', {}, { k: 'failed', error: 'x', recId: 'r' }], ['live', {}, { k: 'recording', ms: 1 }],
      ['n', {}, { k: 'needs', field: 'cc' }],
    ];
    const ranked = states.map(([id, d, s]) => ({ id, rank: store.barRank(s, draft(d)) })).sort((a, b) => a.rank - b.rank).map((x) => x.id);
    assert.deepEqual(ranked, ['live', 'f', 'n', 'r', 't', 'u', 'w']);
  });

  test('"Transcript ready · Review" is the last thing the bar shows: gone once opened or closed, and nothing after it', () => {
    assert.equal(store.barRank({ k: 'ready', opened: true }, draft()), null);
    assert.equal(store.barRank({ k: 'ready', opened: false }, draft({ barDismissed: true })), null);
    // A transcript whose note needs a field (Sick Visit's chief complaint) is a transcript ready too, with the same rules.
    assert.equal(store.barRank({ k: 'needs', field: 'cc' }, draft({ opened: true })), null);
    assert.equal(store.barRank({ k: 'needs', field: 'cc' }, draft({ barDismissed: true })), null);
    for (const k of ['writing', 'writeQueued', 'savesOnline', 'saved', 'savingNote', 'conflict']) assert.equal(store.barRank({ k }, draft()), null, k);
  });

  test('the Scribe tab\'s number: transcripts to review (needing a field or not), failures and notes changed elsewhere, not ones already opened', () => {
    const items = [
      item('a', {}, { k: 'ready', opened: false }), item('b', {}, { k: 'ready', opened: true }),
      item('c', {}, { k: 'failed', error: 'x', recId: 'r' }), item('d', {}, { k: 'recording', ms: 1 }), item('e', {}, { k: 'saved' }),
      item('n', {}, { k: 'needs', field: 'cc' }), item('m', { opened: true }, { k: 'needs', field: 'age' }), item('x', {}, { k: 'conflict' }),
    ];
    assert.equal(store.badgeCount(items), 4);
  });

  test('In progress, in order: failed, needs a field, transcript ready, being sent, waiting for signal, saves when online', () => {
    const order = ['savesOnline', 'waiting', 'uploading', 'ready', 'needs', 'failed'].map((k) => ({ k, rank: store.progressRank({ k }) }));
    assert.deepEqual(order.sort((a, b) => a.rank - b.rank).map((x) => x.k), ['failed', 'needs', 'ready', 'uploading', 'waiting', 'savesOnline']);
    assert.equal(store.progressRank({ k: 'saved' }), null);
    assert.equal(store.progressRank({ k: 'edDraft', stage: 2 }), null);
  });
});

test('a recording from before the redesign gets a note of its own, of the type it was recorded as', async () => {
  const recordings = require('../src/lib/recordings.ts');
  await drafts.draftsLoaded();
  const r = await recordings.addRecording('file:///app/Caches/x.m4a', 'dictation', 30_000, 'old-1', 'picu');
  await store.adoptRecordings();
  const adopted = recordings.getRecording('old-1');
  const d = drafts.getDraft(adopted.draftId);
  assert.equal(d.type, 'soap');
  assert.equal(d.variant, 'picu');
  assert.deepEqual(d.recorded.map((x) => x.id), [r.id]);
});
