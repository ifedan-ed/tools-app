// Scribe's one list (src/lib/scribe/groups.ts): In progress first, in the
// order the person needs it — failed, needs a field, transcript ready, being
// sent or transcribed, waiting for signal, saves when online — then every
// saved encounter by day (Today, Yesterday, This week, Earlier), all eight
// types, each once by its encounter id, the phone's draft winning when it has
// edits the server doesn't. The first 30 rows, then Show all. Search matches
// the label, the note's first lines and the type's name; a type chip narrows.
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
stub('@react-native-async-storage/async-storage', { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } });
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => true, onOnlineChange: () => () => {}, useOnline: () => true });

const groups = require('../src/lib/scribe/groups.ts');
const NOW = Date.parse('2026-10-09T11:00:00');
const h = (hours) => new Date(NOW - hours * 3600e3).toISOString();
const draft = (id, over = {}) => ({
  id, type: 'encounter', createdAt: NOW - 3600e3, updatedAt: NOW - 3600e3, label: id, patient: { age: '', gender: '', setting: 'outpatient', cc: '' },
  details: {}, transcript: '', clinicianNotes: '', note: '', idempotencyKey: 'k', saveState: 'saved', dirty: false, opened: true, delivered: [], recorded: [], ...over,
});
const item = (d, state) => ({ id: d.id, draft: d, type: d.type, recordings: [], state, title: d.label, meta: 'meta' });
const enc = (id, hoursAgo, over = {}) => ({ id, label: `Encounter ${id}`, enc_type: 'encounter', status: 'active', created_at: h(hoursAgo), updated_at: h(hoursAgo), expires_at: h(hoursAgo - 168), ...over });

test('In progress, in the order the person needs it; the recording going first', () => {
  const items = [
    item(draft('saves'), { k: 'savesOnline' }), item(draft('wait'), { k: 'waiting' }), item(draft('up'), { k: 'uploading', pct: 0.3 }),
    item(draft('ready'), { k: 'ready', opened: false }), item(draft('needs', { type: 'sickvisit' }), { k: 'needs', field: 'cc' }),
    item(draft('failed'), { k: 'failed', error: 'x', recId: 'r' }), item(draft('live'), { k: 'recording', ms: 1 }),
    item(draft('done', { encounterId: 9 }), { k: 'saved' }),
  ];
  const list = groups.buildList({ items, encounters: [], now: NOW });
  assert.deepEqual(list.inProgress.map((r) => r.draftId), ['live', 'failed', 'needs', 'ready', 'up', 'wait', 'saves']);
  assert.deepEqual(list.inProgress.map((r) => r.chip?.label), ['Recording 0:00', "Couldn't transcribe", 'Needs chief complaint', 'Transcript ready', 'Uploading 30%', 'Waiting for signal', 'Saves when online']);
  // A saved draft is a saved encounter, not in progress.
  assert.deepEqual(list.groups.map((g) => [g.title, g.rows.map((r) => r.draftId)]), [['Today', ['done']]]);
});

