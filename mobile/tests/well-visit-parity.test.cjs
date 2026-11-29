// The native Well visit screen asks the server for exactly what the
// website's Well Visit tab does, and reads the same reference data the
// website reads. public/js/shadess.js (the Note and SSHADESS sub-tabs) and
// public/js/milestones.js run here in jsdom against the website's own
// markup (public/components/wellvisit.html); public/js/wellVisit.js (the By
// Visit Age mapping tables) runs in a plain vm context, since it is an ES
// module the website loads with a <script type="module">.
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

/** A website note page in jsdom: its markup, its scripts, and the requests
 * it sends. Mirrors the harness in notekit-parity.test.cjs for the same
 * website pages, kept local so this file does not depend on that one. */
function websitePage(tab, component, scripts, { fetchFor } = {}) {
  const dom = new JSDOM(`<section id="${tab}-tab">${read(`public/components/${component}`)}</section>`, { url: 'https://example.test', runScripts: 'outside-only' });
  const window = dom.window;
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    get() { return this.textContent; }, set(v) { this.textContent = v; }, configurable: true,
  });
  const sent = [];
  const noop = () => {};
  const context = {
    window, document: window.document, console: { log: noop, warn: noop, error: noop },
    setTimeout, clearTimeout, CustomEvent: window.CustomEvent, MouseEvent: window.MouseEvent, Event: window.Event,
    showToast: noop, showBusy: noop, hideBusy: noop, showLoading: noop, hideLoading: noop,
    getAuthHeaders: () => ({ 'Content-Type': 'application/json' }), getSelectedModel: () => 'litellm/test-model',
    getUserMemoryContext: async () => 'The physician prefers short notes.',
    setOutputText: (el, text) => { (typeof el === 'string' ? window.document.getElementById(el) : el).textContent = text; },
    showNoteChecks: noop, attachPatientEducation: noop, storeSourceContext: noop,
    suggestBillingCodes: noop, suggestDontMiss: noop, refineDocument: noop, shortenDocument: noop,
    createTimer: () => ({ start: noop, stop: () => 0, resume: noop }), createSpeechRecognition: () => null,
    AudioRecorder: function AudioRecorder() { this.start = async () => {}; this.stop = async () => null; }, transcribeAudio: async () => ({}),
    registerEncounterLoadHandler: noop, saveEncounter: noop,
    fetch: async (url, opts = {}) => {
      const body = opts.body ? JSON.parse(opts.body) : null;
      sent.push({ url, method: opts.method || 'GET', body });
      if (fetchFor && fetchFor[url]) return { ok: true, status: 200, json: async () => fetchFor[url](body) };
      return { ok: true, status: 200, json: async () => ({ success: true, note: 'Note.' }) };
    },
  };
  vm.createContext(context);
  for (const file of scripts) vm.runInContext(read(`public/js/${file}`), context, { filename: file });
  window.document.dispatchEvent(new window.CustomEvent('tabChanged', { detail: { tab } }));
  return { context, window, document: window.document, sent };
}

const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));
const type = (el, value) => { el.value = value; el.dispatchEvent(new el.ownerDocument.defaultView.Event('input', { bubbles: true })); };
const change = (el, value) => { el.value = value; el.dispatchEvent(new el.ownerDocument.defaultView.Event('change', { bubbles: true })); };

