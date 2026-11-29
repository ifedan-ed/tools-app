// Audio Backups (src/lib/scribe/backups.ts, (tabs)/scribe/backups.tsx): the
// server's 24-hour copy of each recording, transcribed again into a note.
// - The module a backup was recorded under says its note and where in it the
//   words go (the website's recordingModules.js names, and their aliases).
// - "Transcribe into <type>" fetches GET /audio-backups/:id/audio and sends it
//   back to /transcribe with retry_of (the server keeps no second copy) under
//   its own module; a new note holds the transcript, ready to review and
//   never written by itself, and it is saved as the website saves that type.
// - "Transcribe into another note…" puts the same words in the chosen type.
// - A failure says why: a backup gone after 24 hours, an empty recording.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
// The browser build: the backup comes down as a Blob (a phone uses expo-file-system's download).
stub('react-native', { Platform: { OS: 'web' } });
stub('expo', { requireOptionalNativeModule: () => null });
class Directory { constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; } create() {} delete() {} }
class File { constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; } delete() {} }
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' }, cache: { uri: 'file:///app/Caches/' } } });
stub('expo-sharing', { isAvailableAsync: async () => true, shareAsync: async () => {} });
stub('@react-native-async-storage/async-storage', { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } });
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => true, onOnlineChange: () => () => {}, useOnline: () => true });
stub(path.join(__dirname, '../src/lib/outbox.ts'), { send: async () => {} });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'token', () => {});
let sent = [];
let words = 'Three days of cough and fever.';
let gone = new Set();
global.fetch = async (url, opts = {}) => {
  const p = url.replace('https://example.test/api', '');
  const body = opts.body instanceof FormData ? Object.fromEntries([...opts.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `<${v.name}>`]))
    : opts.body ? JSON.parse(opts.body) : null;
  sent.push({ path: p, method: opts.method || 'GET', body });
  const audio = p.match(/^\/audio-backups\/(\d+)\/audio$/);
  if (audio) {
    if (gone.has(Number(audio[1]))) return { ok: false, status: 404, blob: async () => new Blob([]) };
    return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' }) };
  }
  const reply = p === '/transcribe' ? { success: true, text: words } : p === '/encounters/saved' ? { success: true, id: 77 } : { success: true };
  return { ok: true, status: 200, json: async () => reply, text: async () => JSON.stringify(reply) };
};

const backups = require('../src/lib/scribe/backups.ts');
const drafts = require('../src/lib/scribe/drafts.ts');
const backup = (id, module) => ({ id, module, mime_type: 'audio/mp4', size_bytes: 2_000_000, created_at: '2026-10-09T10:42:00Z', expires_at: '2026-10-10T10:42:00Z' });

test('the module a backup was recorded under says its note and where its words go', () => {
  const cases = {
    encounter: ['encounter', 'transcript', 'Encounter HPI'], enc: ['encounter', 'transcript', 'Encounter HPI'],
    dictation: ['dictation', 'transcript', 'Dictation HPI'], soap: ['soap', 'transcript', 'SOAP Note'],
    sick: ['sickvisit', 'transcript', 'Sick Visit'], 'sick-visit': ['sickvisit', 'transcript', 'Sick Visit'],
    wellvisit: ['wellvisit', 'transcript', 'Well Visit'], sshadess: ['wellvisit', 'shadess', 'SSHADESS'],
    ed: ['ed', 'stage:1', 'ED Encounter'], 'hospital-ed': ['hospital', 'field:ed', 'Hospital Course ED note'],
    'hospital-hp': ['hospital', 'field:hp', 'Hospital Course H&P'], 'hospital-note': ['hospital', 'field:note:0', 'Hospital Course progress note'],
  };
  for (const [module, [type, target, label]] of Object.entries(cases)) assert.deepEqual(backups.destinationOf(module), { type, target, label }, module);
  assert.equal(backups.destinationOf('recording'), null, 'a recording with no note of its own: the person chooses');
  assert.equal(backups.destinationOf(null), null);
  assert.equal(backups.backupExtension('audio/mp4'), 'm4a');
  assert.equal(backups.backupExtension('audio/webm;codecs=opus'), 'webm');
  assert.equal(backups.backupExtension('audio/aac'), 'aac', 'a phone recording kept as it came (ADTS)');
});

