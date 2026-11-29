// A recording going up (src/lib/recordings.ts, src/lib/api.ts upload with
// onProgress): how much has gone is heard as it goes — "Uploading 64%" —
// kept in memory only, and the recording is sent under the website's module
// for its note. A transcription the server couldn't do leaves its backupId on
// the recording, so the next try sends retry_of (no second server copy) and
// Use server backup has something to use. Without a working XMLHttpRequest
// the upload still goes, by fetch.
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
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); } },
});
let online = false;
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => online, onOnlineChange: () => () => {} });
stub(path.join(__dirname, '../src/lib/filePart.ts'), { filePart: (uri, name, type) => ({ name, type, bytes: async () => new Uint8Array() }) });

// A phone's XMLHttpRequest: each request reports its upload in steps, then the server's answer.
const sent = [];
let answer = { status: 200, body: { text: 'the visit, told back', backupId: 11 } };
let progressSeen = [];
global.XMLHttpRequest = class {
  constructor() { this.upload = {}; this.headers = {}; }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send(form) {
    const parts = {};
    for (const [k, v] of form._parts || []) parts[k] = v;
    sent.push({ url: this.url, parts, headers: this.headers });
    setImmediate(() => {
      for (const loaded of [0.25, 0.64, 1]) {
        this.upload.onprogress?.({ lengthComputable: true, loaded: loaded * 100, total: 100 });
        progressSeen.push(recordings.getUploadProgress());
      }
      this.status = answer.status;
      this.responseText = JSON.stringify(answer.body);
      this.onload();
    });
  }
};
// React Native's FormData keeps its parts in _parts; enough of it for the request above.
global.FormData = class { constructor() { this._parts = []; } append(k, v) { this._parts.push([k, v]); } };

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});
const recordings = require('../src/lib/recordings.ts');
const settle = () => new Promise((r) => setImmediate(r));

test('the upload\'s progress is heard as it goes, kept in memory only, and gone once it is back', async () => {
  await settle();
  online = true;
  await recordings.addRecording('file:///app/Caches/a.m4a', 'encounter', 60_000, 'up-1', 'sickvisit', { draftId: 'd1', target: 'transcript', module: 'sick' });
  await recordings.processRecordings();
  assert.deepEqual(progressSeen.map((p) => p['up-1']), [0.25, 0.64, 1]);
  assert.deepEqual(recordings.getUploadProgress(), {});
  assert.ok(!String(stored.get('pa:recordings')).includes('0.64'), 'progress is never written to the phone');
  const r = recordings.getRecording('up-1');
  assert.equal(r.status, 'ready');
  assert.equal(r.transcript, 'the visit, told back');
  assert.equal(r.draftId, 'd1');
  assert.equal(r.target, 'transcript');
  // The phone's own XMLHttpRequest reads the file by its uri, with the session and the website's module.
  assert.deepEqual(sent[0].parts.audio, { uri: 'file:///app/Documents/recordings/up-1.m4a', name: 'up-1.m4a', type: 'audio/mp4' });
  assert.equal(sent[0].parts.module, 'sick');
  assert.equal(sent[0].headers.Authorization, 'Bearer test-token');
});

test('a transcription the server couldn\'t do keeps its backupId, and the next try sends retry_of', async () => {
  online = true;
  answer = { status: 500, body: { error: 'LiteLLM /audio/transcriptions 502', backupId: 42 } };
  await recordings.addRecording('file:///app/Caches/b.m4a', 'dictation', 30_000, 'up-2', 'hpi', { draftId: 'd2', module: 'dictation' });
  await recordings.processRecordings();
  const failed = recordings.getRecording('up-2');
  assert.equal(failed.status, 'waiting', 'a server error is tried again by itself');
  assert.equal(failed.error, 'LiteLLM /audio/transcriptions 502');
  assert.equal(failed.backupId, 42);
  answer = { status: 200, body: { text: 'dictated words', backupId: 42 } };
  await recordings.retryRecording('up-2');
  assert.equal(sent.at(-1).parts.retry_of, '42');
  assert.equal(recordings.getRecording('up-2').transcript, 'dictated words');
});

test('a recording from before the redesign is sent under the module its kind always had', async () => {
  answer = { status: 200, body: { text: 'old words' } };
  await recordings.addRecording('file:///app/Caches/c.m4a', 'dictation', 30_000, 'up-3');
  await recordings.processRecordings();
  assert.equal(sent.at(-1).parts.module, 'dictation');
});

test('with no XMLHttpRequest that can reach the server, the upload goes by fetch without progress', async () => {
  const realXhr = global.XMLHttpRequest;
  global.XMLHttpRequest = class extends realXhr { send() { setImmediate(() => this.onerror()); } };
  let fetched = 0;
  global.fetch = async () => { fetched += 1; return { ok: true, status: 200, json: async () => ({ text: 'by fetch' }) }; };
  await recordings.addRecording('file:///app/Caches/d.m4a', 'encounter', 30_000, 'up-4', undefined, { module: 'encounter' });
  await recordings.processRecordings();
  assert.equal(fetched, 1);
  assert.equal(recordings.getRecording('up-4').transcript, 'by fetch');
  global.XMLHttpRequest = realXhr;
});

// Scribe records ADTS (src/lib/voice.ts SCRIBE_VOICE, so a recording cut off
// by a kill is still whole): it goes up as what it is, by either way up, and
// the server makes it an .m4a before the speech service sees it.
test('a Scribe recording (.aac) goes as <id>.aac, audio/aac, by XMLHttpRequest and by fetch; an .m4a as before', async () => {
  answer = { status: 200, body: { text: 'adts words' } };
  await recordings.addRecording('file:///app/Documents/ExpoAudio/recording-1.aac', 'encounter', 30_000, 'up-5', undefined, { module: 'encounter' });
  await recordings.processRecordings();
  assert.deepEqual(sent.at(-1).parts.audio, { uri: 'file:///app/Documents/recordings/up-5.aac', name: 'up-5.aac', type: 'audio/aac' });
  assert.equal(recordings.getRecording('up-5').transcript, 'adts words');

  const realXhr = global.XMLHttpRequest;
  const realFormData = global.FormData;
  global.XMLHttpRequest = class extends realXhr { send() { setImmediate(() => this.onerror()); } };
  const byFetch = [];
  global.fetch = async (url, init) => { byFetch.push(Object.fromEntries(init.body._parts)); return { ok: true, status: 200, json: async () => ({ text: 'by fetch' }) }; };
  try {
    await recordings.addRecording('file:///app/Documents/ExpoAudio/recording-2.aac', 'encounter', 30_000, 'up-6', undefined, { module: 'encounter' });
    await recordings.addRecording('file:///app/Caches/e.m4a', 'encounter', 30_000, 'up-7', undefined, { module: 'encounter' });
    // The queue's run already going took the first; the next run takes the second.
    await recordings.processRecordings();
    await recordings.processRecordings();
  } finally {
    global.XMLHttpRequest = realXhr;
    global.FormData = realFormData;
  }
  assert.deepEqual(byFetch.map((p) => [p.audio.name, p.audio.type]), [['up-6.aac', 'audio/aac'], ['up-7.m4a', 'audio/mp4']]);
});
