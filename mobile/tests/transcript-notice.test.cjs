// A recording transcribed while the app is away says so with a notification
// posted by the phone (src/lib/transcriptNotice.ts decides, lib/notifications.ts
// posts): "Transcript ready" or "Couldn't transcribe", only when the app isn't
// on screen, and tapping it opens that recording. It never writes the note:
// the clinician reviews the transcript and taps "Write the … note" as always.
// Permission is asked once, the first time a recording is stopped with the
// app on screen, and a no is never asked again.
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
class Directory {
  constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; }
  create() {}
}
class File {
  constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; }
  async move(dest) { this.uri = dest.uri; }
  delete() {}
  bytes() { return new Uint8Array([1, 2, 3]); }
}
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' } } });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); } },
});
let online = false;
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => online, onOnlineChange: () => () => {} });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});

// The server, by what the next /transcribe should answer.
let answer = { status: 200, body: { text: 'Mother reports fever for two days.' } };
const sent = [];
global.fetch = async (url, opts = {}) => {
  sent.push({ path: url.replace('https://example.test/api', ''), method: opts.method });
  return { ok: answer.status < 400, status: answer.status, json: async () => answer.body, text: async () => JSON.stringify(answer.body) };
};

const { noticeFor, shouldAskPermission, recordingFromNotice, setNoticeHandlers } = require('../src/lib/transcriptNotice.ts');
const { stamp } = require('../src/lib/format.ts');
const recordings = require('../src/lib/recordings.ts');
const settle = () => new Promise((resolve) => setImmediate(resolve));

const AT = new Date(2026, 9, 8, 14, 5).getTime();
const rec = (over = {}) => ({ id: 'r1', kind: 'encounter', at: AT, status: 'ready', ...over });

describe('what the notice says, and when there is one', () => {
  test('a transcript ready while the app is in the background: the note it becomes and when it was recorded', () => {
    const n = noticeFor(rec({ noteType: 'sickvisit' }), 'background');
    assert.deepEqual(n, { id: 'rec-r1', title: 'Transcript ready', body: `Sick Visit · ${stamp(AT)}`, rec: 'r1' });
    assert.equal(stamp(AT), '8 Oct 14:05');
  });

  test('a recording from before the note was chosen is the HPI, by what was recorded', () => {
    assert.equal(noticeFor(rec(), 'background').body, 'Encounter HPI · 8 Oct 14:05');
    assert.equal(noticeFor(rec({ kind: 'dictation' }), 'inactive').body, 'Dictation HPI · 8 Oct 14:05');
    assert.equal(noticeFor(rec({ kind: 'dictation', noteType: 'soap' }), 'background').body, 'SOAP Note · 8 Oct 14:05');
  });

  test('a Scribe recording is named by the note its module says, the website\'s names', () => {
    assert.equal(noticeFor(rec({ module: 'hospital-hp', noteType: 'hpi' }), 'background').body, 'Hospital Course · 8 Oct 14:05');
    assert.equal(noticeFor(rec({ module: 'shadess' }), 'background').body, 'Well Visit · 8 Oct 14:05');
    assert.equal(noticeFor(rec({ module: 'sick', noteType: 'sickvisit' }), 'background').body, 'Sick Visit · 8 Oct 14:05');
  });

  test('one that failed says so, and that a tap is the way to try again', () => {
    const n = noticeFor(rec({ status: 'failed', noteType: 'ed' }), 'background');
    assert.equal(n.title, "Couldn't transcribe");
    assert.equal(n.body, 'ED Encounter · 8 Oct 14:05 — tap to try again');
    assert.equal(n.rec, 'r1');
  });

  test('nothing while the app is on screen: Scribe and the Record screen already show it', () => {
    assert.equal(noticeFor(rec(), 'active'), null);
    assert.equal(noticeFor(rec({ status: 'failed' }), 'active'), null);
  });

  test('nothing for a recording still waiting or being sent, or one that is gone', () => {
    assert.equal(noticeFor(rec({ status: 'waiting' }), 'background'), null);
    assert.equal(noticeFor(rec({ status: 'sending' }), 'background'), null);
    assert.equal(noticeFor(undefined, 'background'), null);
  });

  test('the notice never carries the transcript or the note, and never claims a note was written', () => {
    const r = rec({ transcript: 'Mother reports fever for two days.', note: 'HPI: ...' });
    for (const status of ['ready', 'failed']) {
      const n = noticeFor({ ...r, status }, 'background');
      assert.doesNotMatch(`${n.title} ${n.body}`, /fever|HPI:|written|wrote|note is ready/i);
    }
  });

  test('one notice per recording: a later one for it replaces the earlier', () => {
    assert.equal(noticeFor(rec({ status: 'failed' }), 'background').id, noticeFor(rec(), 'background').id);
  });

  test('a tapped notice opens only one of our recordings', () => {
    assert.equal(recordingFromNotice({ rec: 'm8x2k-41' }), 'm8x2k-41');
    assert.equal(recordingFromNotice({ rec: '../../signin' }), undefined);
    assert.equal(recordingFromNotice({ url: '/record?rec=x' }), undefined);
    assert.equal(recordingFromNotice(null), undefined);
    assert.equal(recordingFromNotice({ rec: 42 }), undefined);
  });
});

