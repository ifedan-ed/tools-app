// Saving a Scribe note (src/lib/scribe/save.ts): every save of a note sends
// its one idempotency key and, once it exists, the version last seen; an
// automatic label someone already has gets ":ss" (the seconds it was made);
// a typed one is never changed — the page says so; a version conflict leaves
// the note on the phone as "Changed elsewhere"; offline it waits ("Saves when
// online") and goes when the connection is back. Edits are saved 2 seconds
// after the last one. A saved encounter resumes with what partial_data kept.
require('./ts-hook.cjs');
const { test, describe, beforeEach } = require('node:test');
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
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); } },
});
let online = true;
const reconnect = [];
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => online, onOnlineChange: (fn) => { reconnect.push(fn); return () => {}; }, useOnline: () => online });
const queued = [];
stub(path.join(__dirname, '../src/lib/outbox.ts'), { send: async (...args) => { queued.push(args); } });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});
let sent = [];
let reply = () => ({ status: 200, body: { success: true, id: 41 } });
global.fetch = async (url, opts = {}) => {
  if (!online) throw new TypeError('Network request failed');
  const p = url.replace('https://example.test/api', '');
  const body = opts.body ? JSON.parse(opts.body) : null;
  sent.push({ path: p, method: opts.method || 'GET', body });
  const r = reply(p, body, opts.method || 'GET');
  return { ok: r.status < 300, status: r.status, text: async () => JSON.stringify(r.body) };
};

const drafts = require('../src/lib/scribe/drafts.ts');
const save = require('../src/lib/scribe/save.ts');
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const posts = () => sent.filter((c) => c.method === 'POST' && c.path === '/encounters/saved');
const at = Date.parse('2026-10-08T10:42:37');

beforeEach(() => { sent = []; online = true; reply = () => ({ status: 200, body: { success: true, id: 41 } }); });

