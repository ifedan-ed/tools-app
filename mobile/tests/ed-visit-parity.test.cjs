// The native ED encounter screen asks the server for exactly what the
// website's multi-stage page (public/js/ed-encounters.js) does: one stage's
// POST /api/ed-encounters/generate at a time, previousNote once there is an
// earlier stage, then POST /api/ed-encounters/finalize to consolidate them.
// Saving — a plain draft, or the one finalize sends on its own — goes
// through the website's real public/js/encounters.js, since ED is the one
// note type that sends partial_data and a status ("draft"/"final").
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A website note page in jsdom: its markup, its scripts, and the requests
 * it sends. Mirrors the harness in notekit-parity.test.cjs, with an
 * AccountBoundary stand-in and `crypto` — ED's scripts, unlike the other
 * note pages', read window.AccountBoundary (its browser-storage draft, and
 * the account-switch guards around every save/generate) and, through
 * encounters.js, `crypto.randomUUID` for an idempotency key. */
function websitePage(tab, component, scripts, { fetchFor } = {}) {
  const dom = new JSDOM(`<section id="${tab}-tab">${read(`public/components/${component}`)}</section>`, { url: 'https://example.test', runScripts: 'outside-only' });
  const window = dom.window;
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    get() { return this.textContent; }, set(v) { this.textContent = v; }, configurable: true,
  });
  window.HTMLElement.prototype.scrollIntoView = () => {}; // jsdom has no layout to scroll
  const sent = [];
  const noop = () => {};
  const context = {
    window, document: window.document, console: { log: noop, warn: noop, error: noop }, crypto: globalThis.crypto,
    setTimeout, clearTimeout, CustomEvent: window.CustomEvent, MouseEvent: window.MouseEvent, Event: window.Event,
    showToast: noop, showBusy: noop, hideBusy: noop, showLoading: noop, hideLoading: noop,
    getAuthHeaders: () => ({ 'Content-Type': 'application/json' }), getSelectedModel: () => 'litellm/test-model',
    getUserMemoryContext: async () => 'The physician prefers short notes.',
    setOutputText: noop, showNoteChecks: noop, attachPatientEducation: noop, storeSourceContext: noop,
    suggestBillingCodes: noop, suggestDontMiss: noop, refineDocument: noop, shortenDocument: noop,
    createTimer: () => ({ start: noop, stop: () => 0, resume: noop }), createSpeechRecognition: () => null,
    AudioRecorder: function AudioRecorder() { this.start = async () => {}; this.stop = async () => null; }, transcribeAudio: async () => ({}),
    fetch: async (url, opts = {}) => {
      const body = opts.body ? JSON.parse(opts.body) : null;
      sent.push({ url, method: opts.method || 'GET', body });
      if (fetchFor && fetchFor[url]) return { ok: true, status: 200, json: async () => fetchFor[url](body) };
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    },
  };
  window.AccountBoundary = { active: () => true, capture: () => 'owner', valid: () => true, storageKey: (k) => k };
  vm.createContext(context);
  for (const file of scripts) vm.runInContext(read(`public/js/${file}`), context, { filename: file });
  // encounters.js sets these as window.saveEncounter / window.registerEncounterLoadHandler
  // (every real page loads it before its own note script); ed-encounters.js reads them
  // as bare globals, which this vm context's own global object is, not window.
  context.saveEncounter = window.saveEncounter;
  context.registerEncounterLoadHandler = window.registerEncounterLoadHandler;
  window.document.dispatchEvent(new window.CustomEvent('tabChanged', { detail: { tab } }));
  return { context, window, document: window.document, sent };
}

const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));

