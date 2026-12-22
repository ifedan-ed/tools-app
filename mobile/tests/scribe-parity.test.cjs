// The Scribe asks the server for exactly what the website's tabs ask for.
//
// The website's own page scripts (public/js/liveEncounter.js,
// voiceDictation.js, soap.js) run here in jsdom with their component markup:
// a tab is filled in and Generate pressed, and the request it sends is
// compared with the one the app builds (src/lib/noteTypes.ts) for the same
// patient — the model and the physician's style memories included, which the
// app now sends with the HPI and SOAP notes too. Gender is the website's
// words, the HPI's Setting has its ED, and SOAP Note is saved as "soap" with
// its type where the website's SOAP tab reads it back.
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
stub('@react-native-async-storage/async-storage', { __esModule: true, default: { getItem: async () => null, setItem: async () => {} } });

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const settle = () => new Promise((resolve) => setImmediate(resolve));
const MEMORIES = 'The physician prefers short notes.';
const MODEL = 'litellm/test-model';

/** A website tab in jsdom: its markup, its script, and the requests it sends. */
function websiteTab(tab, component, script) {
  const dom = new JSDOM(`<section id="${tab}-tab">${read(`public/components/${component}`)}</section>`, { url: 'https://example.test', runScripts: 'outside-only' });
  const window = dom.window;
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    get() { return this.textContent; }, set(v) { this.textContent = v; }, configurable: true,
  });
  const sent = [];
  const noop = () => {};
  const context = {
    window, document: window.document, console: { log: noop, warn: noop, error: noop },
    setTimeout, clearTimeout, CustomEvent: window.CustomEvent, Event: window.Event,
    showToast: noop, showBusy: noop, hideBusy: noop, setOutputText: (el, text) => { el.textContent = text; }, showNoteChecks: noop,
    attachPatientEducation: noop, storeSourceContext: noop, suggestBillingCodes: noop, suggestDontMiss: noop,
    refineDocument: noop, shortenDocument: noop, getAuthHeaders: () => ({}), getSelectedModel: () => MODEL,
    getUserMemoryContext: async () => MEMORIES, createTimer: () => ({ start: noop, stop: () => 0, resume: noop, reset: noop }),
    createSpeechRecognition: () => null, deduplicateFinal: (a) => a, wirePauseButton: noop,
    AudioRecorder: function AudioRecorder() { this.start = async () => {}; this.stop = async () => null; }, transcribeAudio: async () => ({}),
    fetch: async (url, opts = {}) => {
      sent.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
      return { ok: true, status: 200, json: async () => ({ success: true, hpi: 'HPI.', soap: 'SOAP.' }) };
    },
  };
  window.AccountBoundary = {active:()=>true,capture:()=>1,valid:()=>true,storageKey:k=>k};
  for (const [k,v] of Object.entries(context)) if (!(k in window)) window[k] = v;
  window.HTMLElement.prototype.scrollIntoView = noop;
  window.Function('"use strict";\n'+read(`public/js/${script}`))();
  window.eval(read('public/js/encounters.js'));
  window.document.dispatchEvent(new window.CustomEvent('tabChanged', { detail: { tab } }));
  const d = window.document;
  return {
    d, sent,
    load: async fields=>{
      const saved = {id:64,version:3,enc_type:tab,label:'Example',...fields};
      const pre=tab==='encounter'?'enc':tab;
      window.fetch = async path=>({ok:true,status:200,json:async()=>path.endsWith('/64')?{success:true,encounter:saved}:{success:true,encounters:[saved]}});
      d.getElementById('btn-'+pre+'-load').click();
      await settle();
      d.querySelector('.enc-pop-item[data-id="64"]').click();
      await settle();
      assert.equal(window['_savedEncId_'+tab],64);
    },
    set: (id, value) => { d.getElementById(id).value = value; },
    text: (id, value) => { d.getElementById(id).textContent = value; },
    generate: async (id) => { d.getElementById(id).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await settle(); await settle(); },
  };
}

// The app's requests, with the same memories the website's page fetched.
const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'token', () => {});
let appSent = [];
global.fetch = async (url, opts = {}) => {
  const p = url.replace('https://example.test/api', '');
  appSent.push({ path: p, body: opts.body ? JSON.parse(opts.body) : null });
  const reply = p === '/memories/context' ? { success: true, context: MEMORIES } : { success: true, hpi: 'HPI.', soap: 'SOAP.', note: 'Note.' };
  return { ok: true, status: 200, text: async () => JSON.stringify(reply) };
};
const notes = require('../src/lib/noteTypes.ts');
const appRequest = async (input) => {
  appSent = [];
  await notes.writeNote({ cc: '', setting: 'outpatient', model: MODEL, ...input });
  return appSent.filter((c) => c.path !== '/memories/context').at(-1);
};

