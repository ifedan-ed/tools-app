// The five note types ported onto the Scribe page write and save what the
// website's tabs do (src/lib/scribe/write.ts writeFor, save.ts):
// - each request is the notekit builder's, which tests/notekit-parity,
//   ed-visit-parity and well-visit-parity hold to the website's own scripts —
//   here, that the page's state reaches it, with the model and memories;
// - ED goes stage by stage (previousNote from the stage before), Add more
//   only after the stage is written, Save & Done consolidates and locks;
// - partial_data round-trips for every type, and an ED encounter the app
//   saved loads into the website's own ED tab with its stages, final note
//   and MDM.
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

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
stub(path.join(__dirname, '../src/lib/outbox.ts'), { send: async () => {} });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'token', () => {});
let sent = [];
const answer = {
  '/memories/context': { success: true, context: 'Memories.' },
  '/sick-visit/note': { success: true, note: 'Sick note.', model: 'm' },
  '/well-visit/note': { success: true, note: 'Well note.' },
  '/ed-encounters/generate': { success: true, note: 'Stage note.', dontMiss: [{ point: 'P' }], model: 'm' },
  '/ed-encounters/finalize': { success: true, finalNote: 'Final note.', mdm: { problemsAddressed: 'Moderate', problemsNarrative: 'n', dataReviewed: 'Limited', dataNarrative: 'd', risk: 'Moderate', riskNarrative: 'r', suggestedLevel: '99284', levelRationale: 'why' } },
  '/generate-hospital-course': { success: true, hospitalCourse: 'The course.', format: 'prose' },
  '/generate-chart-review': { success: true, review: 'The review.' },
  '/encounters/saved': { success: true, id: 5 },
};
global.fetch = async (url, opts = {}) => {
  const p = url.replace('https://example.test/api', '');
  sent.push({ path: p, body: opts.body ? JSON.parse(opts.body) : null });
  return { ok: true, status: 200, text: async () => JSON.stringify(answer[p] || { success: true }) };
};
const last = (p) => sent.filter((c) => c.path === p).at(-1).body;

const drafts = require('../src/lib/scribe/drafts.ts');
const details = require('../src/lib/scribe/details.ts');
const write = require('../src/lib/scribe/write.ts');
const save = require('../src/lib/scribe/save.ts');
const sickVisit = require('../src/lib/notekit/sickVisit.ts');
const wellVisit = require('../src/lib/notekit/wellVisit.ts');
const hospitalCourse = require('../src/lib/notekit/hospitalCourse.ts');
const chartReview = require('../src/lib/notekit/chartReview.ts');
const systems = require('../src/lib/notekit/systems.ts');
const patient = (over) => ({ age: '5 years', gender: 'Female', setting: 'outpatient', cc: 'fever and ear pain', ...over });