test('Transcribe into Encounter HPI: the server\'s copy sent back with retry_of under its module; a new note holds the transcript, saved, not written', async () => {
  sent = [];
  const id = await backups.transcribeInto(backup(12, 'encounter'));
  assert.deepEqual(sent.map((c) => `${c.method} ${c.path}`).slice(0, 2), ['GET /audio-backups/12/audio', 'POST /transcribe']);
  assert.deepEqual(sent[1].body, { audio: '<backup-12.m4a>', module: 'encounter', retry_of: '12' });
  const d = drafts.getDraft(id);
  assert.equal(d.type, 'encounter');
  assert.equal(d.transcript, words);
  assert.equal(d.note, '', 'transcript first: nothing written until the person asks');
  assert.deepEqual(d.recorded, [], 'not listed as a recording made on this phone');
  await new Promise((r) => setTimeout(r, 20));
  const save = sent.find((c) => c.path === '/encounters/saved' && c.method === 'POST');
  assert.ok(save, 'saved like any note');
  assert.equal(save.body.enc_type, 'encounter');
  assert.equal(save.body.transcript, words);
  assert.ok(!sent.some((c) => c.path.startsWith('/generate') || c.path.endsWith('/note')), 'no note written');
});

test('a Hospital Course H&P backup lands in the H&P; an ED one in stage 1; SSHADESS in SSHADESS', async () => {
  const hp = drafts.getDraft(await backups.transcribeInto(backup(13, 'hospital-hp')));
  assert.equal(hp.type, 'hospital');
  assert.equal(hp.details.hospital.hp.content, words);
  const ed = drafts.getDraft(await backups.transcribeInto(backup(14, 'ed')));
  assert.equal(ed.type, 'ed');
  assert.equal(ed.transcript, words, 'the first stage\'s Recording / Dictation');
  const sh = drafts.getDraft(await backups.transcribeInto(backup(15, 'sshadess')));
  assert.equal(sh.type, 'wellvisit');
  assert.equal(sh.details.shadess.transcript, words);
});

test('Transcribe into another note…: the chosen type, the words in its transcript; a backup with no note needs a choice', async () => {
  sent = [];
  const d = drafts.getDraft(await backups.transcribeInto(backup(16, 'encounter'), 'soap'));
  assert.equal(d.type, 'soap');
  assert.equal(d.transcript, words);
  assert.equal(sent.find((c) => c.path === '/transcribe').body.module, 'encounter', 'sent as it was recorded');
  await assert.rejects(backups.transcribeInto(backup(17, 'recording')), /Choose the note/);
  sent = [];
  const hc = drafts.getDraft(await backups.transcribeInto(backup(18, 'recording'), 'hospital'));
  assert.equal(hc.details.hospital.hp.content, words, 'into a Hospital Course: the H&P');
  assert.equal(sent.find((c) => c.path === '/transcribe').body.module, 'hospital-hp', 'a backup with no module of its own goes as the chosen note\'s');
});

test('a backup gone after 24 hours, or with nothing heard, says so and makes no note', async () => {
  const before = drafts.getDrafts().length;
  gone.add(19);
  await assert.rejects(backups.transcribeInto(backup(19, 'encounter')), /kept for 24 hours/);
  words = '   ';
  await assert.rejects(backups.transcribeInto(backup(20, 'encounter')), /Nothing was heard/);
  assert.equal(drafts.getDrafts().length, before);
  words = 'Three days of cough and fever.';
});

test('Delete is the server\'s DELETE; the list is GET /audio-backups', async () => {
  sent = [];
  await backups.deleteBackup(21);
  await backups.listBackups();
  assert.deepEqual(sent.map((c) => `${c.method} ${c.path}`), ['DELETE /audio-backups/21', 'GET /audio-backups']);
});