const TRANSCRIPT = 'Fever to 39 for two days, pulling at the left ear.';

describe('Encounter HPI', () => {
  test('Generate HPI sends the website\'s request: setting (ED included), gender in its words, model and memories', async () => {
    for (const setting of ['outpatient', 'inpatient', 'ed']) {
      const site = websiteTab('encounter', 'encounter.html', 'liveEncounter.js');
      site.set('enc-age', '4 years');
      site.set('enc-gender', 'Female');
      site.set('enc-setting', setting);
      site.text('enc-transcript', TRANSCRIPT);
      await site.generate('enc-generate-btn');
      const web = site.sent.find((r) => r.url === '/api/generate-hpi-encounter');
      assert.ok(web, 'the website sent its request');
      const app = await appRequest({ type: 'encounter', transcript: TRANSCRIPT, age: '4 years', gender: 'Female', setting });
      assert.equal(app.path, '/generate-hpi-encounter');
      assert.deepEqual(app.body, web.body, setting);
    }
  });
});

describe('Dictation HPI', () => {
  for (const output of ['hpi', 'soap-full', 'soap-subjective', 'soap-picu']) {
    test(`Generate as ${output} sends the website's request`, async () => {
      const site = websiteTab('dictation', 'dictation.html', 'voiceDictation.js');
      site.set('dict-age', '8 months');
      site.set('dict-gender', 'Male');
      site.set('dict-setting', 'inpatient');
      site.set('dict-output-type', output);
      site.text('dict-transcript', TRANSCRIPT);
      await site.generate('dict-generate-btn');
      const web = site.sent.find((r) => /generate-(hpi-dictation|soap)/.test(r.url));
      const app = await appRequest({ type: 'dictation', variant: output, transcript: TRANSCRIPT, age: '8 months', gender: 'Male', setting: 'inpatient' });
      assert.equal(`/api${app.path}`, web.url);
      assert.deepEqual(app.body, web.body);
    });
  }
});

describe('SOAP Note', () => {
  for (const type of ['full', 'subjective', 'picu']) {
    test(`Generate SOAP Note (${type}) sends the website's request, Instructions as additionalInstructions`, async () => {
      const site = websiteTab('soap', 'soap.html', 'soap.js');
      site.set('soap-age', '5 years');
      site.set('soap-gender', 'Female');
      site.set('soap-type', type);
      site.set('soap-instructions', 'Always include return precautions');
      site.text('soap-transcript', TRANSCRIPT);
      await site.generate('soap-generate-btn');
      const web = site.sent.find((r) => r.url === '/api/generate-soap');
      const app = await appRequest({ type: 'soap', variant: type, transcript: TRANSCRIPT, age: '5 years', gender: 'Female', instructions: 'Always include return precautions' });
      assert.equal(app.path, '/generate-soap');
      assert.deepEqual(app.body, web.body);
    });
  }

  test('saved as "soap" with its type, which the website\'s SOAP tab reads back into its fields', async () => {
    appSent = [];
    const written = await notes.writeNote({ type: 'soap', variant: 'picu', transcript: TRANSCRIPT, age: '5 years', gender: 'Male', setting: 'outpatient', cc: '', instructions: 'x' });
    assert.equal(written.encType, 'soap');
    const site = websiteTab('soap', 'soap.html', 'soap.js');
    await site.load({ transcript: TRANSCRIPT, generated_note: written.note, partial_data: JSON.stringify(written.partialData) });
    assert.equal(site.d.getElementById('soap-type').value, 'picu');
    assert.equal(site.d.getElementById('soap-age').value, '5 years');
    assert.equal(site.d.getElementById('soap-gender').value, 'Male');
    assert.equal(site.d.getElementById('soap-transcript').textContent, TRANSCRIPT);
  });
});

test('an Encounter HPI saved by the app fills the website\'s Age and Gender when it is loaded there', async () => {
  const written = await notes.writeNote({ type: 'encounter', transcript: TRANSCRIPT, age: '4 years', gender: 'Female', setting: 'ed', cc: '' });
  const site = websiteTab('encounter', 'encounter.html', 'liveEncounter.js');
  await site.load({ transcript: TRANSCRIPT, generated_note: written.note, partial_data: JSON.stringify(written.partialData) });
  assert.equal(site.d.getElementById('enc-age').value, '4 years');
  assert.equal(site.d.getElementById('enc-gender').value, 'Female');
});
