// A write takes tens of seconds; the page stays usable meanwhile. What is
// typed or dictated into a Hospital Course's documents, or an ED encounter's
// state, while its note is being written is kept: the write changes only what
// it owns (the course and its format; the one ED stage written), applied to
// the draft as it is when the write comes back.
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
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: {
    getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); },
    getAllKeys: async () => [...stored.keys()], multiGet: async (keys) => keys.map((k) => [k, stored.get(k) ?? null]), multiRemove: async (keys) => { keys.forEach((k) => stored.delete(k)); },
  },
});
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => true, onOnlineChange: () => () => {}, useOnline: () => true });
stub(path.join(__dirname, '../src/lib/outbox.ts'), { send: async () => {} });
stub(path.join(__dirname, '../src/lib/filePart.ts'), { filePart: (uri, name, type) => ({ name, type, bytes: async () => new Uint8Array() }) });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});
// The write's request waits for the test to let it go.
let open = null;
global.fetch = async (url, opts = {}) => {
  const p = url.replace('https://example.test/api', '');
  if (p === '/generate-hospital-course' || p === '/ed-encounters/generate') await new Promise((r) => { open = r; });
  const json = p === '/generate-hospital-course' ? { success: true, hospitalCourse: 'The course.', format: 'prose', model: 'm' }
    : p === '/ed-encounters/generate' ? { success: true, note: 'Stage 1 note.', dontMiss: [], model: 'm' }
    : p === '/memories/context' ? { success: true, context: '' }
    : p === '/encounters/saved' ? { success: true, id: 91 } : { success: true };
  return { ok: true, status: 200, json: async () => json, text: async () => JSON.stringify(json) };
};
const until = async (cond) => { for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setImmediate(r)); };

const drafts = require('../src/lib/scribe/drafts.ts');
const details = require('../src/lib/scribe/details.ts');
const write = require('../src/lib/scribe/write.ts');
const save = require('../src/lib/scribe/save.ts');
const patient = { age: '5 years', gender: 'Female', setting: 'inpatient', cc: 'cough', pmh: '' };

test('Hospital Course: Instructions typed and a dictation into the H&P into the H&P that arrive while it is written are kept', async () => {
  const hospital = { ...details.hospitalDetails({ details: {} }), hp: { date: '2026-10-01', content: 'H&P.' } };
  const d = drafts.newDraft('hospital', undefined, { patient, details: { hospital } });
  const going = write.writeDraft(d.id);
  await until(() => open);
  save.editDraft(d.id, (cur) => ({ details: { ...cur.details, hospital: { ...cur.details.hospital, instructions: 'TYPED DURING WRITE' } } }));
  drafts.updateDraft(d.id, (cur) => ({ details: { ...cur.details, hospital: { ...cur.details.hospital, hp: { ...cur.details.hospital.hp, content: 'H&P.\nDictated meanwhile.' } } } }));
  open(); open = null;
  assert.equal(await going, 'written');
  const h = drafts.getDraft(d.id).details.hospital;
  assert.equal(drafts.getDraft(d.id).note, 'The course.');
  assert.equal(h.formatUsed, 'prose');
  assert.equal(h.instructions, 'TYPED DURING WRITE');
  assert.equal(h.hp.content, 'H&P.\nDictated meanwhile.');
});

test('ED: the stage written is set; the rest of the ED state is as it is when the write comes back', async () => {
  const d = drafts.newDraft('ed', undefined, { patient, transcript: 'Stage one words.', details: { ed: { stage: 1, stages: [] } } });
  const going = write.writeDraft(d.id);
  await until(() => open);
  drafts.updateDraft(d.id, (cur) => ({ details: { ...cur.details, ed: { ...cur.details.ed, mdmNotes: 'kept' }, other: 'kept too' } }));
  open(); open = null;
  assert.equal(await going, 'written');
  const after = drafts.getDraft(d.id);
  assert.equal(after.details.ed.stages.length, 1);
  assert.equal(after.details.ed.stages[0].note, 'Stage 1 note.');
  assert.equal(after.details.ed.mdmNotes, 'kept');
  assert.equal(after.details.other, 'kept too');
});