describe('every save of a note', () => {
  for (const [type, field] of [['sickvisit', 'sick'], ['wellvisit', 'well']]) {
    test(`${type} saves and reloads a documented finding before dictation`, async () => {
      const d = drafts.newDraft(type);
      const peData = { ears_status: 'abnormal', ears_note: 'Synthetic finding' };
      save.editDraft(d.id, { details: { [field]: { peData } } });
      await save.saveNow(d.id);
      assert.equal(posts().length, 1);
      const body = posts()[0].body;
      assert.equal(body.transcript, '');
      assert.deepEqual(body.partial_data.peData, peData);
      const restored = save.fromEncounter({ ...body, id: 64, partial_data: JSON.stringify(body.partial_data) });
      assert.deepEqual(restored.details[field].peData, peData);
      assert.equal(drafts.getDraft(d.id).dirty, false);
    });

    test(`${type} does not create an encounter for default options and empty rows`, async () => {
      const d = drafts.newDraft(type, undefined, { details: { [field]: {
        peData: { ears_status: '', ears_note: ' ' }, pe: [{ key: 'ears' }], dx: [], noteStyle: 'full', visitId: 'newborn',
      } } });
      await save.saveNow(d.id);
      assert.equal(posts().length, 0);
    });
  }

  for (const body of [{success:false,id:41},{success:true},{success:true,id:99}]) {
    test('a 200 response must confirm this specific encounter before it is marked saved '+JSON.stringify(body), async () => {
      reply = () => ({status:200,body});
      const d = drafts.newDraft('encounter', undefined, {createdAt:at,transcript:'Original transcript.',encounterId:41,version:2,dirty:true});
      await save.saveNow(d.id);
      const after=drafts.getDraft(d.id);
      assert.equal(after.saveState,'error');
      assert.equal(after.encounterId,41);
      assert.equal(after.version,2);
      assert.equal(after.transcript,'Original transcript.');
      assert.equal(save.saveConfirmed(after),false);
    });
  }

  test('one idempotency key; the version last seen once it exists', async () => {
    const d = drafts.newDraft('encounter', undefined, { createdAt: at, transcript: 'Mum says fever.', patient: { age: '4 years', gender: 'Female', setting: 'ed', cc: '' } });
    await save.saveNow(d.id);
    assert.equal(posts().length, 1);
    const first = posts()[0].body;
    assert.equal(first.label, 'Encounter HPI · 8 Oct 10:42');
    assert.equal(first.enc_type, 'encounter');
    assert.equal(first.transcript, 'Mum says fever.');
    assert.equal(first.generated_note, '');
    assert.deepEqual(first.partial_data, { age: '4 years', gender: 'Female', setting: 'ed' });
    assert.ok(!('id' in first) && !('expected_version' in first));
    assert.equal(drafts.getDraft(d.id).encounterId, 41);
    assert.equal(drafts.getDraft(d.id).version, 1, 'a new encounter starts at version 1');
    // The note written, saved again: the same encounter, the same key, the version it has.
    reply = (p, body) => ({ status: 200, body: { success: true, id: body.id, version: body.expected_version + 1 } });
    drafts.updateDraft(d.id, { note: 'HPI.' }, { edit: true });
    await save.saveNow(d.id);
    const second = posts()[1].body;
    assert.equal(second.id, 41);
    assert.equal(second.expected_version, 1);
    assert.equal(second.idempotency_key, first.idempotency_key);
    assert.equal(second.label, first.label, 'the automatic label is kept, not made again');
    assert.equal(drafts.getDraft(d.id).version, 2);
    assert.equal(drafts.getDraft(d.id).saveState, 'saved');
    assert.equal(drafts.getDraft(d.id).dirty, false);
  });

  test('an automatic label someone already has is tried once more with ":ss"', async () => {
    reply = (p, body) => (body.label === 'Encounter HPI · 8 Oct 10:42' ? { status: 409, body: { error: 'An encounter with this label already exists. Use a unique label or load the existing one.' } } : { status: 200, body: { success: true, id: 42 } });
    const d = drafts.newDraft('encounter', undefined, { createdAt: at, transcript: 'words' });
    await save.saveNow(d.id);
    assert.deepEqual(posts().map((c) => c.body.label), ['Encounter HPI · 8 Oct 10:42', 'Encounter HPI · 8 Oct 10:42:37']);
    assert.equal(drafts.getDraft(d.id).autoLabel, 'Encounter HPI · 8 Oct 10:42:37');
    assert.equal(drafts.getDraft(d.id).encounterId, 42);
  });

  test('a label the person typed is never changed: the page is told it is taken', async () => {
    reply = () => ({ status: 409, body: { error: 'An encounter with this label already exists. Use a unique label or load the existing one.' } });
    const d = drafts.newDraft('soap', 'full', { createdAt: at, transcript: 'words', label: 'Bed 4' });
    await save.saveNow(d.id);
    assert.deepEqual(posts().map((c) => c.body.label), ['Bed 4']);
    assert.equal(drafts.getDraft(d.id).labelTaken, 'Bed 4');
    assert.equal(drafts.getDraft(d.id).saveState, 'error');
    // A new label clears it and saves.
    reply = () => ({ status: 200, body: { success: true, id: 43 } });
    save.editDraft(d.id, { label: 'Bed 4b', labelTaken: undefined });
    await save.saveNow(d.id);
    assert.equal(posts().at(-1).body.label, 'Bed 4b');
    assert.equal(drafts.getDraft(d.id).labelTaken, undefined);
  });

  test('a version conflict: "Changed elsewhere", the phone\'s note kept, nothing more saved until resolved', async () => {
    const d = drafts.newDraft('encounter', undefined, { createdAt: at, transcript: 'words', note: 'Mine.', encounterId: 44, version: 3 });
    reply = () => ({ status: 409, body: { error: 'Encounter was modified in another tab or session. Reload to see the latest.' } });
    await save.saveNow(d.id);
    assert.equal(posts()[0].body.expected_version, 3);
    assert.equal(drafts.getDraft(d.id).saveState, 'conflict');
    assert.equal(drafts.getDraft(d.id).note, 'Mine.');
    const before = posts().length;
    await save.saveNow(d.id);
    assert.equal(posts().length, before, 'no save over the newer copy');
    assert.deepEqual(save.saveWords(drafts.getDraft(d.id), true), { text: 'Changed elsewhere', warn: true });
    // Load latest: the server's copy, its version, and saving again.
    reply = (p) => (p === '/encounters/saved/44'
      ? { status: 200, body: { success: true, encounter: { id: 44, label: 'Bed 9', enc_type: 'encounter', status: 'active', version: 5, transcript: 't', generated_note: 'Theirs.', partial_data: '{"age":"6 years"}', created_at: '2026-10-08T09:00:00Z', updated_at: '2026-10-08T09:30:00Z' } } }
      : { status: 200, body: { success: true, id: 44, version: 6 } });
    await save.loadLatest(d.id);
    const now = drafts.getDraft(d.id);
    assert.equal(now.note, 'Theirs.');
    assert.equal(now.version, 5);
    assert.equal(now.saveState, 'saved');
    assert.equal(now.patient.age, '6 years');
  });

  test('offline: "Saves when online", saved when the connection is back', async () => {
    online = false;
    const d = drafts.newDraft('dictation', 'hpi', { createdAt: at, transcript: 'offline words' });
    await save.saveNow(d.id);
    assert.equal(posts().length, 0);
    assert.equal(drafts.getDraft(d.id).saveState, 'offline');
    assert.deepEqual(save.saveWords(drafts.getDraft(d.id), false), { text: 'Saves when online', warn: true });
    online = true;
    reconnect.forEach((fn) => fn());
    await settle();
    assert.equal(posts().filter((c) => c.body.transcript === 'offline words').length, 1);
    assert.equal(drafts.getDraft(d.id).saveState, 'saved');
  });

  test('an edit is saved 2 seconds after the last one, not at every keystroke', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const d = drafts.newDraft('encounter', undefined, { createdAt: at, transcript: 'words', encounterId: 45, version: 1, saveState: 'saved' });
    save.editDraft(d.id, { note: 'a' });
    save.editDraft(d.id, { note: 'ab' });
    t.mock.timers.tick(1900);
    assert.equal(posts().length, 0);
    save.editDraft(d.id, { note: 'abc' });
    t.mock.timers.tick(1999);
    assert.equal(posts().length, 0);
    t.mock.timers.tick(1);
    t.mock.timers.reset();
    await settle();
    assert.equal(posts().length, 1);
    assert.equal(posts()[0].body.generated_note, 'abc');
    assert.equal(save.AUTOSAVE_MS, 2000);
  });

  test('deleting an encounter goes through the queue (offline too) and forgets the draft', async () => {
    const d = drafts.newDraft('encounter', undefined, { createdAt: at, encounterId: 46 });
    await save.deleteEncounter(d.id);
    assert.deepEqual(queued.at(-1).slice(0, 2), ['DELETE', '/encounters/saved/46']);
    assert.equal(drafts.getDraft(d.id), undefined);
  });
});

