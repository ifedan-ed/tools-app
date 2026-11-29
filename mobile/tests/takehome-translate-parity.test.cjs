// Patient take home and per-message translate: the app's requests must hit
// the same endpoints with the same body the website sends
// (public/js/clinicalAssistant.js:2384-2672 and public/js/assistant/api.js's
// translateAssistantMessage, which the website's take-home and per-message
// translate both call). translateAssistantMessage is a real export, run here
// for real, like image-jobs-parity.test.cjs runs startAssistantImageJob; the
// take-home and email requests are built inline in clinicalAssistant.js
// rather than exported, so their field names are pinned with a source check
// (the same technique image-jobs-parity.test.cjs uses for the job-id guard)
// and then compared against what the app's own functions send.
/* global __dirname */
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const { configure } = require('../src/lib/api.ts');
const { generateTakehome, emailTakehome } = require('../src/lib/takehome.ts');
const { translateText, TRANSLATE_PROVIDER } = require('../src/lib/translate.ts');
const { translateLanguages } = require('../src/lib/notekit/requests.ts');
configure('https://example.test', 'test-token', () => {});

let webApi;
async function website() {
  if (!webApi) {
    globalThis.window = globalThis.window || {};
    globalThis.window.getAuthHeaders = () => ({ Authorization: 'Bearer test-token' });
    const src = read('public/js/assistant/api.js');
    webApi = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
  }
  return webApi;
}

const ok = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });

function withFetch(responder) {
  const sent = [];
  const prior = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const entry = { url: String(url), method: (opts && opts.method) || 'GET', body: opts && opts.body ? JSON.parse(opts.body) : null };
    sent.push(entry);
    return responder(entry, sent.length);
  };
  return { sent, restore: () => { globalThis.fetch = prior; } };
}
const pathOf = (url) => new URL(url, 'https://example.test').pathname;

describe('translate (public/js/assistant/api.js\'s translateAssistantMessage, run for real)', () => {
  test('the app sends the same endpoint, method and fields as the website, for the same call', async () => {
    const web = await website();
    const webCalls = withFetch(() => ok({ success: true, translated: 'Hola' }));
    await web.translateAssistantMessage('Hello', 'es', 'libretranslate', 'text');
    webCalls.restore();

    const appCalls = withFetch(() => ok({ success: true, translated: 'Hola' }));
    await translateText('Hello', 'es', 'text');
    appCalls.restore();

    assert.equal(webCalls.sent.length, 1);
    assert.equal(appCalls.sent.length, 1);
    const webReq = webCalls.sent[0], appReq = appCalls.sent[0];
    assert.equal(pathOf(webReq.url), '/api/clinical-assistant/translate');
    assert.equal(pathOf(appReq.url), '/api/clinical-assistant/translate');
    assert.equal(webReq.method, 'POST');
    assert.equal(appReq.method, 'POST');
    assert.deepEqual(Object.keys(appReq.body).sort(), Object.keys(webReq.body).sort());
    assert.deepEqual(appReq.body, webReq.body);
  });

  test('format left off defaults to "text" on both — the website\'s format || \'text\'', async () => {
    const web = await website();
    const webCalls = withFetch(() => ok({ success: true, translated: 'Hola' }));
    await web.translateAssistantMessage('Hello', 'es', TRANSLATE_PROVIDER, undefined);
    webCalls.restore();
    const appCalls = withFetch(() => ok({ success: true, translated: 'Hola' }));
    await translateText('Hello', 'es');
    appCalls.restore();
    assert.equal(webCalls.sent[0].body.format, 'text');
    assert.equal(appCalls.sent[0].body.format, 'text');
  });

  test('the app\'s TRANSLATE_PROVIDER matches the website\'s own starting default', () => {
    const src = read('public/js/clinicalAssistant.js');
    assert.ok(src.includes("var translateProvider = 'libretranslate';"), 'the website default moved; TRANSLATE_PROVIDER needs the same change');
    assert.equal(TRANSLATE_PROVIDER, 'libretranslate');
  });

  test('the language list reuses the GET the website\'s refreshTranslateLanguages calls', async () => {
    const src = read('public/js/clinicalAssistant.js');
    assert.ok(src.includes("fetch('/api/clinical-assistant/translate/languages'"), 'the website\'s languages endpoint moved');
    const calls = withFetch(() => ok({ success: true, provider: 'libretranslate', languages: { libretranslate: ['es', 'fr'] } }));
    await translateLanguages();
    calls.restore();
    assert.equal(pathOf(calls.sent[0].url), '/api/clinical-assistant/translate/languages');
    assert.equal(calls.sent[0].method, 'GET');
  });
});

describe('patient take home (public/js/clinicalAssistant.js:2384-2439, inline — not exported, so pinned by source)', () => {
  test('generating one posts the same endpoint and field the website\'s openPatientTakehome does', async () => {
    const src = read('public/js/clinicalAssistant.js');
    assert.ok(src.includes("fetch('/api/clinical-assistant/patient-takehome', {"), 'the website\'s take-home endpoint moved');
    assert.ok(src.includes('body: JSON.stringify({ answer: lastAnswer })'), 'the website\'s take-home body field moved — generateTakehome needs the same change');

    const calls = withFetch(() => ok({ success: true, text: 'Take this medicine twice a day.' }));
    const r = await generateTakehome('Give amoxicillin 40mg/kg/day divided twice daily [1].');
    calls.restore();
    assert.equal(pathOf(calls.sent[0].url), '/api/clinical-assistant/patient-takehome');
    assert.equal(calls.sent[0].method, 'POST');
    assert.deepEqual(calls.sent[0].body, { answer: 'Give amoxicillin 40mg/kg/day divided twice daily [1].' });
    assert.equal(r.text, 'Take this medicine twice a day.');
  });

  test('emailing one posts the same endpoint and fields the website\'s Send button does', async () => {
    const src = read('public/js/clinicalAssistant.js');
    assert.ok(src.includes("fetch('/api/clinical-assistant/patient-takehome/email', {"), 'the website\'s take-home email endpoint moved');
    assert.ok(src.includes('body: JSON.stringify({ to: to, text: takehomeVisibleText() })'), 'the website\'s email body fields moved — emailTakehome needs the same change');

    const calls = withFetch(() => ok({ success: true }));
    const r = await emailTakehome('parent@example.test', 'Take this medicine twice a day.');
    calls.restore();
    assert.equal(pathOf(calls.sent[0].url), '/api/clinical-assistant/patient-takehome/email');
    assert.equal(calls.sent[0].method, 'POST');
    assert.deepEqual(calls.sent[0].body, { to: 'parent@example.test', text: 'Take this medicine twice a day.' });
    assert.equal(r.success, true);
  });
});
