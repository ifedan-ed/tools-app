// Every Scribe microphone is the app-wide recorder with a target, so a
// transcript lands where it was meant to go even with the page closed
// (src/lib/scribe/store.ts): the note's transcript (Start Recording, Dictate,
// Listen In, Record more), an ED stage, a Hospital Course document (each
// Dictate), or the Well Visit's SSHADESS. Each recording is added once, under
// the module the website gives that place (src/lib/scribe/capture.ts).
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
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' } } });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); } },
});
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => true, onOnlineChange: () => () => {}, useOnline: () => true });
stub(path.join(__dirname, '../src/lib/filePart.ts'), { filePart: (uri, name, type) => ({ name, type, bytes: async () => new Uint8Array() }) });
const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});
const modules = [];
global.fetch = async (url, opts = {}) => {
  if (url.endsWith('/transcribe')) {
    const m = opts.body.get ? opts.body.get('module') : null;
    modules.push(m);
    return { ok: true, status: 200, json: async () => ({ text: `said into ${m}` }) };
  }
  return { ok: true, status: 200, text: async () => '{"success":true,"id":1}' };
};
// Node's FormData; the recording's part as Expo's fetch reads it.
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

const recordings = require('../src/lib/recordings.ts');
const drafts = require('../src/lib/scribe/drafts.ts');
const store = require('../src/lib/scribe/store.ts');
const capture = require('../src/lib/scribe/capture.ts');

async function deliver(draft, target, id) {
  await recordings.addRecording(`file:///app/Caches/${id}.m4a`, 'encounter', 10_000, id, 'hpi', { draftId: draft.id, target, module: capture.moduleFor(draft.type, target) });
  await recordings.processRecordings();
  await settle();
  await store.deliverTranscripts();
  return drafts.getDraft(draft.id);
}

test('each place a Scribe microphone records into has the website\'s module', () => {
  assert.equal(capture.moduleFor('encounter', 'transcript'), 'encounter');
  assert.equal(capture.moduleFor('sickvisit', 'transcript'), 'sick');
  assert.equal(capture.moduleFor('wellvisit', 'shadess'), 'shadess');
  assert.equal(capture.moduleFor('ed', 'stage:2'), 'ed');
  assert.equal(capture.moduleFor('hospital', 'field:ed'), 'hospital-ed');
  assert.equal(capture.moduleFor('hospital', 'field:hp'), 'hospital-hp');
  assert.equal(capture.moduleFor('hospital', 'field:note:1'), 'hospital-note');
});

test('Listen In (Sick Visit): into the transcript, with the page closed', async () => {
  await drafts.draftsLoaded();
  const d = drafts.newDraft('sickvisit', undefined, { transcript: 'Typed first.' });
  const after = await deliver(d, 'transcript', 't-sick');
  assert.equal(after.transcript, 'Typed first.\n\nsaid into sick');
  assert.equal(modules.at(-1), 'sick');
});

test('an ED stage: the current stage\'s transcript; an earlier stage\'s own transcript', async () => {
  const d = drafts.newDraft('ed', undefined, { details: { ed: { stage: 2, stages: [{ transcript: 'stage one', note: 'S1' }] } } });
  let after = await deliver(d, 'stage:2', 't-ed2');
  assert.equal(after.transcript, 'said into ed');
  after = await deliver(d, 'stage:1', 't-ed1');
  assert.equal(after.details.ed.stages[0].transcript, 'stage one\n\nsaid into ed');
});

test('Hospital Course Dictate: into the ED note, the H&P, or a progress note, on a line of its own', async () => {
  const d = drafts.newDraft('hospital', undefined, { details: { hospital: { ed: { date: '', content: 'ED typed', labs: '' }, hp: { date: '', content: '' }, notes: [{ date: '', type: 'progress-attending', content: '' }] } } });
  let after = await deliver(d, 'field:ed', 't-hc-ed');
  assert.equal(after.details.hospital.ed.content, 'ED typed\nsaid into hospital-ed');
  after = await deliver(d, 'field:hp', 't-hc-hp');
  assert.equal(after.details.hospital.hp.content, 'said into hospital-hp');
  after = await deliver(d, 'field:note:1', 't-hc-n1');
  assert.equal(after.details.hospital.notes.length, 2, 'a note dictated into before its card was saved gets one');
  assert.equal(after.details.hospital.notes[1].content, 'said into hospital-note');
  assert.equal(after.transcript, '', 'nothing lands in the transcript');
});

test('SSHADESS Listen In: into the SSHADESS transcript, not the visit\'s', async () => {
  const d = drafts.newDraft('wellvisit', undefined, { transcript: 'visit words' });
  const after = await deliver(d, 'shadess', 't-shadess');
  assert.equal(after.details.shadess.transcript, 'said into shadess');
  assert.equal(after.transcript, 'visit words');
});

test('a recording is added to its note once, even if it is handed over again (the app closed in between)', async () => {
  const d = drafts.newDraft('encounter');
  const r = { id: 'twice', target: 'transcript', transcript: 'once', at: Date.now(), durationMs: 1000 };
  const once = { ...d, ...store.withTranscript(d, r) };
  assert.equal(once.transcript, 'once');
  assert.deepEqual(once.delivered, ['twice']);
  // deliverTranscripts skips a recording already in delivered.
  await recordings.addRecording('file:///app/Caches/x.m4a', 'encounter', 1000, 'twice', 'hpi', { draftId: d.id });
  drafts.updateDraft(d.id, { transcript: 'once', delivered: ['twice'] });
  await recordings.processRecordings();
  await settle();
  await store.deliverTranscripts();
  assert.equal(drafts.getDraft(d.id).transcript, 'once');
  assert.equal(recordings.getRecording('twice'), undefined);
});