describe('each type\'s request carries the page\'s state, the model and the memories', () => {
  test('Sick Visit: the chief complaint, transcript, ROS, exam and diagnoses', async () => {
    const inferred = systems.inferSystems('fever and ear pain');
    const sick = { ros: inferred.ros, rosData: { constitutional_status: 'wnl', ent_status: 'abnormal', ent_note: 'ear pain' }, pe: inferred.pe, peData: { ears_status: 'abnormal', ears_note: 'TM bulging' }, dx: [{ code: 'H66.90', name: 'Otitis media, NOS' }] };
    const d = drafts.newDraft('sickvisit', undefined, { transcript: 'Fever for 2 days.', patient: patient(), details: { sick } });
    await write.writeDraft(d.id, { model: 'litellm/x' });
    assert.deepEqual(last('/sick-visit/note'), sickVisit.sickVisitBody({ age: '5 years', gender: 'Female', cc: 'fever and ear pain', transcript: 'Fever for 2 days.', ...sick }, 'Memories.', 'litellm/x'));
    assert.equal(drafts.getDraft(d.id).note, 'Sick note.');
  });

  test('Well Visit: vitals, screenings, vaccines, SSHADESS, ROS, exam, diagnoses and the note style', async () => {
    const well = { noteStyle: 'short', vitals: 'HR 80', screenings: 'Vision ok', vaccines: 'Tdap #1', shadessAssessment: 'No concerns', milestones: 'not sent', visitId: '12y' };
    const d = drafts.newDraft('wellvisit', undefined, { transcript: 'Well.', patient: patient({ age: '12 years', gender: 'Male' }), details: { well } });
    await write.writeDraft(d.id, { model: 'litellm/x' });
    const w = details.wellOf(drafts.getDraft(d.id));
    assert.deepEqual(last('/well-visit/note'), wellVisit.wellVisitBody({ age: '12 years', gender: 'Male', transcript: 'Well.', ...w }, 'Memories.', 'litellm/x'));
    assert.ok(!JSON.stringify(last('/well-visit/note')).includes('not sent'), 'the Milestones carry-over is never sent, as on the website');
  });

  test('Hospital Course and Chart Review: their documents, as the website sends them', async () => {
    const hospital = { setting: 'picu', los: '4', format: 'dayByDay', instructions: 'Focus on airway', ed: { date: '2026-10-01', content: 'ED note', labs: 'WBC 15' }, hp: { date: '2026-10-01', content: 'H&P' }, notes: [{ date: '2026-10-02', type: 'consult', content: 'Consult' }], labs: [{ date: '2026-10-02', values: 'Na 138' }] };
    const h = drafts.newDraft('hospital', undefined, { patient: patient({ pmh: 'asthma' }), details: { hospital } });
    assert.equal(write.needOf(drafts.getDraft(h.id)), '');
    await write.writeDraft(h.id, { model: 'litellm/x' });
    assert.deepEqual(last('/generate-hospital-course'), hospitalCourse.hospitalCourseBody({ ...hospital, age: '5 years', gender: 'Female', pmh: 'asthma' }, 'Memories.', 'litellm/x'));
    assert.equal(drafts.getDraft(h.id).note, 'The course.');
    assert.equal(drafts.getDraft(h.id).details.hospital.formatUsed, 'prose');
    const chart = { type: 'subspecialty', instructions: 'Thyroid', visits: [{ date: '2026-09-01', type: 'subspecialty', specialist: 'Dr A', specialty: 'Endocrinology', content: 'TSH high', labs: 'TSH 9' }], labs: [{ date: '', values: '' }] };
    const c = drafts.newDraft('chart', undefined, { patient: patient({ pmh: 'hypothyroidism' }), details: { chart } });
    await write.writeDraft(c.id, { model: 'litellm/x' });
    assert.deepEqual(last('/generate-chart-review'), chartReview.chartReviewBody({ ...chart, age: '5 years', gender: 'Female', pmh: 'hypothyroidism' }, 'litellm/x'));
    // Nothing to write from: refused, and said why.
    const empty = drafts.newDraft('chart');
    assert.match(write.needOf(drafts.getDraft(empty.id)), /at least one visit/);
    assert.equal(await write.writeDraft(empty.id), 'refused');
  });
});

