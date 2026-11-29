// A note typed into "Add a note to the transcript" while recording is never
// lost: it goes under "Clinician notes:" when the transcript arrives (an ED
// stage's too); if no transcript comes (the transcription failed, the
// recording was discarded, the transcript was typed instead) it stays in
// sight on the page, is saved with the encounter (partial_data), and is added
// to the transcript when the note is written.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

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
const sent = [];
global.fetch = async (url, opts = {}) => {
  const p = url.replace('https://example.test/api', '');
  const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : null;
  sent.push({ path: p, body });
  const json = p === '/generate-hpi-encounter' ? { success: true, hpi: 'The HPI.', model: 'm' }
    : p === '/memories/context' ? { success: true, context: '' }
    : p === '/encounters/saved' ? { success: true, id: 93 } : { success: true };
  return { ok: true, status: 200, json: async () => json, text: async () => JSON.stringify(json) };
};

const drafts = require('../src/lib/scribe/drafts.ts');
const store = require('../src/lib/scribe/store.ts');
const save = require('../src/lib/scribe/save.ts');
const write = require('../src/lib/scribe/write.ts');

test('saved with the encounter, and read back, for every type — never mixed into a type\'s own state', () => {
  for (const type of ['encounter', 'sickvisit', 'wellvisit', 'ed', 'hospital', 'chart', 'soap', 'dictation']) {
    const d = drafts.newDraft(type, undefined, { clinicianNotes: 'weight 14.2 kg, TMs clear', transcript: 'Words.' });
    const body = save.saveBody(d);
    assert.equal(body.partial_data.clinicianNotes, 'weight 14.2 kg, TMs clear', type);
    const back = save.fromEncounter({ id: 1, label: 'x', enc_type: type, transcript: 'Words.', generated_note: '', partial_data: JSON.stringify(body.partial_data), created_at: '', updated_at: '' });
    assert.equal(back.clinicianNotes, 'weight 14.2 kg, TMs clear', type);
    assert.ok(!JSON.stringify(back.details || {}).includes('14.2'), `${type}: not in its own state`);
  }
  const none = save.saveBody(drafts.newDraft('encounter', undefined, { transcript: 'Words.' }));
  assert.ok(!('clinicianNotes' in none.partial_data), 'nothing sent when there is none');
});

test('no transcript came (failed, discarded, typed instead): added under "Clinician notes:" when the note is written', async () => {
  const d = drafts.newDraft('encounter', undefined, { transcript: 'Typed by hand.', clinicianNotes: 'weight 14.2 kg, TMs clear' });
  assert.equal(await write.writeDraft(d.id), 'written');
  const asked = sent.find((c) => c.path === '/generate-hpi-encounter').body;
  assert.match(JSON.stringify(asked), /Typed by hand\.\\n\\nClinician notes: weight 14\.2 kg, TMs clear/);
  assert.equal(drafts.getDraft(d.id).clinicianNotes, '');
  assert.equal(drafts.getDraft(d.id).transcript, 'Typed by hand.\n\nClinician notes: weight 14.2 kg, TMs clear');
});

test('the notes alone are enough to write from', () => {
  const d = drafts.newDraft('encounter', undefined, { clinicianNotes: 'weight 14.2 kg' });
  assert.equal(write.needOf(d), '');
});

test('an ED stage recorded with a note typed meanwhile gets the note too', () => {
  const d = drafts.newDraft('ed', undefined, { clinicianNotes: 'abdomen soft', details: { ed: { stage: 1, stages: [] } } });
  const next = store.withTranscript(d, { id: 'r1', target: 'stage:1', transcript: 'Pain since morning.', at: Date.now(), durationMs: 1000 });
  assert.equal(next.transcript, 'Pain since morning.\n\nClinician notes: abdomen soft');
  assert.equal(next.clinicianNotes, '');
});

test('the page keeps the notes in sight when no transcript is coming', () => {
  const card = fs.readFileSync(path.join(__dirname, '../src/components/scribe/TranscriptCard.tsx'), 'utf8');
  assert.match(card, /draft\.clinicianNotes\.trim\(\) \? \(/);
  assert.match(card, /accessibilityLabel="Clinician notes"/);
});