test('saved encounters by day — all eight types — each once, the phone\'s draft standing for its encounter', () => {
  const types = ['encounter', 'dictation', 'ed', 'hospital', 'chart', 'soap', 'wellvisit', 'sickvisit'];
  const encounters = [
    ...types.map((t, i) => enc(i + 1, 1 + i * 0.1, { enc_type: t })),
    enc(20, 15), enc(21, 40), enc(22, 24 * 9),
  ];
  const mine = draft('mine', { encounterId: 1, label: 'Bed 4', note: 'Edited here', savedAt: NOW - 600e3 });
  const unsent = draft('unsent', { encounterId: 2, type: 'dictation', label: 'Bed 5', dirty: true, saveState: 'offline', note: 'Unsent' });
  const list = groups.buildList({ items: [item(mine, { k: 'saved' }), item(unsent, { k: 'savesOnline' })], encounters, now: NOW });
  // The draft with unsent edits is in progress; its server row isn't listed again.
  assert.deepEqual(list.inProgress.map((r) => [r.draftId, r.encounterId]), [['unsent', 2]]);
  const all = list.groups.flatMap((g) => g.rows);
  assert.equal(all.filter((r) => r.encounterId === 2).length, 0);
  assert.equal(all.filter((r) => r.encounterId === 1).length, 1);
  assert.equal(all.find((r) => r.encounterId === 1).title, 'Bed 4', 'the phone\'s draft wins');
  assert.equal(all.find((r) => r.encounterId === 1).preview, 'Edited here');
  assert.deepEqual(new Set(all.map((r) => r.type)), new Set(['encounter', 'ed', 'hospital', 'chart', 'soap', 'wellvisit', 'sickvisit']));
  assert.deepEqual(list.groups.map((g) => g.title), ['Today', 'Yesterday', 'This week', 'Earlier']);
  assert.deepEqual(list.groups.find((g) => g.title === 'Yesterday').rows.map((r) => r.encounterId), [20]);
  assert.deepEqual(list.groups.find((g) => g.title === 'This week').rows.map((r) => r.encounterId), [21]);
  assert.deepEqual(list.groups.find((g) => g.title === 'Earlier').rows.map((r) => r.encounterId), [22]);
  assert.match(all.find((r) => r.encounterId === 4).meta, /^Hospital Course · \d+:\d\d · until \w+ \d+$/);
  // An ED encounter from the server: Draft until Save & Done, then Final; other types have no chip.
  assert.deepEqual(all.find((r) => r.encounterId === 3).chip, { label: 'Draft', tone: 'neutral' });
  const final = groups.buildList({ items: [], encounters: [enc(3, 1, { enc_type: 'ed', status: 'final' })], now: NOW }).groups[0].rows[0];
  assert.deepEqual(final.chip, { label: 'Final', tone: 'neutral' });
  assert.equal(all.find((r) => r.encounterId === 4).chip, null);
});

test('the first 30 rows, then "Show all"', () => {
  const encounters = Array.from({ length: 34 }, (_, i) => enc(i + 1, i * 0.1));
  const list = groups.buildList({ items: [], encounters, now: NOW });
  assert.equal(list.groups.flatMap((g) => g.rows).length, 30);
  assert.equal(list.hidden, 4);
  assert.equal(list.total, 34);
  assert.equal(groups.buildList({ items: [], encounters, now: NOW, all: true }).hidden, 0);
  assert.equal(groups.FIRST_ROWS, 30);
});

test('search: the label, the note\'s first lines and the type\'s name; type chips narrow', () => {
  const encounters = [
    enc(1, 1, { label: 'Ali, 3y', enc_type: 'sickvisit', note_preview: 'CC: left ear pain x 2 days' }),
    enc(2, 2, { label: 'Bed 7 · ear pain', enc_type: 'encounter' }),
    enc(3, 3, { label: 'Maya', enc_type: 'soap', note_preview: 'S: cough' }),
  ];
  const ids = (o) => groups.buildList({ items: [], encounters, now: NOW, ...o }).groups.flatMap((g) => g.rows).map((r) => r.encounterId);
  assert.deepEqual(ids({ query: 'ear' }), [1, 2]);
  assert.deepEqual(ids({ query: 'COUGH' }), [3]);
  assert.deepEqual(ids({ query: 'soap note' }), [3]);
  assert.deepEqual(ids({ query: 'ear', type: 'sickvisit' }), [1]);
  assert.deepEqual(ids({ query: 'otitis' }), []);
});

test('day groups and the retention the footer quotes', () => {
  assert.equal(groups.dayGroup(NOW - 3600e3, NOW), 'Today');
  assert.equal(groups.dayGroup(Date.parse('2026-10-08T09:00:00'), NOW), 'Yesterday');
  assert.equal(groups.dayGroup(Date.parse('2026-10-03T09:00:00'), NOW), 'This week');
  assert.equal(groups.dayGroup(Date.parse('2026-09-20T09:00:00'), NOW), 'Earlier');
  assert.equal(groups.retentionDays([enc(1, 1)]), 7);
  assert.equal(groups.retentionDays([enc(1, 1, { expires_at: h(1 - 72) })]), 3);
  assert.equal(groups.retentionDays([]), 7);
});