describe('ED: stage by stage, then Save & Done', () => {
  test('an unwritten second dictation stays open until it has a stage note', async () => {
    const d = drafts.newDraft('ed', undefined, { transcript: 'Original words.', patient: patient() });
    await write.writeDraft(d.id);
    assert.ok(write.addStage(d.id));
    drafts.updateDraft(d.id,{transcript:'More findings.'});
    sent=[];
    await assert.rejects(write.finalizeDraft(d.id),/stage 2/i);
    assert.equal(sent.filter(s=>s.path==='/ed-encounters/finalize').length,0);
    assert.equal(drafts.getDraft(d.id).transcript,'More findings.');
    assert.ok(!details.edOf(drafts.getDraft(d.id)).finalized);
  });
  test('edited words cannot be discarded by Add more or left out of the signed-off note',async()=>{
    const d=drafts.newDraft('ed',undefined,{transcript:'Initial.',patient:patient()});
    await write.writeDraft(d.id);
    drafts.updateDraft(d.id,{transcript:'Initial. Later update.'});
    assert.equal(write.addStage(d.id),false);
    assert.equal(drafts.getDraft(d.id).transcript,'Initial. Later update.');
    await assert.rejects(write.finalizeDraft(d.id),/stage 1/i);
    await write.writeDraft(d.id);
    await write.finalizeDraft(d.id);
    assert.equal(last('/ed-encounters/finalize').stages[0].transcript,'Initial. Later update.');
  });
  test('a rejected final save reports the failure and keeps the final text for a direct retry',async t=>{
    const d=drafts.newDraft('ed',undefined,{transcript:'Initial.',patient:patient()});
    await write.writeDraft(d.id);
    const f=global.fetch;
    t.after(()=>{global.fetch=f;});
    global.fetch=async (url, opts)=>url.endsWith('/encounters/saved')?
      {ok:false,status:500,text:async()=>JSON.stringify({error:'Save failed'})}:f(url,opts);
    sent=[];
    await assert.rejects(write.finalizeDraft(d.id),/save|retry/i);
    const current=drafts.getDraft(d.id);
    assert.equal(current.note,'Final note.');
    assert.equal(current.saveState,'error');
    assert.equal(current.status,'final');
    global.fetch=f;
    await save.saveNow(d.id);
    assert.equal(drafts.getDraft(d.id).saveState,'saved');
    assert.equal(last('/encounters/saved').status,'final');
    assert.equal(sent.filter(s=>s.path==='/ed-encounters/finalize').length,1);
  });
  test('an edit arriving during consolidation cannot be marked as part of the final result',async t=>{
    const d=drafts.newDraft('ed',undefined,{transcript:'Original.',patient:patient()});
    await write.writeDraft(d.id);
    const f=global.fetch;
    t.after(()=>{global.fetch=f;});
    global.fetch=async(url,opts)=>{
      if(url.endsWith('/ed-encounters/finalize')) drafts.updateDraft(d.id, {transcript:'Additional findings.'},{edit:true});
      return f(url,opts);
    };
    await assert.rejects(write.finalizeDraft(d.id),/changed|review/i);
    assert.ok(!details.edOf(drafts.getDraft(d.id)).finalized);
    assert.equal(drafts.getDraft(d.id).transcript,'Additional findings.');
  });
  test('two stages (previousNote from the first), Add more only after a stage is written, then finalized and locked', async () => {
    const d = drafts.newDraft('ed', undefined, { transcript: 'Stage one words.', patient: patient({ cc: 'abdominal pain', gender: 'Non-binary/Other' }) });
    assert.equal(write.addStage(d.id), false, 'nothing written yet');
    sent = [];
    await write.writeDraft(d.id, { model: 'litellm/x' });
    let body = last('/ed-encounters/generate');
    assert.equal(body.stage, 1);
    assert.equal(body.patientGender, 'Non-binary/Other');
    assert.ok(!('previousNote' in body));
    assert.equal(details.edOf(drafts.getDraft(d.id)).stages.length, 1);
    assert.equal(write.addStage(d.id), true);
    assert.equal(drafts.getDraft(d.id).transcript, '', 'the transcript box is the next stage\'s');
    assert.equal(details.edOf(drafts.getDraft(d.id)).stage, 2);
    drafts.updateDraft(d.id, { transcript: 'Stage two words.' });
    await write.writeDraft(d.id, { model: 'litellm/x' });
    body = last('/ed-encounters/generate');
    assert.equal(body.stage, 2);
    assert.equal(body.previousNote, 'Stage note.');
    assert.equal(body.transcript, 'Stage two words.');
    // Editing the note edits the latest stage with it.
    drafts.updateDraft(d.id, (cur) => write.withNote(cur, 'Stage two, edited.'));
    assert.equal(details.edOf(drafts.getDraft(d.id)).stages[1].note, 'Stage two, edited.');
    await write.finalizeDraft(d.id, 'litellm/x');
    const fin = last('/ed-encounters/finalize');
    assert.deepEqual(fin.stages, [{ transcript: 'Stage one words.', note: 'Stage note.' }, { transcript: 'Stage two words.', note: 'Stage two, edited.' }]);
    const done = drafts.getDraft(d.id);
    assert.equal(done.note, 'Final note.');
    assert.equal(done.status, 'final');
    assert.equal(details.edOf(done).finalized, true);
    assert.equal(write.needOf(done), 'This encounter is finalized');
    assert.equal(write.addStage(d.id), false);
    // Saved as the website's ED tab saves a finalized encounter.
    const saved = save.saveBody(done);
    assert.equal(saved.status, 'final');
    assert.match(saved.generated_note, /^Final note\.\n\nMedical Decision Making \(2023 E\/M\):/);
    assert.match(saved.transcript, /^--- Stage 1 ---\nStage one words\./);
    assert.equal(saved.partial_data.finalized, true);
    assert.equal(saved.partial_data.stages.length, 2);
  });
});

