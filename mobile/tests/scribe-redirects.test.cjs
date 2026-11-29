// /record is only an address (src/app/(app)/record.tsx, lib/scribe/routes.ts):
// it opens the page of the recording asked for (?rec=<id>, as newer builds'
// notifications link it), else the recording running, else Scribe — and it
// never turns the microphone on, whatever the link says (start=1 included).
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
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
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => false, onOnlineChange: () => () => {}, useOnline: () => false });

const SRC = path.join(__dirname, '../src');
const recordings = require('../src/lib/recordings.ts');
const drafts = require('../src/lib/scribe/drafts.ts');
const routes = require('../src/lib/scribe/routes.ts');
const IDLE = { phase: 'idle', draftId: null };

test('?rec= opens that recording\'s note, still on the phone or already handed to it', async () => {
  await drafts.draftsLoaded();
  const d = drafts.newDraft('soap', 'full');
  await recordings.addRecording('file:///app/Caches/a.m4a', 'dictation', 1000, 'rec-a', 'soap', { draftId: d.id });
  assert.equal(await routes.recordingPage('rec-a', IDLE), `/scribe/${d.id}`);
  const done = drafts.newDraft('encounter', undefined, { delivered: ['rec-gone'], recorded: [{ id: 'rec-gone', at: 0, durationMs: 1 }] });
  assert.equal(await routes.recordingPage('rec-gone', IDLE), `/scribe/${done.id}`);
});

test('a recording from before the redesign gets its note, and that is the page', async () => {
  await recordings.addRecording('file:///app/Caches/b.m4a', 'encounter', 1000, 'rec-old', 'sickvisit');
  const href = await routes.recordingPage('rec-old', IDLE);
  const id = href.replace('/scribe/', '');
  assert.equal(drafts.getDraft(id).type, 'sickvisit');
});

test('no ?rec=: the recording running, else Scribe', async () => {
  const live = drafts.newDraft('encounter');
  assert.equal(await routes.recordingPage(undefined, { phase: 'recording', draftId: live.id }), `/scribe/${live.id}`);
  assert.equal(await routes.recordingPage(undefined, { phase: 'paused', draftId: live.id }), `/scribe/${live.id}`);
  assert.equal(await routes.recordingPage(undefined, IDLE), '/scribe');
  assert.equal(await routes.recordingPage('nobody-knows', IDLE), '/scribe');
});

test('/record never starts the microphone: nothing in it can', () => {
  const page = fs.readFileSync(path.join(SRC, 'app/(app)/record.tsx'), 'utf8');
  assert.doesNotMatch(page, /startRecording|startCapture|recordFor|startAsked|startKey|useDictation|useAudioRecorder/);
  assert.match(page, /<Redirect href=/);
  // The route stays a file, so the app's Stack.Screen "record" is still valid.
  assert.match(fs.readFileSync(path.join(SRC, 'app/(app)/_layout.tsx'), 'utf8'), /<Stack\.Screen name="record"/);
});

test('/clinical/<form> opens a new note of its type; /encounter/<id> its saved encounter\'s page', async () => {
  const forms = { 'sick-visit': 'sickvisit', 'well-visit': 'wellvisit', 'ed-visit': 'ed', 'hospital-course': 'hospital', 'chart-review': 'chart' };
  for (const [form, type] of Object.entries(forms)) {
    const href = routes.clinicalPage(form);
    assert.match(href, /^\/scribe\/d/);
    assert.equal(drafts.getDraft(href.replace('/scribe/', '')).type, type, form);
    const page = fs.readFileSync(path.join(SRC, `app/(app)/clinical/${form}.tsx`), 'utf8');
    assert.match(page, new RegExp(`clinicalPage\\("${form}"\\)`));
    assert.doesNotMatch(page, /startRecording|recordFor|useDictation/);
  }
  assert.equal(routes.clinicalPage('nope'), '/scribe');
  assert.equal(routes.encounterPage('31'), '/scribe/enc-31');
  assert.equal(routes.encounterPage('../x'), '/scribe');
  assert.match(fs.readFileSync(path.join(SRC, 'app/(app)/encounter/[id].tsx'), 'utf8'), /encounterPage\(/);
});
