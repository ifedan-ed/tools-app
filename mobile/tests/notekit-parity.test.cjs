// The native note pages ask the server for exactly what the website's do.
//
// The website's own page scripts (public/js/shadess.js, sickVisit.js) run
// here in jsdom with its own component markup: a page is filled in and
// Generate pressed, and the request it sends is compared with the one the
// app's builder (src/lib/notekit) makes from the same patient. The website's
// lists and helpers are also compared with the app's directly.
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A website note page in jsdom: its markup, its scripts, and the requests it sends. */
function websitePage(tab, component, scripts) {
  const dom = new JSDOM(`<section id="${tab}-tab">${read(`public/components/${component}`)}</section>`, { url: 'https://example.test', runScripts: 'outside-only' });
  const window = dom.window;
  // jsdom has no layout, so no innerText; the pages read it as their text.
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    get() { return this.textContent; }, set(v) { this.textContent = v; }, configurable: true,
  });
  const sent = [];
  const sources = {};
  const noop = () => {};
  const context = {
    window, document: window.document, console: { log: noop, warn: noop, error: noop },
    setTimeout, clearTimeout, CustomEvent: window.CustomEvent, MouseEvent: window.MouseEvent, Event: window.Event,
    showToast: noop, showBusy: noop, hideBusy: noop, showLoading: noop, hideLoading: noop,
    getAuthHeaders: () => ({ 'Content-Type': 'application/json' }), getSelectedModel: () => 'litellm/test-model',
    getUserMemoryContext: async () => 'The physician prefers short notes.',
    setOutputText: noop, showNoteChecks: noop, attachPatientEducation: noop,
    storeSourceContext: (id, text) => { sources[id] = text; },
    suggestBillingCodes: noop, suggestDontMiss: noop, refineDocument: noop, shortenDocument: noop,
    createTimer: () => ({ start: noop, stop: () => 0, resume: noop }), createSpeechRecognition: () => null,
    AudioRecorder: function AudioRecorder() { this.start = async () => {}; this.stop = async () => null; }, transcribeAudio: async () => ({}),
    registerEncounterLoadHandler: noop, saveEncounter: noop,
    fetch: async (url, opts = {}) => {
      sent.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
      return { ok: true, status: 200, json: async () => ({ success: true, note: 'Note.' }) };
    },
  };
  window.registerEncounterLoadHandler = noop;
  vm.createContext(context);
  for (const file of scripts) vm.runInContext(read(`public/js/${file}`), context, { filename: file });
  window.document.dispatchEvent(new window.CustomEvent('tabChanged', { detail: { tab } }));
  return { context, window, document: window.document, sent, sources };
}

const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));
const type = (el, value) => { el.value = value; el.dispatchEvent(new el.ownerDocument.defaultView.Event('input', { bubbles: true })); };