describe('a saved encounter, resumed', () => {
  test('a completed ED encounter opens on the consolidated note, with earlier stages and MDM kept separately', () => {
    const stages=[{transcript:'First dictation',note:'Earlier stage.'},{transcript:'Second dictation',note:'Last stage.'}];
    const mdm={problemsAddressed:'Review',risk:'Example'};
    const partial={stage:2,stages,finalized:true,finalNote:'Full reviewed note.',mdm};
    const f=save.fromEncounter(enc({enc_type:'ed',status:'final',partial_data:JSON.stringify(partial),generated_note:'Full reviewed note.\n\nMedical Decision Making (2023 E/M):\nMore text.'}));
    assert.equal(f.note,'Full reviewed note.');
    assert.equal(f.details.ed.stages[1].note,'Last stage.');
    assert.deepEqual(f.details.ed.mdm,mdm);
    const d=drafts.newDraft('ed',undefined,f);
    const saved=save.saveBody(d);
    assert.equal(saved.status,'final');
    assert.equal(saved.generated_note.split('Medical Decision Making').length,2);
  });

  test('an older ED final with only the saved note and transcript is not turned into an empty draft', () => {
    const f=save.fromEncounter(enc({enc_type:'ed',status:'final',partial_data:'{}',generated_note:'Existing consolidated note.'}));
    assert.equal(f.note,'Existing consolidated note.');
    assert.equal(f.details.ed.finalized,true);
    const saved=save.saveBody(drafts.newDraft('ed',undefined,f));
    assert.equal(saved.status,'final');
    assert.equal(saved.transcript,'T');
    assert.equal(saved.generated_note,'Existing consolidated note.');
  });
  test('opening a saved record and leaving without edits does not post over the server copy', async () => {
    const f=save.fromEncounter(enc({enc_type:'ed',status:'final',partial_data:'{}',generated_note:'Existing consolidated note.'}));
    const d=drafts.newDraft('ed',undefined,f);
    await save.saveNow(d.id);
    assert.equal(posts().length,0);
    assert.equal(drafts.getDraft(d.id).version,2);
    drafts.updateDraft(d.id,{label:'New label'},{edit:true});
    reply=()=>({status:200,body:{success:true,id:70,version:3}});
    await save.saveNow(d.id);
    assert.equal(posts().length,1);
    assert.equal(drafts.getDraft(d.id).version,3);
  });
  const enc = (over) => ({ id: 70, label: 'Bed 4', status: 'active', version: 2, created_at: '2026-10-08T09:00:00Z', updated_at: '2026-10-08T09:30:00Z', transcript: 'T', generated_note: 'N', ...over });

  test('the website\'s SOAP Note: its type, age and gender', () => {
    const f = save.fromEncounter(enc({ enc_type: 'soap', partial_data: '{"age":"5 years","gender":"Female","type":"picu"}' }));
    assert.equal(f.type, 'soap');
    assert.equal(f.variant, 'picu');
    assert.deepEqual([f.patient.age, f.patient.gender], ['5 years', 'Female']);
    assert.equal(f.encounterId, 70);
    assert.equal(f.version, 2);
  });

  test('the website\'s own save (no partial_data at all) still opens, with its transcript and note', () => {
    const f = save.fromEncounter(enc({ enc_type: 'dictation', partial_data: '{}' }));
    assert.equal(f.type, 'dictation');
    assert.equal(f.variant, 'hpi');
    assert.equal(f.transcript, 'T');
    assert.equal(f.note, 'N');
  });

  test('round trip: what the app saves for each type is what it reads back', () => {
    const cases = [
      ['encounter', undefined, { patient: { age: '4 years', gender: 'Male', setting: 'inpatient', cc: '' } }],
      ['dictation', 'soap-picu', { patient: { age: '8 months', gender: 'Female', setting: 'ed', cc: '' } }],
      ['soap', 'subjective', { details: { soap: { instructions: 'Add return precautions' } } }],
    ];
    for (const [type, variant, init] of cases) {
      const d = drafts.newDraft(type, variant, { createdAt: at, transcript: 'T', note: 'N', ...init });
      const body = save.saveBody(drafts.getDraft(d.id));
      const back = save.fromEncounter(enc({ enc_type: body.enc_type, partial_data: JSON.stringify(body.partial_data), transcript: body.transcript, generated_note: body.generated_note }));
      assert.equal(back.type, type);
      assert.equal(back.variant, variant ? drafts.getDraft(d.id).variant : undefined);
      if (init.patient) assert.deepEqual(back.patient, { ...init.patient });
      if (init.details) assert.deepEqual(back.details, init.details);
    }
  });
});