describe('asking for permission', () => {
  const ask = (over) => shouldAskPermission({ status: 'undetermined', canAskAgain: true, askedBefore: false, appState: 'active', ...over });

  test('the first time a recording is stopped, on screen, with the phone never asked', () => {
    assert.equal(ask({}), true);
  });

  test('never twice, and never when the phone has its answer already', () => {
    assert.equal(ask({ askedBefore: true }), false);
    assert.equal(ask({ status: 'granted' }), false);
    assert.equal(ask({ status: 'denied' }), false);
    assert.equal(ask({ canAskAgain: false }), false);
  });

  test('never from the background (a recording stopped at its time limit with the phone locked)', () => {
    assert.equal(ask({ appState: 'background' }), false);
    assert.equal(ask({ appState: 'inactive' }), false);
  });
});

describe('recordings call the doors as transcription finishes', () => {
  let settled;
  let saved;
  beforeEach(() => {
    settled = [];
    saved = 0;
    setNoticeHandlers({ settled: (r) => settled.push(r), saved: () => { saved++; } });
  });

  test('stopping a recording (it is kept on the phone) is the moment to ask', async () => {
    await settle();
    online = false;
    await recordings.addRecording('file:///app/Caches/a.m4a', 'encounter', 30_000, 'r-saved', 'hpi');
    assert.equal(saved, 1);
    assert.equal(settled.length, 0, 'offline: it waits, nothing has finished');
  });

  test('a transcript back from the server: the recording, ready, and no note written', async () => {
    online = true;
    answer = { status: 200, body: { text: 'Mother reports fever for two days.' } };
    sent.length = 0;
    await recordings.addRecording('file:///app/Caches/b.m4a', 'encounter', 30_000, 'r-ready', 'sickvisit');
    await recordings.processRecordings();
    const mine = settled.filter((r) => r.id === 'r-ready');
    assert.equal(mine.length, 1);
    assert.equal(mine[0].status, 'ready');
    assert.equal(mine[0].noteType, 'sickvisit');
    // Only the transcription was asked for: no note endpoint, no note kept.
    assert.ok(sent.every((s) => s.path === '/transcribe'), JSON.stringify(sent));
    assert.equal(recordings.getRecording('r-ready').note, undefined);
  });

  test('nothing heard, or the server refusing it: failed, and said so', async () => {
    online = true;
    answer = { status: 200, body: { text: '   ' } };
    await recordings.addRecording('file:///app/Caches/c.m4a', 'dictation', 30_000, 'r-empty');
    await recordings.processRecordings();
    answer = { status: 400, body: { error: 'Unsupported audio' } };
    await recordings.addRecording('file:///app/Caches/d.m4a', 'dictation', 30_000, 'r-refused');
    await recordings.processRecordings();
    const failed = settled.filter((r) => r.status === 'failed').map((r) => r.id).sort();
    assert.deepEqual(failed, ['r-empty', 'r-refused']);
  });

  test('the server busy, or no connection: it waits to be sent again, with nothing to tell', async () => {
    online = true;
    answer = { status: 503, body: { error: 'Busy' } };
    await recordings.addRecording('file:///app/Caches/e.m4a', 'encounter', 30_000, 'r-busy');
    await recordings.processRecordings();
    assert.equal(recordings.getRecording('r-busy').status, 'waiting');
    assert.equal(settled.filter((r) => r.id === 'r-busy').length, 0);
    await recordings.removeRecording('r-busy');
  });

  test('signed out (no handlers): transcription carries on exactly as before', async () => {
    setNoticeHandlers(null);
    online = true;
    answer = { status: 200, body: { text: 'Dictated.' } };
    await recordings.addRecording('file:///app/Caches/f.m4a', 'dictation', 30_000, 'r-alone');
    await recordings.processRecordings();
    assert.equal(recordings.getRecording('r-alone').status, 'ready');
    assert.equal(settled.length, 0);
    assert.equal(saved, 0);
  });

  test('a handler that throws never costs the transcript', async () => {
    setNoticeHandlers({ settled: () => { throw new Error('no notifications'); }, saved: () => { throw new Error('no'); } });
    online = true;
    answer = { status: 200, body: { text: 'Still here.' } };
    await recordings.addRecording('file:///app/Caches/g.m4a', 'dictation', 30_000, 'r-throws');
    await recordings.processRecordings();
    assert.equal(recordings.getRecording('r-throws').status, 'ready');
    assert.equal(recordings.getRecording('r-throws').transcript, 'Still here.');
  });
});