describe('well visit — Note tab', () => {
  const sys = require('../src/lib/notekit/systems.ts');
  const dx = require('../src/lib/notekit/dx.ts');
  const wv = require('../src/lib/notekit/wellVisit.ts');

  test('Generate sends the website\'s request for the same patient', async () => {
    const site = websitePage('wellvisit', 'wellvisit.html', ['shadess.js']);
    const d = site.document;
    const select = d.querySelector('#wv-panel-note .tab-model-select');
    select.innerHTML = '<option value="litellm/test-model">Test model</option>';
    select.value = 'litellm/test-model';
    d.getElementById('wv-note-age').value = '9 years';
    d.getElementById('wv-note-gender').value = 'Female';
    d.getElementById('wv-note-style').value = 'full';
    d.getElementById('wv-vitals').value = 'Temp 98.2, HR 80, BP 110/70';
    d.getElementById('wv-screenings').value = 'Vision screen: 20/20 bilateral';
    d.getElementById('wv-vaccines').value = 'Tdap #1, HPV #1';
    d.getElementById('wv-shadess-text').value = 'No concerns across all domains.';
    const row = (box, key, status) => d.querySelector(`#${box} .ros-status-btn[data-sys="${key}"][data-status="${status}"]`);
    click(row('wv-ros-container', 'constitutional', 'wnl'));
    click(row('wv-ros-container', 'musculoskeletal', 'abnormal'));
    type(d.querySelector('#wv-ros-container .ros-note-input[data-sys="musculoskeletal"]'), 'knee pain after soccer');
    click(row('wv-pe-container', 'general', 'wnl'));
    click(d.querySelector('.dx-chip[data-code="Z00.129"]'));
    d.getElementById('wv-transcript').textContent = 'Growth and development normal, no concerns.';
    click(d.getElementById('btn-wv-generate'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/well-visit/note');
    assert.ok(request, 'the website sent its note request');

    const app = wv.wellVisitBody({
      age: '9 years', gender: 'Female', noteStyle: 'full', vitals: 'Temp 98.2, HR 80, BP 110/70', transcript: 'Growth and development normal, no concerns.',
      screenings: 'Vision screen: 20/20 bilateral', vaccines: 'Tdap #1, HPV #1', shadessAssessment: 'No concerns across all domains.',
      ros: sys.ROS_SYSTEMS, rosData: { constitutional_status: 'wnl', musculoskeletal_status: 'abnormal', musculoskeletal_note: 'knee pain after soccer' },
      pe: sys.PE_SYSTEMS, peData: { general_status: 'wnl' },
      dx: [dx.COMMON_DX.find((x) => x.code === 'Z00.129')],
    }, 'The physician prefers short notes.', 'litellm/test-model');
    assert.deepEqual(app, request.body);
  });

  test('an empty page sends what the website sends — empty strings, not nulls, for vitals/screenings/vaccines', async () => {
    const site = websitePage('wellvisit', 'wellvisit.html', ['shadess.js']);
    const d = site.document;
    d.getElementById('wv-note-age').value = '6 months';
    click(d.getElementById('btn-wv-generate'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/well-visit/note');
    assert.ok(request);
    const app = wv.wellVisitBody({
      age: '6 months', gender: '', noteStyle: 'full', vitals: '', transcript: '', screenings: '', vaccines: '', shadessAssessment: '',
      ros: sys.ROS_SYSTEMS, rosData: {}, pe: sys.PE_SYSTEMS, peData: {}, dx: [],
    }, 'The physician prefers short notes.', '');
    assert.deepEqual(app, request.body);
    assert.equal(request.body.vitals, '');
    assert.equal(request.body.screenings, '');
    assert.equal(request.body.transcript, null);
    assert.equal(request.body.shadessAssessment, null);
  });

  test('a brief SOAP style carries no template category (Modify and Shorter follow none)', () => {
    assert.equal(wv.templateCategory('full'), 'template_wellvisit');
    assert.equal(wv.templateCategory('short'), '');
  });
});

describe('well visit — SSHADESS', () => {
  const shadess = require('../src/lib/notekit/shadess.ts');

  test('the same eight domains and questions as the website (SHADESS_DOMAINS is a closure the page never exposes, so this reads shadess.js the way mobile/scripts/sync-shared.js does)', () => {
    const sync = require('../scripts/sync-shared.js');
    assert.deepEqual(shadess.SHADESS_DOMAINS, JSON.parse(sync.shadessDomains()));
  });

  test('Generate sends the website\'s request, with the concern flag the website sets itself', async () => {
    const site = websitePage('wellvisit', 'wellvisit.html', ['shadess.js']);
    const d = site.document;
    const select = d.querySelector('#wv-panel-shadess .tab-model-select');
    select.innerHTML = '<option value="litellm/test-model">Test model</option>';
    select.value = 'litellm/test-model';
    d.getElementById('shadess-age').value = '14 years';
    d.getElementById('shadess-gender').value = 'Male';
    change(d.querySelector('.shadess-yn[data-domain="strengths"][data-qid="str1"]'), 'yes');
    change(d.querySelector('.shadess-yn[data-domain="safety"][data-qid="saf2"]'), 'yes'); // concern_if: true
    // shadess.js reads .shadess-text and .shadess-comment on "change" (not
    // "input" — unlike the ROS/PE note boxes), so a value set and left as
    // a real browser blur would commit it needs that same event here.
    change(d.querySelector('.shadess-text[data-domain="drugs"][data-qid="drg5"]'), 'Not done');
    change(d.querySelector('.shadess-comment[data-domain="home"]'), 'Lives with both parents.');
    click(d.getElementById('btn-shadess-generate'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/well-visit/shadess');
    assert.ok(request, 'the website sent its SSHADESS request');

    let answers = shadess.blankShadess();
    const domain = (key) => shadess.SHADESS_DOMAINS.find((x) => x.key === key);
    answers = shadess.answerShadess(answers, 'strengths', domain('strengths').questions.find((q) => q.id === 'str1'), 'yes');
    answers = shadess.answerShadess(answers, 'safety', domain('safety').questions.find((q) => q.id === 'saf2'), 'yes');
    answers = shadess.answerShadess(answers, 'drugs', domain('drugs').questions.find((q) => q.id === 'drg5'), 'Not done');
    answers = shadess.setShadessComment(answers, 'home', 'Lives with both parents.');
    const app = shadess.shadessBody(answers, '14 years', 'Male', '', 'litellm/test-model');
    assert.deepEqual(app, request.body);
    assert.equal(request.body.domains.safety.concern, true, 'the matching concern_if answer flags the domain');
  });
});

describe('well visit — Milestones', () => {
  const milestones = require('../src/lib/notekit/milestoneNarrative.ts');
  const STATIC = require('../src/reference/milestones.json');

  // The static markup's age-group options are only a placeholder: as soon
  // as the table loads (the database's, or this static fallback — the
  // generic mock's /api/milestones-data response has no `milestones`, so
  // it always falls back here), populateAgeGroups() replaces them with the
  // table's own keys, used as both value and name.
  test('the Milestones sub-tab\'s age groups are the loaded table\'s own keys, once it loads', async () => {
    const site = websitePage('wellvisit', 'wellvisit.html', ['milestonesData.js', 'milestones.js']);
    await settle(); await settle();
    const options = [...site.document.querySelectorAll('#ms-age-group option')].map((o) => [o.value, o.textContent]);
    assert.deepEqual(options, [['', 'Select age group'], ...milestones.ageGroupOptions(STATIC).map((g) => [g.value, g.name])]);
  });

  test('Generate sends the website\'s request for the same checklist', async () => {
    const site = websitePage('wellvisit', 'wellvisit.html', ['milestonesData.js', 'milestones.js']);
    await settle(); await settle();
    const d = site.document;
    change(d.getElementById('ms-age-group'), '9 months');
    d.getElementById('ms-age').value = '9 months';
    d.getElementById('ms-gender').value = 'Male';
    d.getElementById('ms-format').value = 'list';
    const toggle = (idx, action) => click(d.querySelector(`.toggle-btn[data-id="Gross Motor-${idx}"][data-action="${action}"]`));
    toggle(0, 'yes');
    toggle(1, 'no');
    click(d.getElementById('ms-generate-btn'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/generate-milestone-narrative');
    assert.ok(request, 'the website sent its narrative request');

    let state = milestones.blankMilestoneState(STATIC['9 months']);
    const idOf = (domain, milestone) => Object.keys(state).find((id) => state[id].domain === domain && state[id].milestone === milestone);
    const domainItems = STATIC['9 months']['Gross Motor'];
    state = milestones.toggleMilestone(state, idOf('Gross Motor', domainItems[0]), 'yes');
    state = milestones.toggleMilestone(state, idOf('Gross Motor', domainItems[1]), 'no');
    const app = milestones.milestoneNarrativeBody(state, '9 months', '9 months', 'Male', 'list', 'litellm/test-model');
    assert.deepEqual(app, request.body);
  });
});

describe('well visit — By Visit Age', () => {
  const byVisit = require('../src/lib/wellVisitByVisit.ts');

  /** wellVisit.js's growth/reflex mapping tables and reflexStatusColor: a
   * plain vm context (no jsdom), the one import line stripped — the website
   * loads this file as an ES module, which Node's vm cannot parse directly. */
  function wellVisitModule() {
    const body = read('public/js/wellVisit.js').replace(/^import[^\n]*\n/, '');
    const SCHEDULE = require('../src/reference/well-visit-schedule.json');
    const context = { window: {}, console: { log: () => {} }, document: { addEventListener: () => {} } };
    vm.createContext(context);
    context.VISIT_AGES = SCHEDULE.visitAges;
    context.WELL_VISIT_CODES = SCHEDULE.wellVisitCodes;
    context.PERIODICITY = SCHEDULE.periodicity;
    context.GROWTH_REFERENCE = SCHEDULE.growthReference;
    context.REFLEXES_REFERENCE = SCHEDULE.reflexesReference;
    context.BMI_CLASSIFICATION = SCHEDULE.bmiClassification;
    vm.runInContext(body, context, { filename: 'wellVisit.js' });
    return context;
  }

  test('growth, reflex and reflex-color mappings match the website\'s, for every visit age', () => {
    const site = wellVisitModule();
    const SCHEDULE = require('../src/reference/well-visit-schedule.json');
    for (const v of SCHEDULE.visitAges) {
      assert.deepEqual(byVisit.growthReferenceFor(v.id), plain(site.getGrowthDataForVisit(v.id)), `growth for ${v.id}`);
      assert.deepEqual(byVisit.reflexesReferenceFor(v.id), plain(site.getReflexDataForVisit(v.id)), `reflexes for ${v.id}`);
    }
    for (const status of ['Present', 'Absent / Integrated', 'Emerging', 'Fading', '2+ and symmetric', 'Up-going', 'Present (lifelong)', '']) {
      assert.equal(byVisit.reflexStatusColor(status), site.reflexStatusColor(status), `color for "${status}"`);
    }
  });

  test('a visit\'s billing codes, vaccines and screens match the schedule the website reads', () => {
    for (const visitId of ['newborn', '9mo', '4y', '15y']) {
      const detail = byVisit.visitDetail(visitId);
      const SCHEDULE = require('../src/reference/well-visit-schedule.json');
      assert.deepEqual(detail.codes, SCHEDULE.wellVisitCodes[visitId] || null);
      assert.deepEqual(detail.vaccines.map((v) => v.dose), (SCHEDULE.periodicity[visitId].vaccines || []).map((v) => v.dose));
    }
  });
});

describe('well visit — Lincoln reference', () => {
  test('the app\'s text is the website\'s Lincoln quick reference, card for card and line for line', () => {
    const lincoln = require('../src/lib/notekit/lincoln.ts');
    const dom = new JSDOM(read('public/components/wellvisit.html'));
    const cards = [...dom.window.document.querySelectorAll('.wv-lincoln-card')].map((card) => ({
      title: card.querySelector('h4').textContent.trim(),
      items: [...card.querySelectorAll('li')].map((li) => {
        const strongText = li.querySelector('strong').textContent;
        const label = strongText.replace(/:$/, '');
        const text = li.textContent.slice(strongText.length).replace(/^\s*/, '');
        return [label, text];
      }),
    }));
    assert.deepEqual(lincoln.CARDS, cards);
  });
});
