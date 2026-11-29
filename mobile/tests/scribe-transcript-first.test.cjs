// Transcript first (the owner's decision): after Stop the recording is sent
// and transcribed, and the transcript is handed to its note for review —
// whether or not the note's page is open — and saved with no note. Nothing
// asks the server to write a note: the bar's last state is "Transcript ready ·
// Review". The note is written only by the explicit write (the page's "Write
// the …"); offline that write is kept and made when the connection is back.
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
class Directory { constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; } create() {} }
class File { constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; } async move(dest) { this.uri = dest.uri; } delete() {} }
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' }, cache: { uri: 'file:///app/Caches/' } } });
stub('expo-sharing', { isAvailableAsync: async () => true, shareAsync: async () => {} });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); } },
});
let online = true;
const reconnect = [];
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => online, onOnlineChange: (fn) => { reconnect.push(fn); return () => {}; }, useOnline: () => online });
stub(path.join(__dirname, '../src/lib/outbox.ts'), { send: async () => {} });
stub(path.join(__dirname, '../src/lib/filePart.ts'), { filePart: (uri, name, type) => ({ name, type, bytes: async () => new Uint8Array() }) });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});
const sent = [];
global.fetch = async (url, opts = {}) => {
  if (!online) throw new TypeError('Network request failed');
  const p = url.replace('https://example.test/api', '');
  const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body || null;
  sent.push({ path: p, method: opts.method || 'GET', body });
  const json = p === '/transcribe' ? { success: true, text: 'Mum says fever for two days.', backupId: 3 }
    : p === '/generate-hpi-encounter' ? { success: true, hpi: 'The HPI.', model: 'm' }
    : p === '/memories/context' ? { success: true, context: '' }
    : p === '/encounters/saved' ? { success: true, id: 81 } : { success: true };
  return { ok: true, status: 200, json: async () => json, text: async () => JSON.stringify(json) };
};
const WRITES = /^\/(generate-|sick-visit\/note|well-visit\/note|ed-encounters\/|generate-hospital-course|generate-chart-review)/;
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

const recordings = require('../src/lib/recordings.ts');
const drafts = require('../src/lib/scribe/drafts.ts');
const store = require('../src/lib/scribe/store.ts');
const write = require('../src/lib/scribe/write.ts');
require('../src/lib/scribe/save.ts');
const IDLE = { phase: 'idle', draftId: null, durationMs: 0, interrupted: false, kind: null, noteType: null, level: 0, foregroundOnly: false };

test('after Stop: sent, transcribed, handed to its note and saved — and no note asked for; the bar ends at "Transcript ready · Review"', async () => {
  await drafts.draftsLoaded();
  const d = drafts.newDraft('encounter', undefined, { label: 'Bed 4', clinicianNotes: 'weight 14.2 kg' });
  await recordings.addRecording('file:///app/Caches/r.m4a', 'encounter', 61_000, 'tf-1', 'hpi', { draftId: d.id, target: 'transcript', module: 'encounter' });
  await recordings.processRecordings();
  await settle();
  const now = drafts.getDraft(d.id);
  assert.equal(now.transcript, 'Mum says fever for two days.\n\nClinician notes: weight 14.2 kg');
  assert.equal(now.clinicianNotes, '');
  assert.equal(now.note, '');
  assert.deepEqual(now.delivered, ['tf-1']);
  assert.equal(recordings.getRecording('tf-1'), undefined, 'the recording, transcribed, is let go of');
  // Saved, transcript only.
  const saves = sent.filter((c) => c.path === '/encounters/saved' && c.method === 'POST');
  assert.equal(saves.length, 1);
  assert.equal(saves[0].body.generated_note, '');
  assert.equal(saves[0].body.label, 'Bed 4');
  // Nothing written by itself.
  assert.deepEqual(sent.filter((c) => WRITES.test(c.path)), []);
  // Where it stands: a transcript to review — the bar's last state, and the badge counts it.
  const item = store.currentItems(IDLE, true).find((i) => i.id === d.id);
  assert.deepEqual(item.state, { k: 'ready', opened: false });
  assert.equal(store.barRank(item.state, item.draft), 2);
  assert.equal(store.badgeCount([item]), 1);
  // Opened: it leaves the bar, and still nothing is written.
  drafts.updateDraft(d.id, { opened: true });
  const opened = store.currentItems(IDLE, true).find((i) => i.id === d.id);
  assert.equal(store.barRank(opened.state, opened.draft), null);
  await settle();
  assert.deepEqual(sent.filter((c) => WRITES.test(c.path)), []);

  // The explicit write: one request, the note, saved.
  assert.equal(await write.writeDraft(d.id, { model: 'litellm/a' }), 'written');
  const asked = sent.filter((c) => WRITES.test(c.path));
  assert.deepEqual(asked.map((c) => c.path), ['/generate-hpi-encounter']);
  assert.equal(asked[0].body.transcript, 'Mum says fever for two days.\n\nClinician notes: weight 14.2 kg');
  assert.equal(drafts.getDraft(d.id).note, 'The HPI.');
  assert.equal(sent.filter((c) => c.path === '/encounters/saved').at(-1).body.generated_note, 'The HPI.');
});

test('a second recording for the same note (Record more) is added to its transcript, never twice', async () => {
  const d = drafts.newDraft('dictation', 'hpi', { transcript: 'First part.' });
  await recordings.addRecording('file:///app/Caches/r2.m4a', 'dictation', 20_000, 'tf-2', 'hpi', { draftId: d.id, target: 'transcript' });
  await recordings.processRecordings();
  await settle();
  await store.deliverTranscripts();
  assert.equal(drafts.getDraft(d.id).transcript, 'First part.\n\nMum says fever for two days.');
});

test('offline, the write is kept ("Write when online") and made when the connection is back', async () => {
  const d = drafts.newDraft('encounter', undefined, { transcript: 'Words.' });
  online = false;
  assert.equal(await write.writeDraft(d.id), 'queued');
  assert.equal(drafts.getDraft(d.id).pendingWrite, true);
  assert.equal(store.currentItems(IDLE, false).find((i) => i.id === d.id).state.k, 'writeQueued');
  const before = sent.filter((c) => WRITES.test(c.path)).length;
  online = true;
  reconnect.forEach((fn) => fn());
  await settle();
  assert.equal(sent.filter((c) => WRITES.test(c.path)).length, before + 1);
  assert.equal(drafts.getDraft(d.id).note, 'The HPI.');
  assert.equal(drafts.getDraft(d.id).pendingWrite, false);
});

test('a note that needs a field is not written without it', async () => {
  const d = drafts.newDraft('sickvisit', undefined, { transcript: 'Words.' });
  assert.equal(await write.writeDraft(d.id), 'refused');
  assert.equal(drafts.getDraft(d.id).note, '');
});
