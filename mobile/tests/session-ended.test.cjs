// A session the server ends (a password changed, an administrator's Sign out,
// a year gone by) keeps what the person had not sent on the phone, for their
// next sign-in; somebody else signing in meanwhile gets nothing of it
// (src/lib/kept.ts, src/lib/handover.ts). The real modules, on a fake phone.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };

const disk = new Map();
const storage = new Map();
stub('react-native', { Platform: { OS: 'ios' }, AppState: { currentState: 'active' } });
stub('expo', { requireOptionalNativeModule: () => null });
stub('expo-audio', { setAudioModeAsync: async () => {}, requestNotificationPermissionsAsync: async () => ({ granted: true }) });
stub('@react-native-community/netinfo', { __esModule: true, default: { addEventListener: () => () => {} } });
stub('@tanstack/react-query', { onlineManager: { setEventListener: () => {} } });
class Directory {
  constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; }
  create() {}
  list() { return [...disk.keys()].filter((u) => u.startsWith(this.uri)).map((u) => new File(u)); }
}
class File {
  constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; }
  get exists() { return disk.has(this.uri); }
  get name() { return this.uri.split('/').pop(); }
  info() { return this.exists ? { exists: true, size: disk.get(this.uri), modificationTime: 1 } : { exists: false }; }
  async move(dest) { disk.set(dest.uri, disk.get(this.uri)); disk.delete(this.uri); this.uri = dest.uri; }
  delete() { disk.delete(this.uri); }
  async bytes() { return new Uint8Array(4); }
}
const DOCS = 'file:///app/Documents/';
stub('expo-file-system', { Directory, File, Paths: { document: { uri: DOCS } } });
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: {
    getItem: async (k) => storage.get(k) ?? null,
    setItem: async (k, v) => { storage.set(k, v); },
    removeItem: async (k) => { storage.delete(k); },
    multiRemove: async (keys) => { for (const k of keys) storage.delete(k); },
    getAllKeys: async () => [...storage.keys()],
  },
});

stub('expo-crypto', { randomUUID: () => require('node:crypto').randomUUID() });
const { api, configure } = require('../src/lib/api.ts');
const kept = require('../src/lib/kept.ts');
const { holdSending, isOnline } = require('../src/lib/net.ts');
const recorder = require('../src/lib/recorder.ts');
const recordings = require('../src/lib/recordings.ts');
const drafts = require('../src/lib/scribe/drafts.ts');
const outbox = require('../src/lib/outbox.ts');
const { transcribeClip } = require('../src/lib/dictation.ts');
const { recoverInterrupted } = require('../src/lib/liveRecording.ts');
const { handOver, forgetExpired, forgetWork } = require('../src/lib/handover.ts');

const token = (id) => `h.${Buffer.from(JSON.stringify({ userId: id, iat: 1 })).toString('base64url')}.s`;
const file = (name) => { const uri = `${DOCS}${name}`; disk.set(uri, 90_000); return uri; };
// As lib/session.tsx does it: signed in, and the server ending the session.
const signIn = async (id) => {
  await handOver(kept.accountOf(token(id)));
  configure('https://example.test', token(id), () => {});
  kept.setSessionOn(true);
  holdSending(false);
  await settle();
};
const ended = async () => {
  holdSending(true);
  kept.setSessionOn(false);
  configure('https://example.test', '', () => {});
  await kept.setOwner({ id: kept.currentOwner(), endedAt: Date.now() });
  await drafts.flushDrafts();
};
let sent;
const refuses = () => { global.fetch = async (url, init) => { sent.push([url, init?.headers?.Authorization]); return { status: 503, ok: false, text: async () => '{}', json: async () => ({}) }; }; };

beforeEach(async () => {
  sent = [];
  refuses();
  holdSending(true);
  recorder.registerController(null);
  recorder.resetRecorderState();
  await forgetWork();
  storage.clear();
  disk.clear();
  await kept.setOwner(null);
  await signIn(1);
});