describe('a save that takes its time', () => {
  const slowly = (ms) => {
    const real = global.fetch;
    global.fetch = async (...args) => { await new Promise((r) => setTimeout(r, ms)); return real(...args); };
    return () => { global.fetch = real; };
  };

  test('an edit is saved 2 seconds later, once — the save\'s own bookkeeping is not an edit', async () => {
    const restore = slowly(15);
    try {
      const d = drafts.newDraft('encounter', undefined, { createdAt: at });
      save.editDraft(d.id, { transcript: 'Typed on the page.' });
      await new Promise((r) => setTimeout(r, save.AUTOSAVE_MS + 300));
      assert.equal(posts().length, 1);
      const after = drafts.getDraft(d.id);
      assert.equal(after.dirty, false);
      assert.equal(after.saveState, 'saved');
      // Nothing more goes 2 seconds after that (it would otherwise go on every 2 seconds).
      await new Promise((r) => setTimeout(r, save.AUTOSAVE_MS + 300));
      assert.equal(posts().length, 1);
    } finally { restore(); }
  });

  for (const fails of [false, true]) {
    test(`manual save during autosave waits for the newer text (${fails ? "rejected" : "saved"})`, async () => {
      const restore = slowly(20);
      try {
        const d = drafts.newDraft('encounter', undefined, { createdAt: at, transcript: 'Draft.' });
        reply = (_path, body) => fails && body.transcript === 'Draft with updates.'
          ? { status: 500, body: { error: 'Could not save' } }
          : { status: 200, body: { success: true, id: 64, version: 1 } };
        const automatic = save.saveNow(d.id);
        save.editDraft(d.id, { transcript: 'Draft with updates.' });
        const manual = save.saveNow(d.id);
        const again = save.saveNow(d.id);
        await Promise.all([manual, again]);
        assert.equal(posts().length, 2);
        assert.equal(posts()[1].body.transcript, 'Draft with updates.');
        assert.equal(drafts.getDraft(d.id).saveState, fails ? 'error' : 'saved');
        assert.equal(drafts.getDraft(d.id).dirty, fails);
        await automatic;
      } finally { restore(); }
    });
  }

  test('an edit made while it is on its way goes in the next save', async () => {
    const restore = slowly(15);
    try {
      const d = drafts.newDraft('encounter', undefined, { createdAt: at, transcript: 'First words.' });
      const going = save.saveNow(d.id);
      drafts.updateDraft(d.id, { transcript: 'First words, and more.' }, { edit: true });
      await going;
      assert.equal(drafts.getDraft(d.id).dirty, true);
      await new Promise((r) => setTimeout(r, save.AUTOSAVE_MS + 300));
      assert.equal(posts().length, 2);
      assert.equal(posts()[1].body.transcript, 'First words, and more.');
      assert.equal(drafts.getDraft(d.id).dirty, false);
    } finally { restore(); }
  });
});

describe('deleting a note while its first save is on its way', () => {
  test('the save is let land, then the encounter it made is deleted on the server too', async () => {
    const real = global.fetch;
    global.fetch = async (...args) => { await new Promise((r) => setTimeout(r, 20)); return real(...args); };
    try {
      queued.length = 0;
      reply = () => ({ status: 200, body: { success: true, id: 64 } });
      const d = drafts.newDraft('encounter', undefined, { createdAt: at, transcript: 'Just arrived.' });
      const going = save.saveNow(d.id);
      await save.deleteEncounter(d.id);
      await going;
      assert.equal(posts().length, 1, 'the save that was on its way, and no other');
      assert.deepEqual(queued.map((q) => [q[0], q[1]]), [['DELETE', '/encounters/saved/64']]);
      assert.equal(drafts.getDraft(d.id), undefined);
      await new Promise((r) => setTimeout(r, save.AUTOSAVE_MS + 300));
      assert.equal(posts().length, 1, 'nothing saved it again afterwards');
    } finally { global.fetch = real; }
  });
});