describe('partial_data round-trips, so each side resumes the other\'s', () => {
  const back = (d) => save.fromEncounter({ id: 9, label: 'L', enc_type: d.type, status: save.saveBody(d).status || 'active', version: 1, created_at: '2026-10-09T08:00:00Z', updated_at: '2026-10-09T08:00:00Z',
    transcript: save.saveBody(d).transcript, generated_note: save.saveBody(d).generated_note, partial_data: JSON.stringify(save.saveBody(d).partial_data) });

  test('every type comes back with its own state', () => {
    const cases = {
      sickvisit: { details: { sick: { ros: [], rosData: { a: 'wnl' }, pe: [], peData: {}, dx: [{ code: 'R50.9', name: 'Fever' }] } } },
      wellvisit: { details: { well: { ...details.wellOf({ details: {} }), vitals: 'HR 80', visitId: '12y' }, shadess: { age: '14 years', gender: 'Female', transcript: 'talked', assessment: 'A' } } },
      hospital: { patient: patient({ pmh: 'asthma' }), details: { hospital: { ...details.hospitalDetails({ details: {} }), los: '3' } } },
      chart: { patient: patient({ pmh: 'vitiligo' }), details: { chart: { ...details.chartDetails({ details: {} }), instructions: 'Focus' } } },
      ed: { transcript: 'next stage words', details: { ed: { stage: 2, stages: [{ transcript: 't1', note: 'n1', dontMiss: [], model: '', generatedAt: '' }], finalized: false, finalNote: null, mdm: null } } },
    };
    for (const [type, init] of Object.entries(cases)) {
      const d = drafts.newDraft(type, undefined, { patient: patient(), note: 'N', ...init });
      const f = back(drafts.getDraft(d.id));
      assert.equal(f.type, type);
      if (type === 'ed') {
        assert.deepEqual(f.details.ed.stages, init.details.ed.stages);
        assert.equal(f.details.ed.stage, 2);
        assert.equal(f.transcript, 'next stage words', 'the stage being recorded comes back too');
      } else {
        for (const [k, v] of Object.entries(init.details)) assert.deepEqual(f.details[k], v, `${type} ${k}`);
      }
      if (init.patient?.pmh) assert.equal(f.patient.pmh, init.patient.pmh);
    }
  });

  test('an ED encounter saved by the app opens in the website\'s own ED tab with its stages, final note and MDM', async () => {
    const root = path.join(__dirname, '..', '..');
    const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
    const dom = new JSDOM(`<section id="ed-tab">${read('public/components/ed-encounter.html')}</section>`, { url: 'https://example.test', runScripts: 'outside-only' });
    const w = dom.window;
    Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, set(v) { this.textContent = v; }, configurable: true });
    w.HTMLElement.prototype.scrollIntoView = () => {}; // jsdom has no layout to scroll
    const noop = () => {};
    const context = {
      window: w, document: w.document, console: { log: noop, warn: noop, error: noop }, crypto: globalThis.crypto, setTimeout, clearTimeout,
      CustomEvent: w.CustomEvent, MouseEvent: w.MouseEvent, Event: w.Event, showToast: noop, showBusy: noop, hideBusy: noop,
      getAuthHeaders: () => ({}), getSelectedModel: () => '', getUserMemoryContext: async () => '', setOutputText: noop, showNoteChecks: noop,
      attachPatientEducation: noop, storeSourceContext: noop, createTimer: () => ({ start: noop, stop: () => 0, resume: noop }), createSpeechRecognition: () => null,
      AudioRecorder: function AudioRecorder() {}, transcribeAudio: async () => ({}), fetch: async () => ({ ok: true, json: async () => ({ success: true }) }),
    };
    w.AccountBoundary = { active: () => true, capture: () => 'o', valid: () => true, storageKey: (k) => k };
    for (const [k,v] of Object.entries(context)) if (!(k in w)) w[k] = v;
    // Load through the real popover, including registration in the order used by index.html.
    w.Function('"use strict";\n'+read('public/js/ed-encounters.js'))();
    w.eval(read('public/js/encounters.js'));
    w.document.dispatchEvent(new w.CustomEvent('tabChanged', { detail: { tab: 'ed' } }));
    const d = drafts.newDraft('ed', undefined, { patient: patient(), details: { ed: {
      stage: 2, stages: [{ transcript: 't1', note: 'Stage one note', dontMiss: [{ point: 'Appendicitis' }], model: 'm', generatedAt: '' }, { transcript: 't2', note: 'Stage two note', dontMiss: [], model: 'm', generatedAt: '' }],
      finalized: true, finalNote: 'The final note', mdm: { ...answer['/ed-encounters/finalize'].mdm },
    } }, note: 'The final note', status: 'final' });
    const body = save.saveBody(drafts.getDraft(d.id));
    const saved = { id:82, version:3, enc_type:'ed', label: 'Bed 2', transcript: body.transcript, generated_note: body.generated_note, partial_data: JSON.stringify(body.partial_data) };
    w.fetch = async path=>({ok:true,status:200,json:async()=>path.endsWith('/82')?{success:true,encounter:saved}:{success:true,encounters:[saved]}});
    w.document.getElementById('btn-ed-load').click();
    await new Promise(resolve=>setImmediate(resolve));
    w.document.querySelector('.enc-pop-item[data-id="82"]').click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(w._savedEncId_ed, 82);
    const text = w.document.body.textContent;
    assert.match(text, /Stage one note/);
    assert.match(text, /Stage two note/);
    assert.match(text, /The final note/);
    assert.equal(w.document.getElementById('ed-mdm-level-tag').textContent, '99284');
    assert.equal(w.document.getElementById('ed-label').value, 'Bed 2');
    w.close();
  });
});