/** What person 1 has not sent: a draft, a recording, a note, a question half typed. */
async function work() {
  const d = drafts.newDraft('encounter', undefined, { label: 'Made-up visit', transcript: 'Words nobody has yet', dirty: true });
  await recordings.addRecording(file('ExpoAudio/visit.aac'), 'encounter', 60_000, 'r1', undefined, { draftId: d.id, target: 'transcript' });
  await outbox.send('POST', '/notes', { title: 'Made-up note', body: '<p>text</p>' }, { label: 'Save note' });
  storage.set('pa:draft:1:new', 'half a question');
  await settle();
  return d;
}
const onScreen = () => ({ drafts: drafts.getDrafts().map((d) => d.label), recordings: recordings.getRecordings().map((r) => r.id), waiting: outbox.pending() });

test('the account is read from the session token itself', () => {
  assert.equal(kept.accountOf(token(27)), '27');
  assert.equal(kept.accountOf('test-token'), null);
  assert.equal(kept.accountOf(''), null);
});

test('a session ended: nothing is sent, nothing is lost, and the same person finds it all, after a restart too', async () => {
  const d = await work();
  await ended();
  sent = [];
  await recordings.processRecordings();
  await outbox.flush();
  assert.equal(isOnline(), false);
  assert.deepEqual(sent, [], 'nothing goes to the server with nobody signed in');
  assert.deepEqual([JSON.parse(storage.get(`pa:scribeDraft:${d.id}`)).transcript, disk.has(`${DOCS}recordings/r1.aac`)], ['Words nobody has yet', true]);
  await signIn(1);
  assert.deepEqual(onScreen(), { drafts: ['Made-up visit'], recordings: ['r1'], waiting: 1 });
  assert.equal(storage.get('pa:draft:1:new'), 'half a question');
  assert.ok(sent.some(([url, auth]) => /notes/.test(url) && auth === `Bearer ${token(1)}`), 'and it goes by itself');
  // The app started again: read from the phone's storage.
  recordings.dropRecordings(); drafts.dropDrafts(); outbox.dropOutbox();
  await Promise.all([recordings.reloadRecordings(), drafts.reloadDrafts(), outbox.reloadOutbox()]);
  assert.deepEqual(onScreen(), { drafts: ['Made-up visit'], recordings: ['r1'], waiting: 1 });
});

test('somebody else signing in sees none of it, loses none of theirs to it, and the first person gets it back', async () => {
  await work();
  await ended();
  await signIn(2);
  assert.deepEqual(onScreen(), { drafts: [], recordings: [], waiting: 0 });
  const readByTheApp = [...storage].filter(([k]) => !k.startsWith('pa:kept:1:')).map(([k, v]) => `${k} ${v}`).join('\n');
  assert.doesNotMatch(readByTheApp, /Made-up|nobody has yet|half a question|"r1"/);
  assert.equal(disk.has(`${DOCS}recordings/r1.aac`), true, 'the audio waits where it was');
  drafts.newDraft('soap', undefined, { label: 'The second person\'s', transcript: 'x', dirty: true });
  // They sign out by choice: theirs goes, the first person's does not.
  await forgetWork();
  await kept.setOwner(null);
  await signIn(1);
  assert.deepEqual(onScreen(), { drafts: ['Made-up visit'], recordings: ['r1'], waiting: 1 });
  assert.equal([...storage.keys()].some((k) => k.startsWith('pa:kept:')), false);
});

test('two people\'s ended sessions are kept apart', async () => {
  await work();
  await ended();
  await signIn(2);
  drafts.newDraft('soap', undefined, { label: 'Second', transcript: 'x', dirty: true });
  await ended();
  await signIn(1);
  assert.deepEqual(onScreen().drafts, ['Made-up visit']);
  await ended();
  await signIn(2);
  assert.deepEqual(onScreen(), { drafts: ['Second'], recordings: [], waiting: 0 });
});

test('an upload still going when the phone changes hands adds nothing to the next person\'s list, and the recording is kept', async () => {
  let answer;
  global.fetch = () => new Promise((resolve) => { answer = () => resolve({ status: 200, ok: true, json: async () => ({ success: true, text: 'the first person\'s visit' }) }); });
  await recordings.addRecording(file('ExpoAudio/slow.aac'), 'encounter', 60_000, 'slow');
  await settle();
  await ended();
  refuses();
  await signIn(2);
  answer();
  await settle();
  assert.deepEqual(onScreen().recordings, []);
  assert.doesNotMatch(storage.get('pa:recordings') || '', /slow|first person/);
  assert.equal(disk.has(`${DOCS}recordings/slow.aac`), true);
  await ended();
  await signIn(1);
  assert.deepEqual(onScreen().recordings, ['slow']);
});

