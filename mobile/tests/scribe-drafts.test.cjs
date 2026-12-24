// Scribe drafts (src/lib/scribe/drafts.ts): every change is written to the
// phone at once and read back after a restart, each draft in its own storage
// item (one item over Android's ~2 MB row can't be read back); one that can't
// be read is left as it is, never written over; the single item of earlier
// builds is moved over. Signing out deletes them all (app/_layout.tsx); a
// saved draft with nothing unsent is let go of after the server's 7 days, and
// one with nothing in it after an hour; its Undo history after a day.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const stored = new Map();
const unreadable = new Set();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: {
    getItem: async (k) => { if (unreadable.has(k)) throw new Error('Row too big to fit into CursorWindow'); return stored.get(k) ?? null; },
    setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); }, getAllKeys: async () => [...stored.keys()],
  },
});
const FILE = path.join(__dirname, '../src/lib/scribe/drafts.ts');
const fresh = () => { delete require.cache[FILE]; return require(FILE); };
const kept = () => [...stored.entries()].filter(([k]) => k.startsWith('pa:scribeDraft:')).map(([, v]) => JSON.parse(v));
const keepAs = (list) => { for (const k of [...stored.keys()]) if (k.startsWith('pa:scribeDraft')) stored.delete(k); for (const d of list) stored.set(`pa:scribeDraft:${d.id}`, JSON.stringify(d)); };
const settle = () => new Promise((r) => setImmediate(r));

test('a draft is on the phone the moment it is made or changed, and is there again after a restart', async () => {
  const drafts = fresh();
  await drafts.draftsLoaded();
  const d = drafts.newDraft('soap', 'picu');
  await settle();
  assert.equal(kept()[0].type, 'soap');
  drafts.updateDraft(d.id, { transcript: 'Mum says fever for two days.' }, { edit: true });
  await settle();
  // A change is written in the pause after it (typing writes once, not at every key)…
  assert.equal(kept()[0].transcript, '');
  await new Promise((r) => setTimeout(r, drafts.PERSIST_MS + 50));
  assert.equal(kept()[0].transcript, 'Mum says fever for two days.');
  assert.equal(drafts.PERSIST_MS, 400);
  // …or at once when the app goes to the background.
  drafts.updateDraft(d.id, { transcript: 'Mum says fever for two days. And a cough.' }, { edit: true });
  await drafts.flushDrafts();
  assert.equal(kept()[0].transcript, 'Mum says fever for two days. And a cough.');
  drafts.updateDraft(d.id, { transcript: 'Mum says fever for two days.' }, { edit: true });
  await drafts.flushDrafts();
  assert.equal(kept()[0].dirty, true, 'an edit is marked as not yet on the server');
  assert.match(kept()[0].idempotencyKey, /^app-/);

  const again = fresh();
  await again.draftsLoaded();
  const back = again.getDraft(d.id);
  assert.equal(back.transcript, 'Mum says fever for two days.');
  assert.equal(back.variant, 'picu');
});

test('a saved ED final cached by an older phone build displays its consolidated note again', async () => {
  const keptBefore = kept();
  const stages = [{note:'Stage one only.', transcript:'Text'}];
  const final = {...keptBefore[0], type:'ed', status:'final', saveState:'saved', dirty:false, note:stages[0].note,
    details:{ed:{stages, finalized:true, finalNote:'Combined text.'}}};
  keepAs([final]);
  const drafts=fresh();
  await drafts.draftsLoaded();
  assert.equal(drafts.getDraft(final.id).note,'Combined text.');
  assert.equal(kept()[0].note,'Combined text.');
  assert.deepEqual(kept()[0].details.ed.stages,stages);
  assert.equal(kept()[0].dirty,false);
  keepAs(keptBefore);
});

test('a save cut off by the app closing is saved again', async () => {
  keepAs([{ ...kept()[0], saveState: 'saving' }]);
  const drafts = fresh();
  await drafts.draftsLoaded();
  assert.equal(drafts.getDrafts()[0].saveState, 'local');
});

test('signing out deletes every draft; the app\'s sign-out does it', async () => {
  const drafts = fresh();
  await drafts.draftsLoaded();
  const d = drafts.newDraft('encounter');
  // A change still waiting to be written is not written after sign-out.
  drafts.updateDraft(d.id, { transcript: 'private' }, { edit: true });
  await drafts.clearScribeDrafts();
  assert.deepEqual(drafts.getDrafts(), []);
  assert.deepEqual([...stored.keys()].filter((k) => k.startsWith('pa:scribeDraft')), []);
  await new Promise((r) => setTimeout(r, drafts.PERSIST_MS + 50));
  assert.deepEqual([...stored.keys()].filter((k) => k.startsWith('pa:scribeDraft')), []);
  const layout = fs.readFileSync(path.join(__dirname, '../src/app/_layout.tsx'), 'utf8');
  assert.match(layout, /else flushDrafts\(\);/, 'leaving the app writes what is waiting');
  assert.match(layout, /if \(ended\) await flushDrafts\(\);\n\s*else await forgetWork\(\);/, 'a session the server ended keeps them (tests/session-ended.test.cjs)');
  assert.match(fs.readFileSync(path.join(__dirname, '../src/lib/handover.ts'), 'utf8'), /await clearScribeDrafts\(\);/);
});

