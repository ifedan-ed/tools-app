// The note is chosen before recording (src/lib/noteTypes.ts): each of the
// website's types records the right kind, each note goes to the endpoint the
// website uses for it with the field the server refuses it without, is saved
// under the type the website's tab of the same name loads, and the choice is
// kept for next time. A recording from before the eight types is still the
// note it always was.
require('./ts-hook.cjs');
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); } },
});

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});

// Every request the note makes, and the server's answer by path.
let sent = [];
const answers = {
  '/memories/context': { success: true, context: 'Prefers short notes.' },
  '/generate-hpi-encounter': { success: true, hpi: 'Visit HPI.', model: 'litellm/m1' },
  '/generate-hpi-dictation': { success: true, hpi: 'Dictated HPI.' },
  '/generate-soap': { success: true, soap: 'SOAP.' },
  '/sick-visit/note': { success: true, note: 'Sick visit note.' },
  '/well-visit/note': { success: true, note: 'Well visit note.' },
  '/ed-encounters/generate': { success: true, note: 'ED stage 1.', dontMiss: [{ point: 'Intussusception', why: 'Age and pain' }], model: 'm' },
};
global.fetch = async (url, opts = {}) => {
  const path = url.replace('https://example.test/api', '');
  sent.push({ path, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
  const reply = answers[path];
  return { ok: !!reply, status: reply ? 200 : 404, text: async () => JSON.stringify(reply || { error: 'Not found' }) };
};
const posted = () => sent.filter((c) => c.method === 'POST');

const notes = require('../src/lib/noteTypes.ts');
const input = (over = {}) => ({ type: 'encounter', transcript: '4 year old with ear pain', age: '', gender: '', setting: 'outpatient', cc: '', model: 'litellm/m1', ...over });

beforeEach(() => { sent = []; });

describe('the types', () => {
  test('only Hospital Course and Chart Review have nothing to record; the others record a visit or a dictation', () => {
    assert.deepEqual(notes.NOTE_TYPES.map((t) => [t.id, t.kind]), [
      ['encounter', 'encounter'], ['dictation', 'dictation'], ['ed', 'encounter'], ['hospital', null], ['chart', null],
      ['soap', 'dictation'], ['wellvisit', 'encounter'], ['sickvisit', 'encounter'],
    ]);
  });

  test('a recording from before the eight types keeps the note it was: the HPI by what was recorded, SOAP choices as SOAP Note', () => {
    assert.deepEqual(notes.fromLegacy('encounter'), { type: 'encounter' });
    assert.deepEqual(notes.fromLegacy('dictation'), { type: 'dictation', variant: 'hpi' });
    assert.deepEqual(notes.fromLegacy('dictation', 'soap'), { type: 'soap', variant: 'full' });
    assert.deepEqual(notes.fromLegacy('dictation', 'picu'), { type: 'soap', variant: 'picu' });
    assert.deepEqual(notes.fromLegacy('encounter', 'sickvisit'), { type: 'sickvisit' });
    for (const t of notes.TYPE_IDS) {
      const back = notes.fromLegacy(notes.noteType(t).kind || 'encounter', notes.toLegacy(t));
      if (t !== 'hospital' && t !== 'chart' && t !== 'dictation') assert.equal(back.type, t, t);
    }
  });

  test('the choice is kept on the phone for next time, with each type\'s own sub-choice and the last other type', () => {
    notes.setNoteChoice('soap', 'picu');
    notes.setNoteChoice('sickvisit');
    const kept = JSON.parse(stored.get('pa:noteTypeChoice'));
    assert.equal(kept.type, 'sickvisit');
    assert.equal(kept.variants.soap, 'picu');
    assert.equal(kept.previous, 'soap');
    notes.setNoteChoice('dictation', 'soap-full');
    assert.equal(notes.getNoteChoice().variants.dictation, 'soap-full');
    assert.equal(notes.getNoteChoice().variants.soap, 'picu');
  });

  test('the model is kept per type', () => {
    notes.setTypeModel('soap', 'litellm/m2');
    assert.equal(notes.typeModel('soap'), 'litellm/m2');
    assert.equal(notes.typeModel('encounter'), '');
    assert.equal(JSON.parse(stored.get('pa:noteModels')).soap, 'litellm/m2');
  });
});

describe('what a note needs before it is written', () => {
  test('Sick Visit and ED need the chief complaint, Well Visit the age, the rest nothing more', () => {
    assert.match(notes.missing('sickvisit', { age: '', cc: '' }), /chief complaint/);
    assert.match(notes.missing('ed', { age: '', cc: '  ' }), /chief complaint/);
    assert.match(notes.missing('wellvisit', { age: '', cc: '' }), /age/);
    assert.equal(notes.missing('sickvisit', { age: '', cc: 'ear pain' }), '');
    assert.equal(notes.missing('wellvisit', { age: '4 years', cc: '' }), '');
    for (const t of ['encounter', 'dictation', 'soap', 'hospital', 'chart']) assert.equal(notes.missing(t, { age: '', cc: '' }), '');
  });
});

describe('each note goes to its own endpoint and is saved under its own type', () => {
  test('Encounter HPI: the visit prompt, with the setting, the model and the style memories', async () => {
    const out = await notes.writeNote(input({ age: ' 4 years ', gender: 'Female', setting: 'ed' }));
    assert.deepEqual(posted()[0], { path: '/generate-hpi-encounter', method: 'POST',
      body: { transcript: '4 year old with ear pain', patientAge: '4 years', patientGender: 'Female', setting: 'ed', physicianMemories: 'Prefers short notes.', model: 'litellm/m1' } });
    assert.equal(out.note, 'Visit HPI.');
    assert.equal(out.encType, 'encounter');
    assert.equal(out.model, 'litellm/m1');
    assert.deepEqual(out.partialData, { age: '4 years', gender: 'Female', setting: 'ed' });
  });

  test('Dictation HPI: the dictation prompt for HPI Only; /generate-soap for its SOAP outputs, saved as a dictation', async () => {
    const hpi = await notes.writeNote(input({ type: 'dictation', variant: 'hpi' }));
    assert.equal(posted()[0].path, '/generate-hpi-dictation');
    assert.equal(posted()[0].body.setting, 'outpatient');
    assert.equal(hpi.encType, 'dictation');
    for (const [variant, type] of [['soap-full', 'full'], ['soap-subjective', 'subjective'], ['soap-picu', 'picu']]) {
      sent = [];
      const out = await notes.writeNote(input({ type: 'dictation', variant }));
      const req = posted().find((c) => c.path === '/generate-soap');
      assert.equal(req.body.type, type);
      assert.ok(!('additionalInstructions' in req.body), 'the Dictation tab sends no instructions');
      assert.equal(out.encType, 'dictation');
      assert.equal(out.partialData.outputType, variant);
    }
  });

  test('SOAP Note: /generate-soap with its type and Instructions, saved as "soap" with its type in partial_data', async () => {
    for (const [variant, type] of [['full', 'full'], ['subjective', 'subjective'], ['picu', 'picu']]) {
      sent = [];
      const out = await notes.writeNote(input({ type: 'soap', variant, instructions: 'Add return precautions', gender: 'Male' }));
      const req = posted().find((c) => c.path === '/generate-soap');
      assert.deepEqual(req.body, {
        transcript: '4 year old with ear pain', patientAge: '', patientGender: 'Male', type,
        additionalInstructions: 'Add return precautions', physicianMemories: 'Prefers short notes.', model: 'litellm/m1',
      });
      assert.equal(out.encType, 'soap');
      assert.equal(out.partialData.type, type);
    }
  });

  test('no memories feature: none are asked for, and the request says so', async () => {
    await notes.writeNote(input({ memories: false }));
    assert.equal(sent.filter((c) => c.path === '/memories/context').length, 0);
    assert.equal(posted()[0].body.physicianMemories, null);
  });

  test('a Sick Visit: /sick-visit/note with the chief complaint, the transcript and the model', async () => {
    const out = await notes.writeNote(input({ type: 'sickvisit', cc: ' ear pain ', age: '4 years', gender: 'Non-binary/Other' }));
    const req = posted().find((c) => c.path === '/sick-visit/note');
    assert.equal(req.body.chiefComplaint, 'ear pain');
    assert.equal(req.body.transcript, '4 year old with ear pain');
    assert.equal(req.body.patientGender, 'Non-binary/Other');
    assert.equal(req.body.model, 'litellm/m1');
    assert.equal(req.body.physicianMemories, 'Prefers short notes.');
    assert.equal(req.body.ros, null);
    assert.equal(out.encType, 'sickvisit');
  });

  test('a Well Visit: /well-visit/note with the age and the transcript, the full note', async () => {
    const out = await notes.writeNote(input({ type: 'wellvisit', age: '4 years' }));
    const req = posted().find((c) => c.path === '/well-visit/note');
    assert.equal(req.body.patientAge, '4 years');
    assert.equal(req.body.noteStyle, 'full');
    assert.equal(req.body.model, 'litellm/m1');
    assert.equal(out.encType, 'wellvisit');
  });

  test('an ED encounter: stage 1 of /ed-encounters/generate, saved as a draft with its stages', async () => {
    const out = await notes.writeNote(input({ type: 'ed', cc: 'abdominal pain', age: '2 years' }));
    const req = posted().find((c) => c.path === '/ed-encounters/generate');
    assert.equal(req.body.stage, 1);
    assert.equal(req.body.chiefComplaint, 'abdominal pain');
    assert.equal(req.body.model, 'litellm/m1');
    assert.ok(!('previousNote' in req.body));
    assert.equal(out.encType, 'ed');
    assert.equal(out.status, 'draft');
    assert.equal(out.partialData.finalized, false);
    assert.deepEqual(out.partialData.stages[0].dontMiss, [{ point: 'Intussusception', why: 'Age and pain' }]);
  });

  test('a note that comes back empty is an error, not an empty note saved', async () => {
    const before = answers['/sick-visit/note'];
    answers['/sick-visit/note'] = { success: false, error: 'Chief complaint is required' };
    await assert.rejects(notes.writeNote(input({ type: 'sickvisit', cc: 'x' })), /Chief complaint is required/);
    answers['/sick-visit/note'] = before;
  });
});