test('a recording going on: the same person signs in over it; for somebody else it is stopped and saved first, or they stay out', async () => {
  let saves = true;
  let stops = 0;
  recorder.registerController({
    start: async () => true, pauseResume() {}, discard: async () => {},
    stop: async () => {
      stops += 1;
      if (!saves) { recorder.pushRecorderState({ phase: 'unsaved' }); return undefined; }
      await recordings.addRecording(file('ExpoAudio/live.aac'), 'encounter', 60_000, 'live');
      recorder.resetRecorderState();
      return 'live';
    },
  });
  recorder.pushRecorderState({ phase: 'recording', kind: 'encounter' });
  await ended();
  await signIn(1);
  assert.deepEqual([stops, recorder.isRecorderActive()], [0, true], 'it goes on');

  await ended();
  saves = false;
  await assert.rejects(handOver('2'), /not saved yet/);
  assert.equal((await kept.readOwner()).id, '1');
  saves = true;
  await signIn(2);
  assert.deepEqual(onScreen().recordings, []);
  await ended();
  await signIn(1);
  assert.deepEqual(onScreen().recordings, ['live']);
});

test('a dictation cut off by the end of the session goes into its own person\'s Scribe list', async () => {
  await ended();
  sent = [];
  await assert.rejects(transcribeClip(file('ExpoAudio/note.aac'), 'notes', 5_000, 'dict'), /You were signed out\. The recording is kept in Scribe's list/);
  assert.deepEqual([sent, onScreen().recordings], [[], ['dict']]);
  await signIn(2);
  assert.deepEqual(onScreen().recordings, []);
});

test('a recording noted for a person not signed in is not tidied away, and is found when they are', async () => {
  file('ExpoAudio/cut-off.aac');
  storage.set('pa:recording-live', JSON.stringify([{ v: 1, id: 'cut', name: 'cut-off.aac', uri: '', kind: 'encounter', startedAt: 1 }]));
  await ended();
  await signIn(2);
  await recoverInterrupted({ signedIn: true });
  assert.deepEqual([disk.has(`${DOCS}ExpoAudio/cut-off.aac`), onScreen().recordings], [true, []]);
  await ended();
  await signIn(1);
  await recoverInterrupted({ signedIn: true });
  assert.deepEqual(onScreen().recordings, ['cut']);
});

test('put aside half-way when the app was killed: the same person still gets everything', async () => {
  const d = await work();
  await ended();
  // Killed after one of the two items had been moved for person 2's sign-in.
  storage.set(`pa:kept:1:pa:scribeDraft:${d.id}`, storage.get(`pa:scribeDraft:${d.id}`));
  storage.delete(`pa:scribeDraft:${d.id}`);
  storage.set('pa:kept:1:pa:recordings', storage.get('pa:recordings'));
  await signIn(1);
  assert.deepEqual(onScreen(), { drafts: ['Made-up visit'], recordings: ['r1'], waiting: 1 });
});

test('thirty days after the session ended it goes, audio and all; before that it stays', async () => {
  await work();
  await ended();
  await signIn(2);
  await forgetExpired(Date.now() + 29 * 24 * 3600_000);
  assert.equal(disk.has(`${DOCS}recordings/r1.aac`), true);
  await forgetExpired(Date.now() + 31 * 24 * 3600_000);
  assert.equal(disk.has(`${DOCS}recordings/r1.aac`), false);
  assert.equal([...storage.keys()].some((k) => k.startsWith('pa:kept:')), false);
  assert.equal((await kept.readOwner()).id, '2', 'the one signed in is not touched');
});

test('an answer to a request of the session before does not end the new one', async () => {
  let ends = 0;
  let answer;
  global.fetch = () => new Promise((resolve) => { answer = () => resolve({ status: 401, ok: false, text: async () => '{}' }); });
  configure('https://example.test', token(1), () => { ends += 1; });
  const late = api.get('/notes');
  configure('https://example.test', token(2), () => { ends += 1; });
  answer();
  await assert.rejects(late, { status: 401 });
  assert.equal(ends, 0);
});

test('Android keeps the app out of phone backups', () => {
  const { expo } = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8'));
  assert.equal(expo.android.allowBackup, false);
});