test('let go of by themselves: a saved draft after the server\'s 7 days, an empty one after an hour; anything unsent is kept', async () => {
  const day = 24 * 3600_000;
  const now = Date.now();
  const base = { label: '', patient: { age: '', gender: '', setting: 'outpatient', cc: '' }, details: {}, transcript: '', clinicianNotes: '', note: '',
    idempotencyKey: 'k', opened: false, delivered: [], recorded: [] };
  keepAs([
    { ...base, id: 'old-saved', type: 'encounter', createdAt: now - 9 * day, updatedAt: now - 8 * day, note: 'HPI', saveState: 'saved', dirty: false, encounterId: 3 },
    { ...base, id: 'old-unsent', type: 'encounter', createdAt: now - 9 * day, updatedAt: now - 8 * day, note: 'HPI', saveState: 'offline', dirty: true },
    { ...base, id: 'empty-old', type: 'soap', createdAt: now - 2 * 3600_000, updatedAt: now - 2 * 3600_000, saveState: 'local', dirty: false },
    { ...base, id: 'empty-new', type: 'soap', createdAt: now - 60_000, updatedAt: now - 60_000, saveState: 'local', dirty: false },
    { ...base, id: 'recent', type: 'sickvisit', createdAt: now - day, updatedAt: now - day, note: 'Note', saveState: 'saved', dirty: false, encounterId: 4 },
  ]);
  const drafts = fresh();
  await drafts.draftsLoaded();
  assert.deepEqual(drafts.getDrafts().map((d) => d.id).sort(), ['empty-new', 'old-unsent', 'recent']);
  assert.equal(drafts.KEEP_SAVED_MS, 7 * day);
  assert.equal(drafts.KEEP_EMPTY_MS, 3600_000);
  assert.equal(stored.has('pa:scribeDraft:old-saved'), false, 'and gone from the phone');
});

test('each draft is its own item: a big one never stops the others being read', async () => {
  keepAs([]);
  const drafts = fresh();
  await drafts.draftsLoaded();
  const a = drafts.newDraft('encounter', undefined, { transcript: 'a'.repeat(1000) });
  const b = drafts.newDraft('soap');
  await settle();
  assert.ok(stored.has(`pa:scribeDraft:${a.id}`) && stored.has(`pa:scribeDraft:${b.id}`));
  unreadable.add(`pa:scribeDraft:${a.id}`);
  const again = fresh();
  await again.draftsLoaded();
  assert.deepEqual(again.getDrafts().map((d) => d.id), [b.id], 'the readable one is read');
  // A new draft and a change never write over the one that couldn't be read.
  again.newDraft('sickvisit');
  again.updateDraft(b.id, { transcript: 'more' }, { edit: true });
  await again.flushDrafts();
  assert.match(stored.get(`pa:scribeDraft:${a.id}`), /aaaa/);
  assert.ok(again.draftsStorageProblem());
  unreadable.clear();
});

test('drafts kept by an earlier build in one item are moved to their own, then that item goes', async () => {
  keepAs([]);
  const now = Date.now();
  const old = { id: 'legacy-1', type: 'encounter', createdAt: now, updatedAt: now, label: '', patient: { age: '', gender: '', setting: 'outpatient', cc: '' },
    details: {}, transcript: 'From before.', clinicianNotes: '', note: '', idempotencyKey: 'k', saveState: 'local', dirty: true, opened: false, delivered: [], recorded: [] };
  stored.set('pa:scribeDrafts', JSON.stringify([old]));
  const drafts = fresh();
  await drafts.draftsLoaded();
  assert.equal(drafts.getDraft('legacy-1').transcript, 'From before.');
  assert.ok(stored.has('pa:scribeDraft:legacy-1'));
  assert.equal(stored.has('pa:scribeDrafts'), false);
  // An earlier item that can't be read is left where it is.
  stored.set('pa:scribeDrafts', JSON.stringify([{ ...old, id: 'legacy-2' }]));
  unreadable.add('pa:scribeDrafts');
  const again = fresh();
  await again.draftsLoaded();
  assert.ok(stored.has('pa:scribeDrafts'));
  unreadable.clear();
});

test('a saved draft with nothing unsent keeps its Undo history for a day, then only its note', async () => {
  const now = Date.now();
  const base = { type: 'encounter', createdAt: now, label: '', patient: { age: '', gender: '', setting: 'outpatient', cc: '' }, details: {}, transcript: 't',
    clinicianNotes: '', note: 'Now', idempotencyKey: 'k', opened: true, delivered: [], recorded: [], history: { past: ['Before'], future: [] } };
  keepAs([
    { ...base, id: 'h-old', updatedAt: now - 2 * 86_400_000, saveState: 'saved', dirty: false, encounterId: 5 },
    { ...base, id: 'h-new', updatedAt: now - 3600_000, saveState: 'saved', dirty: false, encounterId: 6 },
    { ...base, id: 'h-unsent', updatedAt: now - 2 * 86_400_000, saveState: 'offline', dirty: true },
  ]);
  const drafts = fresh();
  await drafts.draftsLoaded();
  assert.deepEqual(drafts.getDraft('h-old').history, { past: [], future: [] });
  assert.equal(drafts.getDraft('h-old').note, 'Now');
  assert.deepEqual(drafts.getDraft('h-new').history.past, ['Before']);
  assert.deepEqual(drafts.getDraft('h-unsent').history.past, ['Before']);
  assert.equal(drafts.KEEP_HISTORY_MS, 86_400_000);
});