describe('sick visit', () => {
  const sys = require('../src/lib/notekit/systems.ts');
  const dx = require('../src/lib/notekit/dx.ts');
  const sick = require('../src/lib/notekit/sickVisit.ts');

  test('the same systems, diagnoses and chief-complaint rules', () => {
    const site = websitePage('sickvisit', 'sickvisit.html', ['shadess.js', 'sickVisit.js']);
    assert.deepEqual(plain(sys.ROS_SYSTEMS), plain(site.context.ROS_SYSTEMS));
    assert.deepEqual(plain(sys.PE_SYSTEMS), plain(site.context.PE_SYSTEMS));
    assert.deepEqual(plain(dx.COMMON_DX), plain(site.window.COMMON_DX));
    assert.deepEqual(sys.DEFAULT_ROS, plain(site.context.DEFAULT_ROS));
    assert.deepEqual(sys.DEFAULT_PE, plain(site.context.DEFAULT_PE));
    const complaints = ['', 'fever', 'ear pain', 'fever and ear pain', 'cough and wheeze', 'vomiting, diarrhea', 'rash after amoxicillin', 'headache',
      'dysuria', 'knee pain after fall', 'anxiety at school', 'sore throat', 'FEVER', 'well', 'back pain and fever and cough', 'belly ache'];
    for (const cc of complaints) {
      const a = sys.inferSystems(cc);
      const b = site.context.inferSystems(cc);
      assert.deepEqual(a.ros.map((s) => s.key), plain(b.ros).map((s) => s.key), `ROS for "${cc}"`);
      assert.deepEqual(a.pe.map((s) => s.key), plain(b.pe).map((s) => s.key), `PE for "${cc}"`);
    }
  });

  test('ROS, PE and diagnoses are written out as the website writes them', () => {
    const site = websitePage('sickvisit', 'sickvisit.html', ['shadess.js', 'sickVisit.js']);
    const systems = sys.ROS_SYSTEMS.slice(0, 6);
    const data = { constitutional_status: 'wnl', eyes_status: 'abnormal', eyes_note: 'left eye red', ent_status: 'notrev', cardiovascular_status: 'abnormal', respiratory_status: '' };
    assert.equal(sys.formatForAI(systems, data, 'Review of Systems'), site.window.formatRosForAI(systems, data, 'Review of Systems'));
    assert.equal(sys.formatForAI(systems, {}, 'Review of Systems'), site.window.formatRosForAI(systems, {}, 'Review of Systems'));
    const list = [{ code: 'H66.90', name: 'Otitis media, NOS' }, { code: '', name: 'Teething' }];
    assert.equal(dx.formatDxForAI(list), site.window.formatDxForAI(list, null));
    assert.equal(dx.formatDxForAI([]), site.window.formatDxForAI([], null));
  });

  test('Generate sends the website\'s request for the same patient', async () => {
    const site = websitePage('sickvisit', 'sickvisit.html', ['shadess.js', 'sickVisit.js']);
    const d = site.document;
    const select = d.getElementById('sick-model-select');
    select.innerHTML = '<option value="litellm/test-model">Test model</option>';
    select.value = 'litellm/test-model';
    d.getElementById('sick-age').value = '5 years';
    d.getElementById('sick-gender').value = 'Female';
    d.getElementById('sick-cc').value = 'fever and ear pain';
    click(d.getElementById('btn-sick-infer'));
    const row = (box, key, status) => d.querySelector(`#${box} .ros-status-btn[data-sys="${key}"][data-status="${status}"]`);
    click(row('sick-ros-container', 'constitutional', 'wnl'));
    click(row('sick-ros-container', 'ent', 'abnormal'));
    type(d.querySelector('#sick-ros-container .ros-note-input[data-sys="ent"]'), 'ear pain since yesterday');
    click(row('sick-pe-container', 'general', 'wnl'));
    click(row('sick-pe-container', 'ears', 'abnormal'));
    type(d.querySelector('#sick-pe-container .ros-note-input[data-sys="ears"]'), 'left TM bulging, erythematous');
    click(row('sick-pe-container', 'abdomen', 'notrev'));
    click(d.querySelector('.dx-chip[data-code="H66.90"]'));
    click(d.querySelector('.dx-chip[data-code="R50.9"]'));
    d.getElementById('sick-transcript').textContent = 'Fever to 39 for two days, pulling at the left ear.';
    click(d.getElementById('btn-sick-generate'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/sick-visit/note');
    assert.ok(request, 'the website sent its note request');

    const inferred = sys.inferSystems('fever and ear pain');
    const app = sick.sickVisitBody({
      age: '5 years', gender: 'Female', cc: 'fever and ear pain', transcript: 'Fever to 39 for two days, pulling at the left ear.',
      ros: inferred.ros, rosData: { constitutional_status: 'wnl', ent_status: 'abnormal', ent_note: 'ear pain since yesterday' },
      pe: inferred.pe, peData: { general_status: 'wnl', ears_status: 'abnormal', ears_note: 'left TM bulging, erythematous', abdomen_status: 'notrev' },
      dx: [dx.COMMON_DX.find((x) => x.code === 'H66.90'), dx.COMMON_DX.find((x) => x.code === 'R50.9')],
    }, 'The physician prefers short notes.', 'litellm/test-model');
    assert.deepEqual(app, request.body);
  });

  test('an empty page sends nulls where the website does', async () => {
    const site = websitePage('sickvisit', 'sickvisit.html', ['shadess.js', 'sickVisit.js']);
    const d = site.document;
    d.getElementById('sick-cc').value = 'cough';
    click(d.getElementById('btn-sick-generate'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/sick-visit/note');
    const app = sick.sickVisitBody({ age: '', gender: '', cc: 'cough', transcript: '', ros: sys.defaultRos(), rosData: {}, pe: sys.defaultPe(), peData: {}, dx: [] },
      'The physician prefers short notes.', '');
    assert.deepEqual(app, request.body);
  });
});

describe('hospital course', () => {
  const hc = require('../src/lib/notekit/hospitalCourse.ts');

  test('the same units, formats and note types', () => {
    const site = websitePage('hospital', 'hospital.html', ['hospitalCourse.js']);
    const options = (id) => [...site.document.querySelectorAll(`#${id} option`)].map((o) => [o.value, o.textContent]);
    assert.deepEqual(hc.SETTINGS, options('hc-setting'));
    assert.deepEqual(hc.FORMATS, options('hc-format'));
    const types = [...site.document.querySelectorAll('.note-card .note-type option')].map((o) => [o.value, o.textContent]);
    assert.deepEqual(hc.NOTE_TYPES, types);
  });

  test('Generate sends the website\'s request for the same stay', async () => {
    const site = websitePage('hospital', 'hospital.html', ['hospitalCourse.js']);
    const d = site.document;
    const val = (id, v) => { d.getElementById(id).value = v; };
    val('hc-age', '3 years'); val('hc-gender', 'Male'); val('hc-pmh', 'asthma'); val('hc-setting', 'picu'); val('hc-los', '4');
    val('hc-format', 'dayByDay'); val('hc-instructions', 'Focus on the respiratory course');
    val('hc-ed-date', '2026-09-30'); val('hc-ed-labs', 'WBC 15'); d.getElementById('hc-ed-content').textContent = 'Wheezing, hypoxic to 88%.';
    val('hc-hp-date', '2026-09-30'); d.getElementById('hc-hp-content').textContent = '3yo with status asthmaticus.';
    const first = d.querySelector('#hc-notes-container .note-card');
    first.querySelector('.note-date').value = '2026-10-01';
    first.querySelector('.note-type').value = 'progress-resident';
    first.querySelector('.note-content').textContent = 'Weaned to 2L.';
    click(d.getElementById('hc-add-note'));
    const second = d.querySelectorAll('#hc-notes-container .note-card')[1];
    second.querySelector('.note-date').value = '2026-10-02';
    second.querySelector('.note-content').textContent = '  Off oxygen.  ';
    click(d.getElementById('hc-add-note'));
    d.querySelector('#hc-labs-container .lab-entry .lab-date').value = '2026-09-30';
    d.querySelector('#hc-labs-container .lab-entry .lab-values').value = 'VBG 7.31/52';
    click(d.getElementById('hc-add-lab'));
    const lab2 = d.querySelectorAll('#hc-labs-container .lab-entry')[1];
    lab2.querySelector('.lab-values').value = 'CXR clear';
    click(d.getElementById('hc-generate-btn'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/generate-hospital-course');
    assert.ok(request, 'the website sent its request');

    const app = hc.hospitalCourseBody({
      age: '3 years', gender: 'Male', pmh: 'asthma', setting: 'picu', los: '4', format: 'dayByDay', instructions: 'Focus on the respiratory course',
      ed: { date: '2026-09-30', content: 'Wheezing, hypoxic to 88%.', labs: 'WBC 15' }, hp: { date: '2026-09-30', content: '3yo with status asthmaticus.' },
      notes: [{ date: '2026-10-01', type: 'progress-resident', content: 'Weaned to 2L.' }, { date: '2026-10-02', type: 'progress-attending', content: '  Off oxygen.  ' },
        { date: '', type: 'progress-attending', content: '' }],
      labs: [{ date: '2026-09-30', values: 'VBG 7.31/52' }, { date: '', values: 'CXR clear' }],
    }, 'The physician prefers short notes.', 'litellm/test-model');
    assert.deepEqual(app, request.body);
    // What Modify is given to check the course against.
    assert.equal(hc.hospitalCourseSource({
      age: '', gender: '', pmh: '', setting: 'picu', los: '', format: 'auto', instructions: '',
      ed: { date: '2026-09-30', content: 'Wheezing, hypoxic to 88%.', labs: 'WBC 15' }, hp: { date: '2026-09-30', content: '3yo with status asthmaticus.' },
      notes: [{ date: '2026-10-01', type: 'progress-resident', content: 'Weaned to 2L.' }, { date: '2026-10-02', type: 'progress-attending', content: '  Off oxygen.  ' }],
      labs: [{ date: '2026-09-30', values: 'VBG 7.31/52' }, { date: '', values: 'CXR clear' }],
    }), site.sources['hc-course-text']);
  });
});

describe('chart review', () => {
  const cr = require('../src/lib/notekit/chartReview.ts');

  test('the same review and visit types', () => {
    const site = websitePage('chart', 'chart.html', ['chartReview.js']);
    const options = (sel) => [...site.document.querySelectorAll(sel)].map((o) => [o.value, o.textContent]);
    assert.deepEqual(cr.REVIEW_TYPES, options('#cr-type option'));
    assert.deepEqual(cr.VISIT_TYPES, options('.visit-card .visit-type option'));
  });

  test('Generate sends the website\'s request, and Modify gets the same notes', async () => {
    const site = websitePage('chart', 'chart.html', ['chartReview.js']);
    const d = site.document;
    const val = (id, v) => { d.getElementById(id).value = v; };
    val('cr-age', '8 years'); val('cr-gender', 'Female'); val('cr-pmh', 'hypothyroidism'); val('cr-type', 'subspecialty'); val('cr-instructions', 'Include medication changes');
    const card = (i) => d.querySelectorAll('#cr-visits-container .visit-card')[i];
    card(0).querySelector('.visit-date').value = '2026-06-01';
    card(0).querySelector('.visit-content').textContent = 'Well child, TSH 6.';
    card(0).querySelector('.visit-labs').value = 'TSH 6.1';
    click(d.getElementById('cr-add-visit'));
    card(1).querySelector('.visit-type').value = 'subspecialty';
    card(1).querySelector('.visit-date').value = '2026-07-15';
    card(1).querySelector('.visit-specialist').value = 'Dr Ade';
    card(1).querySelector('.visit-specialty').value = 'Endocrinology';
    card(1).querySelector('.visit-content').textContent = 'Started levothyroxine 25 mcg.';
    click(d.getElementById('cr-add-visit'));
    card(2).querySelector('.visit-type').value = 'ed';
    card(2).querySelector('.visit-content').textContent = '  Fall from bike, no fracture.  ';
    click(d.getElementById('cr-add-visit'));
    d.querySelector('#cr-labs-container .lab-entry .lab-values').value = ' fT4 1.2 ';
    click(d.getElementById('cr-generate-btn'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/generate-chart-review');
    assert.ok(request, 'the website sent its request');

    const state = {
      age: '8 years', gender: 'Female', pmh: 'hypothyroidism', type: 'subspecialty', instructions: 'Include medication changes',
      visits: [
        { date: '2026-06-01', type: 'outpatient', specialist: '', specialty: '', content: 'Well child, TSH 6.', labs: 'TSH 6.1' },
        { date: '2026-07-15', type: 'subspecialty', specialist: 'Dr Ade', specialty: 'Endocrinology', content: 'Started levothyroxine 25 mcg.', labs: '' },
        { date: '', type: 'ed', specialist: '', specialty: '', content: '  Fall from bike, no fracture.  ', labs: '' },
        { date: '', type: 'outpatient', specialist: '', specialty: '', content: '', labs: '' },
      ],
      labs: [{ date: '', values: ' fT4 1.2 ' }],
    };
    assert.deepEqual(cr.chartReviewBody(state, 'litellm/test-model'), request.body);
    assert.equal(cr.chartReviewSource(state), site.sources['cr-review-text']);
  });
});