describe('ED encounter — generate and finalize', () => {
  const ed = require('../src/lib/notekit/edVisit.ts');

  test('Generate Stage 1 sends the website\'s request', async () => {
    const site = websitePage('ed', 'ed-encounter.html', ['ed-encounters.js'], {
      fetchFor: { '/api/ed-encounters/generate': () => ({ success: true, note: 'Stage 1 note.', dontMiss: [{ point: 'Check tetanus status', why: 'Dirty wound' }], model: 'litellm/test-model' }) },
    });
    const d = site.document;
    const select = d.getElementById('ed-model-select');
    select.innerHTML = '<option value="litellm/test-model">Test model</option>';
    select.value = 'litellm/test-model';
    d.getElementById('ed-age').value = '7 years';
    d.getElementById('ed-gender').value = 'Male';
    d.getElementById('ed-cc').value = 'head injury';
    d.getElementById('ed-transcript').textContent = 'Fell off bike, brief LOC, now alert and oriented.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/ed-encounters/generate');
    assert.ok(request, 'the website sent its generate request');

    const app = ed.edGenerateBody(1, 'Fell off bike, brief LOC, now alert and oriented.', 'head injury', '7 years', 'Male', '',
      'The physician prefers short notes.', 'litellm/test-model');
    assert.deepEqual(app, request.body);
  });

  test('a bare chief complaint and transcript send nothing else — no previousNote, no model', async () => {
    const site = websitePage('ed', 'ed-encounter.html', ['ed-encounters.js']);
    const d = site.document;
    d.getElementById('ed-cc').value = 'fever';
    d.getElementById('ed-transcript').textContent = '6mo with fever to 39.2, fussy but consolable.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/ed-encounters/generate');
    const app = ed.edGenerateBody(1, '6mo with fever to 39.2, fussy but consolable.', 'fever', '', '', '', 'The physician prefers short notes.', '');
    assert.deepEqual(app, request.body);
    assert.equal('previousNote' in request.body, false);
    assert.equal('model' in request.body, false);
  });

  test('Add more (next stage) carries the previous stage\'s note into Stage 2\'s request', async () => {
    const site = websitePage('ed', 'ed-encounter.html', ['ed-encounters.js'], {
      fetchFor: { '/api/ed-encounters/generate': () => ({ success: true, note: 'Stage 1 note, patient stable.', dontMiss: [], model: 'litellm/test-model' }) },
    });
    const d = site.document;
    d.getElementById('ed-cc').value = 'abdominal pain';
    d.getElementById('ed-age').value = '10 years';
    d.getElementById('ed-transcript').textContent = 'RLQ pain, low grade fever, WBC pending.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    click(d.getElementById('btn-ed-add-more'));
    assert.equal(d.getElementById('ed-transcript').textContent, '', 'the transcript box is cleared for the next stage');
    d.getElementById('ed-transcript').textContent = 'WBC back at 14, surgery consulted, appendicitis likely.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    const requests = site.sent.filter((r) => r.url === '/api/ed-encounters/generate');
    assert.equal(requests.length, 2);
    const app = ed.edGenerateBody(2, 'WBC back at 14, surgery consulted, appendicitis likely.', 'abdominal pain', '10 years', '',
      'Stage 1 note, patient stable.', 'The physician prefers short notes.', '');
    assert.deepEqual(app, requests[1].body);
  });

  test('Add more before the current stage is generated is refused — no request sent', async () => {
    const site = websitePage('ed', 'ed-encounter.html', ['ed-encounters.js']);
    const d = site.document;
    click(d.getElementById('btn-ed-add-more'));
    assert.equal(site.sent.length, 0);
  });

  test('Finalize sends every stage\'s transcript and note, chronological', async () => {
    const site = websitePage('ed', 'ed-encounter.html', ['ed-encounters.js'], {
      fetchFor: {
        '/api/ed-encounters/generate': ({ stage }) => ({ success: true, note: `Stage ${stage} note.`, dontMiss: [], model: 'litellm/test-model' }),
        '/api/ed-encounters/finalize': () => ({
          success: true, finalNote: 'Consolidated ED note.',
          mdm: { problemsAddressed: '1 acute, complicated', problemsNarrative: 'Appendicitis', dataReviewed: 'Category 1', dataNarrative: 'CBC, CRP',
            risk: 'High', riskNarrative: 'Surgery recommended', suggestedLevel: '99285', levelRationale: 'High risk of morbidity' },
        }),
      },
    });
    const d = site.document;
    d.getElementById('ed-cc').value = 'abdominal pain';
    d.getElementById('ed-age').value = '10 years';
    d.getElementById('ed-gender').value = 'Male';
    d.getElementById('ed-label').value = 'Jane D, 10y RLQ pain';
    d.getElementById('ed-transcript').textContent = 'RLQ pain, low grade fever.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    click(d.getElementById('btn-ed-add-more'));
    d.getElementById('ed-transcript').textContent = 'Surgery consulted, appendicitis likely.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    click(d.getElementById('btn-ed-finalize'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/ed-encounters/finalize');
    assert.ok(request, 'the website sent its finalize request');

    const stages = [{ transcript: 'RLQ pain, low grade fever.', note: 'Stage 1 note.' }, { transcript: 'Surgery consulted, appendicitis likely.', note: 'Stage 2 note.' }];
    const app = ed.edFinalizeBody(stages, 'abdominal pain', '10 years', 'Male', '');
    assert.deepEqual(app, request.body);
  });

  test('Finalize without a label is refused — no request sent', async () => {
    const site = websitePage('ed', 'ed-encounter.html', ['ed-encounters.js'], {
      fetchFor: { '/api/ed-encounters/generate': () => ({ success: true, note: 'Stage 1 note.', dontMiss: [], model: '' }) },
    });
    const d = site.document;
    d.getElementById('ed-cc').value = 'fever';
    d.getElementById('ed-transcript').textContent = 'Fever for one day.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    click(d.getElementById('btn-ed-finalize'));
    await settle(); await settle();
    assert.equal(site.sent.find((r) => r.url === '/api/ed-encounters/finalize'), undefined);
  });
});

describe('ED encounter — saving a draft and the finalized encounter', () => {
  const ed = require('../src/lib/notekit/edVisit.ts');

  test('Save draft sends partial_data with every stage, and status "draft"', async () => {
    const site = websitePage('ed', 'ed-encounter.html', ['encounters.js', 'ed-encounters.js'], {
      fetchFor: { '/api/ed-encounters/generate': () => ({ success: true, note: 'Stage 1 note.', dontMiss: [{ point: 'Tetanus status', why: 'Dirty wound' }], model: 'litellm/test-model' }) },
    });
    const d = site.document;
    d.getElementById('ed-cc').value = 'laceration';
    d.getElementById('ed-age').value = '9 years';
    d.getElementById('ed-transcript').textContent = 'Deep laceration to left forearm from broken glass.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    d.getElementById('ed-label').value = 'John S, 9y forearm laceration';
    click(d.getElementById('btn-ed-save'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/encounters/saved');
    assert.ok(request, 'the website saved the draft');
    const { idempotency_key, ...rest } = request.body;
    assert.equal(typeof idempotency_key, 'string');
    assert.ok(idempotency_key.length > 0);

    const stage = { transcript: 'Deep laceration to left forearm from broken glass.', note: 'Stage 1 note.',
      dontMiss: [{ point: 'Tetanus status', why: 'Dirty wound' }], model: 'litellm/test-model', generatedAt: request.body.partial_data.stages[0].generatedAt };
    assert.deepEqual(rest, {
      id: null, label: 'John S, 9y forearm laceration', enc_type: 'ed',
      transcript: ed.draftTranscript([stage]), generated_note: 'Stage 1 note.',
      partial_data: { age: '9 years', cc: 'laceration', gender: '', stage: 1, pending: stage.transcript,
        stages: [stage], finalized: false, finalNote: null, mdm: null }, status: 'draft',
    });
  });

  test('Save & Done finalizes, then saves the consolidated note with status "final" and the MDM in partial_data', async () => {
    const mdm = { problemsAddressed: '1 acute, complicated', problemsNarrative: 'Appendicitis', dataReviewed: 'Category 1', dataNarrative: 'CBC, CRP',
      risk: 'High', riskNarrative: 'Surgery recommended', suggestedLevel: '99285', levelRationale: 'High risk of morbidity' };
    const site = websitePage('ed', 'ed-encounter.html', ['encounters.js', 'ed-encounters.js'], {
      fetchFor: {
        '/api/ed-encounters/generate': () => ({ success: true, note: 'Stage 1 note.', dontMiss: [], model: '' }),
        '/api/ed-encounters/finalize': () => ({ success: true, finalNote: 'Consolidated ED note.', mdm }),
      },
    });
    const d = site.document;
    d.getElementById('ed-cc').value = 'abdominal pain';
    d.getElementById('ed-age').value = '10 years';
    d.getElementById('ed-transcript').textContent = 'RLQ pain, low grade fever.';
    click(d.getElementById('btn-ed-generate'));
    await settle(); await settle();
    d.getElementById('ed-label').value = 'Jane D, 10y RLQ pain';
    click(d.getElementById('btn-ed-finalize'));
    await settle(); await settle();
    const request = site.sent.find((r) => r.url === '/api/encounters/saved');
    assert.ok(request, 'the website saved the finalized encounter');
    const { idempotency_key, ...rest } = request.body;
    assert.equal(typeof idempotency_key, 'string');

    const stage = { transcript: 'RLQ pain, low grade fever.', note: 'Stage 1 note.', dontMiss: [], model: '', generatedAt: request.body.partial_data.stages[0].generatedAt };
    assert.deepEqual(rest, {
      id: null, label: 'Jane D, 10y RLQ pain', enc_type: 'ed',
      transcript: ed.finalTranscript([stage]), generated_note: ed.composeFinalNoteForSave('Consolidated ED note.', mdm),
      partial_data: { age: '10 years', cc: 'abdominal pain', gender: '', stage: 1, pending: stage.transcript,
        stages: [stage], finalNote: 'Consolidated ED note.', mdm, finalized: true }, status: 'final',
    });
  });
});
