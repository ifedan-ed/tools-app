// A Scribe recording survives the app being swiped away, killed or crashing,
// or the phone restarting. Scribe records ADTS (src/lib/voice.ts
// SCRIBE_VOICE), whole up to its last frame whenever it stops; the recording
// is noted on the phone before its first sound (src/lib/liveRecording.ts),
// and at the next launch, once sign-in has been read, it is queued as if Stop
// had been tapped: for its note and target, with its length read from the
// file's size and its time from the file's last write, and "Saved the earlier
// recording; it's being transcribed" said once.
//
// The real RecorderProvider, mic.ts, recorder.ts, recordings.ts and
// liveRecording.ts run on just enough of React (as in one-recording.test.cjs)
// over a phone whose storage and files outlive a kill: a kill drops the
// running code without any clean-up and loads it all afresh, keeping only
// what was on the phone.
//
// The dictations that survive a kill (a form's Dictate and Listen in, My
// Notes' dictation: src/lib/useDictation.ts `survives`) record the same way,
// with the real useDictation.ts and dictation.ts, and one found after a kill
// goes into Scribe's list as a dictation that could not be sent does: at the
// end of this file.
require('./ts-hook.cjs');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../src');
const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const LIVE = 'pa:recording-live';
const QUEUE = 'pa:recordings';
const SAVED = "Saved the earlier recording; it's being transcribed";
// What the app logs (a refused format, say), kept to look at rather than printed.
const warnings = [];
console.warn = (...args) => warnings.push(args.map(String).join(' '));

// --- just enough of React (one-recording.test.cjs) --------------------------
let hooks = null;
stub('react', {
  useRef: (initial) => hooks.useRef(initial),
  useState: (initial) => hooks.useState(initial),
  useEffect: (effect, deps) => hooks.useEffect(effect, deps),
  useSyncExternalStore: (subscribe, get) => get(),
});
const mounted = [];
function mount(component) {
  const slots = [];
  let at = 0;
  let effects = [];
  let alive = true;
  const own = {
    useRef: (initial) => { const k = at++; if (!slots[k]) slots[k] = { current: initial }; return slots[k]; },
    useState: (initial) => {
      const k = at++;
      if (!slots[k]) {
        const slot = { value: typeof initial === 'function' ? initial() : initial };
        slot.set = (next) => {
          const value = typeof next === 'function' ? next(slot.value) : next;
          if (Object.is(value, slot.value)) return;
          slot.value = value;
          if (alive) view.render();
        };
        slots[k] = slot;
      }
      return [slots[k].value, slots[k].set];
    },
    useEffect: (effect, deps) => {
      const k = at++;
      const was = slots[k];
      if (was && deps && was.deps && deps.every((d, j) => Object.is(d, was.deps[j]))) return;
      const slot = { deps, cleanup: was?.cleanup };
      slots[k] = slot;
      effects.push(() => { if (typeof slot.cleanup === 'function') slot.cleanup(); slot.cleanup = effect(); });
    },
  };
  const view = {
    render() {
      if (!alive) return;
      const outer = hooks;
      hooks = own;
      at = 0;
      effects = [];
      try { component(); } finally { hooks = outer; }
      const run = effects;
      effects = [];
      for (const effect of run) effect();
    },
    // React taking the component away: every clean-up runs.
    unmount() {
      if (!alive) return;
      alive = false;
      for (const slot of slots) if (slot && typeof slot.cleanup === 'function') slot.cleanup();
    },
    // The process killed: nothing runs at all.
    kill() { alive = false; },
  };
  view.render();
  mounted.push(view);
  return view;
}

// --- the phone: storage and files outlive a kill ------------------------------
const phone = {};
// AppState: whether the app is in front (a dictation's screen taken down with the app away keeps its note).
const reactNative = { Platform: { OS: 'ios' }, AppState: { currentState: 'active' } };
stub('react-native', reactNative);

const storage = new Map();
const storageLog = [];
// `phone.unreadable`: keys whose next read fails once (the phone's storage
// failing for a moment); `phone.full`: keys the phone refuses to write (Android's
// storage is capped at 6 MB, and a larger value no longer fits), while removing
// still works.
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: {
    getItem: async (k) => {
      if (phone.unreadable?.delete(k)) throw new Error('database or disk I/O error');
      return storage.get(k) ?? null;
    },
    setItem: async (k, v) => {
      if (phone.full?.has(k)) throw new Error('database or disk is full (code 13 SQLITE_FULL)');
      storageLog.push(['set', k]); storage.set(k, v);
    },
    removeItem: async (k) => { storageLog.push(['remove', k]); storage.delete(k); },
    getAllKeys: async () => [...storage.keys()],
  },
});

// Files by path, each with its size and last write; folders that were made.
const disk = new Map();
const dirs = new Set();
const moves = [];
const pathOf = (uri) => String(uri).replace(/^file:\/*/, '/').replace(/\/+$/, '');
const joinUri = (at) => at.map((x) => (typeof x === 'string' ? x : x.uri))
  .map((s, i) => (i === 0 ? s.replace(/\/+$/, '') : s.replace(/^\/+|\/+$/g, ''))).join('/');
class File {
  constructor(...at) { this.uri = joinUri(at); }
  get exists() { return disk.has(pathOf(this.uri)); }
  get name() { return pathOf(this.uri).split('/').pop(); }
  info() {
    const f = disk.get(pathOf(this.uri));
    return f ? { exists: true, uri: this.uri, size: f.size, modificationTime: f.mtime } : { exists: false, uri: this.uri };
  }
  async move(dest) {
    if (phone.moveFails) throw new Error("The recording didn't save");
    const f = disk.get(pathOf(this.uri));
    if (!f) throw new Error(`No file at ${this.uri}`);
    disk.delete(pathOf(this.uri));
    disk.set(pathOf(dest.uri), f);
    moves.push([this.uri, dest.uri]);
    this.uri = dest.uri;
  }
  delete() { if (!disk.delete(pathOf(this.uri))) throw new Error(`No file at ${this.uri}`); }
}
class Directory {
  constructor(...at) { this.uri = `${joinUri(at)}/`; }
  get exists() { const p = pathOf(this.uri); return dirs.has(p) || [...disk.keys()].some((k) => k.startsWith(`${p}/`)); }
  create() { dirs.add(pathOf(this.uri)); }
  list() {
    const p = `${pathOf(this.uri)}/`;
    return [...disk.keys()].filter((k) => k.startsWith(p) && !k.slice(p.length).includes('/')).map((k) => new File(`file://${k}`));
  }
}
const DOCS = 'file:///phone/Documents';
const CACHES = 'file:///phone/Caches';
stub('expo-file-system', { File, Directory, Paths: { document: { uri: `${DOCS}/` }, cache: { uri: `${CACHES}/` } } });
const filesIn = (dir) => [...disk.keys()].filter((k) => k.startsWith(`${pathOf(dir)}/`)).map((k) => k.slice(pathOf(dir).length + 1)).sort();
const scribeDir = () => `${DOCS}/${reactNative.Platform.OS === 'ios' ? 'ExpoAudio' : 'Audio'}`;

// Folders left out of iCloud and computer backups (modules/no-backup).
const excluded = [];
stub('expo', { requireOptionalNativeModule: (name) => (name === 'NoBackup' ? { exclude: (uri) => { excluded.push(uri); return true; } } : null) });

// expo-audio's recorder, as its source has it: prepared with options it makes
// a new file (in the documents folder for directory "document", else the
// cache: "ExpoAudio" on an iPhone, "Audio" on Android); its hook lets it go
// when the component goes. speak(ms) writes that much sound to its file.
// mediaReset(): an iPhone's media services reset mid-recording — expo-audio's
// handleMediaServicesReset prepares it afresh with the same options, on a new
// file, and its clock starts again (ios/AudioRecorder.swift).
let files = 0;
class Recorder {
  constructor(options) { this.options = options; this.state = 'idle'; this.uri = null; this.ms = 0; phone.recorders.push(this); }
  async prepareToRecordAsync(options) {
    phone.prepares.push(options);
    if (options?.extension === '.aac' && phone.refuseAdts) throw new Error('Failed to prepare recorder');
    this.current = options || this.options;
    this.newFile();
  }
  newFile() {
    const o = this.current;
    const folder = reactNative.Platform.OS === 'ios' ? 'ExpoAudio' : 'Audio';
    this.uri = `${o.directory === 'document' ? DOCS : CACHES}/${folder}/recording-${++files}${o.extension}`;
    disk.set(pathOf(this.uri), { size: 0, mtime: Date.now() });
    this.state = 'prepared';
    this.ms = 0;
  }
  mediaReset() { this.newFile(); }
  record() {
    if (phone.recordFails) throw new Error('Recording not allowed on iOS');
    // What the phone had noted at the first sound.
    this.noted = storage.get(LIVE) ?? null;
    if (this.state === 'prepared' || this.state === 'paused') this.state = 'recording';
  }
  pause() { if (this.state === 'recording') this.state = 'paused'; }
  // `phone.stopWait`: a stop that takes its time (an iPhone's often 100 ms or more), finishing when it settles.
  async stop() { if (phone.stopWait) await phone.stopWait; if (this.state === 'recording' || this.state === 'paused') this.state = 'stopped'; }
  release() { this.released = true; this.state = 'released'; }
  getStatus() { return { isRecording: this.state === 'recording', durationMillis: this.ms }; }
  speak(ms, at = Date.now()) {
    const f = disk.get(pathOf(this.uri));
    f.size += Math.round(ms * 8.4);
    f.mtime = at;
    this.ms += ms;
  }
}
stub('expo-audio', {
  useAudioRecorder: (options) => {
    const ref = hooks.useRef(null);
    if (!ref.current) ref.current = new Recorder(options);
    hooks.useEffect(() => () => ref.current.release(), []);
    return ref.current;
  },
  useAudioRecorderState: (recorder) => recorder.getStatus(),
  requestRecordingPermissionsAsync: async () => ({ granted: phone.micAllowed !== false }),
  requestNotificationPermissionsAsync: async () => ({ granted: true }),
  setAudioModeAsync: async (mode) => { phone.modes.push(mode); },
  AudioQuality: { HIGH: 96 },
  IOSOutputFormat: { MPEG4AAC: 'aac ' },
});
stub('expo-keep-awake', { activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} });
// No connection: a queued recording waits, so the queue can be read. A
// dictation asks once, as it starts (`phone.online`), and is sent at its Stop
// straight away (lib/dictation.ts transcribeClip): `phone.upload` answers.
stub(path.join(SRC, 'lib/net.ts'), { isOnline: () => !!phone.online, onOnlineChange: () => () => {} });
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
stub(path.join(SRC, 'lib/api.ts'), {
  ApiError,
  upload: async (to, form) => { if (!phone.upload) throw new ApiError(0, 'No connection — check your network'); return phone.upload(to, form); },
});
// A form as sent: its parts, to look at.
global.FormData = class { constructor() { this.parts = []; } append(name, value) { this.parts.push([name, value]); } };
stub(path.join(SRC, 'lib/filePart.ts'), { filePart: (uri, name, type) => ({ uri, name, type }) });
let keys = 0;
stub(path.join(SRC, 'lib/chats.ts'), { newKey: () => `rec-${++keys}` });
let toasts = [];
stub(path.join(SRC, 'components/ui.tsx'), { useToast: () => (message) => toasts.push(message) });

const REAL = ['lib/busy.ts', 'lib/mic.ts', 'lib/recorder.ts', 'lib/recordings.ts', 'lib/liveRecording.ts', 'lib/voice.ts', 'components/RecorderProvider.tsx',
  'lib/dictation.ts', 'lib/useDictation.ts']
  .map((f) => path.join(SRC, f));
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };

/** The app starting: everything loaded afresh, the provider mounted as app/_layout.tsx mounts it
 * (sign-in read: `ready`). `phoneKept`: the phone's storage and files are as they were (a relaunch). */
function launch({ os = 'ios', signedIn = true, ready = true, phoneKept = false } = {}) {
  for (const file of REAL) delete require.cache[file];
  if (!phoneKept) {
    disk.clear(); dirs.clear(); storage.clear(); keys = 0; files = 0;
  }
  storageLog.length = 0;
  moves.length = 0;
  excluded.length = 0;
  toasts = [];
  Object.assign(phone, {
    modes: [], prepares: [], recorders: [], refuseAdts: false, recordFails: false, moveFails: false, micAllowed: true, unreadable: new Set(), full: new Set(),
    online: false, upload: null, stopWait: null,
  });
  reactNative.Platform.OS = os;
  reactNative.AppState.currentState = 'active';
  const app = {};
  app.busy = require(REAL[0]);
  app.mic = require(REAL[1]);
  app.store = require(REAL[2]);
  app.recordings = require(REAL[3]);
  app.live = require(REAL[4]);
  app.voice = require(REAL[5]);
  const { RecorderProvider } = require(REAL[6]);
  app.mountProvider = (props = { ready, signedIn }) => {
    app.view = mount(() => RecorderProvider(props));
    app.recorder = phone.recorders.at(-1);
  };
  app.mountProvider();
  app.start = async (kind = 'encounter', note = 'sickvisit', to = { draftId: 'd1', target: 'transcript', module: 'sick' }) => {
    const started = await app.store.startRecording(kind, note, to);
    await settle();
    app.view.render();
    return started;
  };
  app.stop = async () => { const id = await app.store.stopRecording(); await settle(); return id; };
  app.queue = () => JSON.parse(storage.get(QUEUE) || '[]');
  app.noted = () => JSON.parse(storage.get(LIVE) || '[]');
  app.notedIds = () => app.noted().map((n) => n.id);
  app.pauseResume = async () => { app.store.pauseResumeRecording(); await settle(); app.view.render(); };
  // The process killed: no clean-up of any kind runs.
  app.kill = () => { for (const view of mounted.splice(0)) view.kill(); };
  const { useDictation } = require(REAL[8]);
  /** useDictation as a screen uses it: My Notes' ({ module: 'notes', what: 'dictating a note', survives: true }), a form's
   * Dictate or Listen in, or a quick microphone (no `survives`). What it hands back and says is kept to look at. */
  app.dictation = (options = { module: 'notes', what: 'dictating a note', survives: true }) => {
    const d = { said: [], errors: [] };
    let current = null;
    d.view = mount(() => { current = useDictation((t) => d.said.push(t), (m) => d.errors.push(m), options); });
    d.recorder = phone.recorders.at(-1);
    Object.defineProperty(d, 'state', { get: () => current.state });
    // The status poll: a render reads the recorder's clock afresh.
    d.tick = () => d.view.render();
    d.start = async () => { phone.online = true; await current.start(); phone.online = false; await settle(); d.tick(); };
    d.finish = async () => { d.tick(); await current.finish(); await settle(); };
    d.cancel = async () => { d.tick(); await current.cancel(); await settle(); };
    // A tap on Stop while an earlier one is still going: called now, not waited for.
    d.tap = () => { d.tick(); return current.finish(); };
    return d;
  };
  return app;
}
afterEach(() => { for (const view of mounted.splice(0)) view.unmount(); });

test('a Scribe recording is noted on the phone before its first sound: its file by name, its id, and where its words go', async () => {
  const app = launch();
  await settle();
  assert.equal(await app.start('encounter', 'sickvisit', { draftId: 'd1', target: 'transcript', module: 'sick' }), true);
  const { SCRIBE_VOICE } = app.voice;
  assert.equal(phone.prepares.length, 1);
  assert.equal(phone.prepares[0], SCRIBE_VOICE, 'prepared with Scribe\'s own format');
  assert.deepEqual([SCRIBE_VOICE.extension, SCRIBE_VOICE.directory, SCRIBE_VOICE.android.outputFormat, SCRIBE_VOICE.bitRate, SCRIBE_VOICE.numberOfChannels],
    ['.aac', 'document', 'aac_adts', 64000, 1]);
  const [noted, ...more] = JSON.parse(app.recorder.noted);
  assert.deepEqual(more, []);
  assert.deepEqual(noted, {
    v: 1, id: 'rec-1', name: 'recording-1.aac', uri: `${DOCS}/ExpoAudio/recording-1.aac`, kind: 'encounter', noteType: 'sickvisit',
    draftId: 'd1', target: 'transcript', module: 'sick', startedAt: noted.startedAt,
  }, 'noted before record()');
  assert.ok(excluded.includes(`${DOCS}/ExpoAudio/`), 'the folder is left out of backups');
  assert.equal(app.store.getRecorderSnapshot().phase, 'recording');
  assert.equal(app.store.getRecorderSnapshot().lostIfKilled, false, 'nothing for the card to warn of');
});

test('a start that is refused, or fails, leaves no note and no file', async () => {
  let app = launch();
  await settle();
  phone.micAllowed = false;
  assert.equal(await app.start(), false);
  assert.deepEqual(app.noted(), []);
  assert.deepEqual(phone.prepares, [], 'refused before anything was prepared');

  app = launch();
  await settle();
  phone.recordFails = true;
  assert.equal(await app.start(), false);
  assert.deepEqual(app.noted(), [], 'the note went');
  assert.deepEqual(filesIn(scribeDir()), [], 'and its file');
  assert.equal(app.store.getRecorderSnapshot().phase, 'idle');
});

test('a phone that refuses Scribe\'s format records .m4a as before, prepared with VOICE by name, notes nothing, and the card warns as before', async () => {
  const app = launch();
  await settle();
  phone.refuseAdts = true;
  assert.equal(await app.start(), true);
  assert.deepEqual(phone.prepares, [app.voice.SCRIBE_VOICE, app.voice.VOICE]);
  assert.ok(warnings.some((w) => /Scribe's recording format was refused; recording as \.m4a/.test(w)), 'logged');
  assert.deepEqual(app.noted(), []);
  assert.equal(app.store.getRecorderSnapshot().lostIfKilled, true, 'a kill would lose it: the card says so');
  assert.match(app.recorder.uri, /^file:\/\/\/phone\/Caches\/ExpoAudio\/recording-\d+\.m4a$/);
  app.recorder.speak(30_000);
  assert.equal(await app.stop(), 'rec-1');
  assert.equal(app.queue()[0].uri, `${DOCS}/recordings/rec-1.m4a`, 'queued as .m4a');
});

test('Stop queues the recording under its noted id, and the note goes only once it is queued; a save that fails keeps it', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(60_000);
  assert.equal(await app.stop(), 'rec-1');
  const [rec] = app.queue();
  assert.deepEqual([rec.id, rec.uri, rec.durationMs, rec.draftId, rec.target, rec.module, rec.noteType],
    ['rec-1', `${DOCS}/recordings/rec-1.aac`, 60_000, 'd1', 'transcript', 'sick', 'sickvisit'], 'the .aac keeps its ending');
  assert.deepEqual(app.noted(), []);
  const queued = storageLog.map((e) => e.join(' ')).lastIndexOf(`set ${QUEUE}`);
  const cleared = storageLog.map((e) => e.join(' ')).indexOf(`remove ${LIVE}`);
  assert.ok(queued > -1 && cleared > queued, 'queued first, then the note let go');
  assert.deepEqual(filesIn(scribeDir()), []);

  app = launch();
  await settle();
  await app.start();
  app.recorder.speak(60_000);
  phone.moveFails = true;
  assert.equal(await app.stop(), undefined);
  assert.ok(toasts.includes("The recording didn't save"));
  assert.deepEqual(app.notedIds(), ['rec-1'], 'still noted: a kill now leaves it to the next launch');
  assert.deepEqual(app.queue(), []);
});

for (const os of ['android', 'ios']) {
  test(`${os}: a failed file move retries the closed file once, with its original duration and target`, async () => {
    const app = launch({ os });
    await settle();
    assert.equal(await app.start(), true);
    app.recorder.speak(75_000);
    const close = app.recorder.stop.bind(app.recorder);
    let stops = 0;
    app.recorder.stop = async () => {
      if (++stops > 1) throw new Error('Already stopped');
      await close();
      // The native clock resets when the recorder closes.
      app.recorder.ms = 0;
    };
    phone.moveFails = true;
    assert.equal(await app.stop(), undefined);
    app.view.render();
    const failed = app.store.getRecorderSnapshot();
    assert.equal(failed.phase, 'unsaved');
    assert.equal(failed.durationMs, 75_000);
    assert.equal(failed.level, 0);
    assert.equal(failed.interrupted, false);
    assert.deepEqual(app.notedIds(), ['rec-1']);
    await app.pauseResume();
    assert.equal(app.store.getRecorderSnapshot().phase, 'unsaved');
    assert.equal(await app.start(), false, 'a new recording cannot replace unsaved audio');
    assert.equal(stops, 1);
    assert.deepEqual(app.queue(), []);
    phone.moveFails = false;
    assert.deepEqual(await Promise.all([app.stop(), app.stop()]), ['rec-1', 'rec-1']);
    assert.equal(stops, 1);
    assert.deepEqual(app.queue().map(r => [r.id, r.durationMs, r.draftId, r.target]), [['rec-1', 75_000, 'd1', 'transcript']]);
    assert.deepEqual(app.notedIds(), []);
    assert.equal(app.store.getRecorderSnapshot().phase, 'idle');
  });
}

test('a native stop that fails before closing still allows another stop', async () => {
  const app = launch();
  await settle();
  await app.start();
  app.recorder.speak(8_000);
  const close = app.recorder.stop.bind(app.recorder);
  app.recorder.stop = async () => { throw new Error('Recorder busy'); };
  assert.equal(await app.stop(), undefined);
  assert.equal(app.store.getRecorderSnapshot().phase, 'recording');
  app.recorder.stop = close;
  assert.equal(await app.stop(), 'rec-1');
  assert.equal(app.queue()[0].durationMs, 8_000);
});

test('Discard throws the file and the note away; sign-out empties the folder Scribe records into, and only that', async () => {
  const app = launch();
  await settle();
  await app.start();
  app.recorder.speak(20_000);
  await app.store.discardRecording();
  await settle();
  assert.deepEqual(app.noted(), []);
  assert.deepEqual(filesIn(scribeDir()), []);
  assert.deepEqual(app.queue(), []);

  disk.set(pathOf(`${scribeDir()}/recording-old.aac`), { size: 90_000, mtime: 1 });
  disk.set(pathOf(`${DOCS}/recordings/r9.aac`), { size: 90_000, mtime: 1 });
  storage.set(LIVE, JSON.stringify([{ v: 1, id: 'x', name: 'recording-old.aac', uri: '', kind: 'encounter', startedAt: 1 }]));
  await app.live.clearLiveRecording();
  assert.deepEqual(app.noted(), []);
  assert.equal(storage.has(LIVE), false);
  assert.deepEqual(filesIn(scribeDir()), []);
  assert.deepEqual(filesIn(`${DOCS}/recordings`), ['r9.aac'], 'the queue\'s own files are clearRecordings\' to delete');
  const work = fs.readFileSync(path.join(SRC, 'lib/handover.ts'), 'utf8');
  assert.match(work, /await clearRecordings\(\);\n(.*\n)?\s*await clearLiveRecording\(\);/, 'run on sign-out, after the queue is cleared');
});

for (const os of ['ios', 'android']) {
  test(`killed while recording (${os}): the next launch queues it once, for its note, its length from the file, its time from its last write`, async () => {
    let app = launch({ os });
    await settle();
    await app.start('encounter', 'ed', { draftId: 'd7', target: 'stage:2', module: 'ed' });
    const lastWrite = Date.now() - 60_000;
    app.recorder.speak(150_000, lastWrite);
    const file = app.recorder.uri;
    assert.equal(file, `${scribeDir()}/recording-1.aac`);
    // An iPhone app's folder can move between launches: the address noted is stale, the name is not.
    if (os === 'ios') storage.set(LIVE, JSON.stringify(app.noted().map((n) => ({ ...n, uri: 'file:///var/old-container/Documents/ExpoAudio/recording-1.aac' }))));
    app.kill();

    app = launch({ os, phoneKept: true });
    await settle();
    const queue = app.queue();
    assert.equal(queue.length, 1);
    assert.deepEqual(queue[0], {
      id: 'rec-1', uri: `${DOCS}/recordings/rec-1.aac`, kind: 'encounter', at: lastWrite, durationMs: 150_000, status: 'waiting',
      noteType: 'ed', draftId: 'd7', target: 'stage:2', module: 'ed',
    });
    assert.deepEqual(app.noted(), [], 'the note went');
    assert.deepEqual(filesIn(scribeDir()), []);
    assert.deepEqual(toasts, [SAVED], 'said once');
    assert.deepEqual(phone.modes, [], 'the audio mode was never touched');
    assert.equal(app.store.getRecorderSnapshot().phase, 'idle');

    // The launch after that: nothing more.
    app.kill();
    app = launch({ os, phoneKept: true });
    await settle();
    assert.equal(app.queue().length, 1, 'not queued twice');
    assert.deepEqual(toasts, []);
  });
}

test('killed after Stop had queued it, before the note went: nothing is queued twice', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(60_000);
  const noted = storage.get(LIVE);
  await app.stop();
  storage.set(LIVE, noted);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.equal(app.queue().length, 1);
  assert.deepEqual(app.noted(), []);
  assert.deepEqual(toasts, []);
});

test('killed between the move into the queue\'s folder and the queue being saved: queued where it is, with no move', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(45_000, Date.now() - 10_000);
  const f = disk.get(pathOf(app.recorder.uri));
  disk.delete(pathOf(app.recorder.uri));
  disk.set(pathOf(`${DOCS}/recordings/rec-1.aac`), f);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.uri, r.durationMs]), [['rec-1', `${DOCS}/recordings/rec-1.aac`, 45_000]]);
  assert.deepEqual(moves, []);
  assert.deepEqual(toasts, [SAVED]);
});

test('a recovery that fails is tried again at the following launch: its file is not tidied away', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(60_000, Date.now() - 10_000);
  app.kill();
  app = launch({ phoneKept: true });
  // The move into the queue's folder fails this time.
  phone.moveFails = true;
  await settle();
  assert.deepEqual(app.queue(), []);
  assert.deepEqual(app.notedIds(), ['rec-1'], 'still noted');
  assert.deepEqual(filesIn(scribeDir()), ['recording-1.aac'], 'and its file kept');
  assert.ok(warnings.some((w) => /could not recover the earlier recording/.test(w)));
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => r.id), ['rec-1']);
  assert.deepEqual(toasts, [SAVED]);
});

test('a noted recording whose file is gone, or holds under 4 KB (half a second), is let go', async () => {
  let app = launch();
  await settle();
  await app.start();
  disk.delete(pathOf(app.recorder.uri));
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual([app.queue(), app.noted(), toasts], [[], [], []]);

  app = launch();
  await settle();
  await app.start();
  app.recorder.speak(300);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual([app.queue(), app.noted(), toasts], [[], [], []]);
  assert.deepEqual(filesIn(scribeDir()), [], 'deleted');
});

test('nobody signed in at the next launch: the recording is deleted, never queued for whoever signs in next', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(60_000);
  app.kill();
  app = launch({ phoneKept: true, signedIn: false });
  await settle();
  assert.deepEqual([app.queue(), app.noted(), toasts], [[], [], []]);
  assert.deepEqual(filesIn(scribeDir()), []);
});

test('nothing is looked for before sign-in has been read', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(60_000);
  app.kill();
  app = launch({ phoneKept: true, ready: false });
  await settle();
  assert.deepEqual(app.notedIds(), ['rec-1']);
  assert.deepEqual(filesIn(scribeDir()), ['recording-1.aac']);
});

test('a file written to under 2 s ago is read again 2 s later; a start meanwhile waits for it', async (t) => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(60_000);
  const file = pathOf(app.recorder.uri);
  app.kill();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue(), [], 'waiting');
  // The last of it lands meanwhile.
  disk.get(file).size += Math.round(1_000 * 8.4);
  const starting = app.store.startRecording('dictation', 'soap', { draftId: 'd2', target: 'transcript', module: 'soap' });
  await settle();
  assert.equal(app.store.getRecorderSnapshot().phase, 'idle', 'the new recording waits');
  assert.deepEqual(phone.prepares, []);
  t.mock.timers.tick(2_000);
  await settle();
  assert.equal(await starting, true);
  assert.deepEqual(app.queue().map((r) => [r.id, r.durationMs]), [['rec-1', 61_000]], 'read again: the whole of it');
  assert.deepEqual(app.noted().map((n) => [n.id, n.draftId]), [['rec-2', 'd2']], 'the new recording is noted in its place');
  assert.deepEqual(filesIn(scribeDir()), ['recording-2.aac'], 'the new recording\'s own file, not swept away');
});

test('the recorder going away mid-recording (Android, after a swipe): nothing stays "recording", and the next mount sends it', async () => {
  const app = launch({ os: 'android' });
  await settle();
  await app.start();
  app.recorder.speak(90_000, Date.now() - 10_000);
  assert.equal(app.busy.isBusy(), true);
  mounted.splice(mounted.indexOf(app.view), 1);
  app.view.unmount();
  await settle();
  assert.equal(app.recorder.released, true, 'expo-audio\'s hook let the recorder go');
  assert.equal(app.mic.micHolders().recording, null, 'the microphone given back');
  assert.equal(app.store.getRecorderSnapshot().phase, 'idle');
  assert.equal(app.busy.isBusy(), false, 'not busy: an update can go in on return');
  assert.equal(phone.modes.at(-1).allowsRecording, false);
  assert.deepEqual(app.notedIds(), ['rec-1'], 'the note stays');

  // The screens come back in the same running app.
  app.mountProvider({ ready: true, signedIn: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.durationMs, r.draftId]), [['rec-1', 90_000, 'd1']]);
  assert.deepEqual(toasts, [SAVED]);
  assert.equal(await app.start('encounter', 'hpi', { draftId: 'd3', target: 'transcript', module: 'encounter' }), true, 'a new recording is not refused');
});

test('the tidy-up at launch deletes only leftovers in the folder Scribe records into', async () => {
  let app = launch();
  await settle();
  disk.set(pathOf(`${DOCS}/ExpoAudio/recording-old.aac`), { size: 90_000, mtime: 1 });
  disk.set(pathOf(`${DOCS}/recordings/r9.aac`), { size: 90_000, mtime: 1 });
  disk.set(pathOf(`${CACHES}/ExpoAudio/recording-x.m4a`), { size: 90_000, mtime: 1 });
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(filesIn(`${DOCS}/ExpoAudio`), []);
  assert.deepEqual(filesIn(`${DOCS}/recordings`), ['r9.aac']);
  assert.deepEqual(filesIn(`${CACHES}/ExpoAudio`), ['recording-x.m4a']);
  assert.deepEqual(toasts, []);
});

test('the web build records as it always did: nothing noted, nothing looked for', async () => {
  let app = launch({ os: 'web' });
  await settle();
  assert.equal(await app.start(), true);
  assert.deepEqual(phone.prepares, [undefined], 'prepared with no options, as before');
  assert.deepEqual(app.noted(), []);
  // The screens rebuilt (the browser at an address the app didn't make): the browser's recorder
  // records on, and nothing is set back (e2e/one-recording.spec.js, a link to the Record screen).
  mounted.splice(mounted.indexOf(app.view), 1);
  app.view.unmount();
  assert.equal(app.store.getRecorderSnapshot().phase, 'recording');
  assert.equal(app.mic.micHolders().recording !== null, true);
  app.kill();
  app = launch({ os: 'web', phoneKept: true });
  await settle();
  assert.deepEqual([app.queue(), toasts], [[], []]);
});

test('the recorder card preserves the swipe-away warning only when a kill would lose audio', () => {
  const card = fs.readFileSync(path.join(SRC, 'components/scribe/RecorderCard.tsx'), 'utf8');
  const line = "Don&apos;t swipe PedsHub Tools away while recording — the audio would be lost.";
  assert.equal(card.split(line).length - 1, 1, 'the line, once');
  assert.ok(card.includes(`{snap.lostIfKilled ? <Text style={st.navySmall}>${line}</Text> : null}`), 'only for a recording a kill would lose');
  assert.match(card, />Keeps recording if you leave this screen or lock the phone\.</);
  // The actual visible messages for each phone state are checked in scribe-recorder-card.test.cjs.
});

// --- the findings of the review (2026-10-09) ----------------------------------

test('a recording that could not be noted (the phone\'s storage failing) records on, and the card warns as before', async () => {
  const app = launch();
  await settle();
  phone.full.add(LIVE);
  assert.equal(await app.start(), true);
  assert.deepEqual(app.noted(), []);
  assert.ok(warnings.some((w) => /could not be noted on the phone; a kill would lose it/.test(w)));
  assert.equal(app.store.getRecorderSnapshot().lostIfKilled, true);
  app.recorder.speak(30_000);
  assert.equal(await app.stop(), 'rec-1');
  assert.deepEqual(app.queue().map((r) => r.id), ['rec-1'], 'Stop queues it as before');
});

test('a queue the phone will not write (Android\'s storage full): Stop keeps the note, and a kill then still finds the recording', async () => {
  let app = launch({ os: 'android' });
  await settle();
  await app.start();
  app.recorder.speak(60_000, Date.now() - 10_000);
  phone.full.add(QUEUE);
  assert.equal(await app.stop(), 'rec-1', 'queued in memory, and sent from there while the app runs');
  assert.equal(storage.has(QUEUE), false, 'not on the phone');
  assert.deepEqual(app.notedIds(), ['rec-1'], 'still noted');
  assert.equal(app.store.getRecorderSnapshot().phase, 'idle');
  app.kill();
  app = launch({ os: 'android', phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.uri, r.draftId, r.durationMs]), [['rec-1', `${DOCS}/recordings/rec-1.aac`, 'd1', 60_000]],
    'found in the queue\'s folder, where Stop had moved it');
  assert.deepEqual(app.noted(), []);
  assert.deepEqual(toasts, [SAVED]);
});

test('a recovery whose queue the phone will not write keeps its note, and the next launch queues it once', async () => {
  let app = launch({ os: 'android' });
  await settle();
  await app.start();
  app.recorder.speak(60_000, Date.now() - 10_000);
  app.kill();
  app = launch({ os: 'android', phoneKept: true });
  phone.full.add(QUEUE);
  await settle();
  assert.equal(storage.has(QUEUE), false);
  assert.deepEqual(app.notedIds(), ['rec-1'], 'still noted');
  app.kill();
  app = launch({ os: 'android', phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => r.id), ['rec-1']);
  assert.deepEqual(app.noted(), []);
  app.kill();
  app = launch({ os: 'android', phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => r.id), ['rec-1'], 'not queued twice');
});

test('notes that can\'t be read at launch: nothing is tidied away, and the next launch finds the recording', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(20 * 60_000, Date.now() - 10_000);
  app.kill();
  app = launch({ phoneKept: true });
  phone.unreadable.add(LIVE);
  await settle();
  assert.deepEqual(filesIn(scribeDir()), ['recording-1.aac'], 'the recording is not deleted');
  assert.ok(warnings.some((w) => /could not read the recordings noted on the phone; nothing is tidied this time/.test(w)));
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.durationMs]), [['rec-1', 20 * 60_000]]);
  assert.deepEqual(toasts, [SAVED]);
});

test('a recovery that fails, then another recording made and stopped: the first is still found at the following launch', async () => {
  let app = launch();
  await settle();
  await app.start('encounter', 'sickvisit', { draftId: 'd1', target: 'transcript', module: 'sick' });
  app.recorder.speak(10 * 60_000, Date.now() - 60_000);
  app.kill();
  app = launch({ phoneKept: true });
  phone.moveFails = true;
  await settle();
  assert.deepEqual(app.notedIds(), ['rec-1'], 'its recovery failed: still noted');
  phone.moveFails = false;
  assert.equal(await app.start('encounter', 'hpi', { draftId: 'd2', target: 'transcript', module: 'encounter' }), true);
  assert.deepEqual(app.notedIds(), ['rec-1', 'rec-2'], 'noted beside it, not over it');
  app.recorder.speak(30_000);
  assert.equal(await app.stop(), 'rec-2');
  assert.deepEqual(app.notedIds(), ['rec-1']);
  assert.deepEqual(filesIn(scribeDir()), ['recording-1.aac']);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.durationMs, r.draftId]), [['rec-2', 30_000, 'd2'], ['rec-1', 10 * 60_000, 'd1']]);
  assert.deepEqual([app.noted(), filesIn(scribeDir()), toasts], [[], [], [SAVED]]);
});

test('an iPhone\'s media services reset mid-recording: Resume records on in the new file, and Stop queues both parts, in order, for the same note', async () => {
  let app = launch();
  await settle();
  await app.start('encounter', 'ed', { draftId: 'd7', target: 'stage:2', module: 'ed' });
  app.recorder.speak(30 * 60_000);
  app.recorder.mediaReset();
  app.view.render();
  assert.equal(app.store.getRecorderSnapshot().phase, 'paused');
  assert.deepEqual(filesIn(scribeDir()), ['recording-1.aac', 'recording-2.aac']);
  await app.pauseResume();
  assert.equal(app.store.getRecorderSnapshot().phase, 'recording');
  assert.deepEqual(app.noted().map((n) => [n.id, n.name, n.draftId, n.target]),
    [['rec-1', 'recording-1.aac', 'd7', 'stage:2'], ['rec-2', 'recording-2.aac', 'd7', 'stage:2']], 'the new file noted before its first sound, the first still noted');
  assert.equal(JSON.parse(app.recorder.noted).length, 2);
  app.recorder.speak(5 * 60_000);
  assert.equal(await app.stop(), 'rec-2');
  assert.deepEqual(app.queue().map((r) => [r.id, r.durationMs, r.draftId, r.target, r.noteType]),
    [['rec-1', 30 * 60_000, 'd7', 'stage:2', 'ed'], ['rec-2', 5 * 60_000, 'd7', 'stage:2', 'ed']]);
  assert.deepEqual([app.noted(), filesIn(scribeDir())], [[], []]);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.equal(app.queue().length, 2, 'nothing queued twice');
  assert.deepEqual(toasts, []);
});

test('iOS Stop retries both parts after a media reset and a file move failure, without another native stop', async () => {
  const app = launch({ os: 'ios' });
  await settle();
  await app.start('encounter', 'ed', { draftId: 'd7', target: 'stage:2', module: 'ed' });
  app.recorder.speak(45_000);
  app.recorder.mediaReset();
  app.view.render();
  await app.pauseResume();
  app.recorder.speak(25_000);
  phone.moveFails = true;
  assert.equal(await app.stop(), undefined);
  assert.equal(app.store.getRecorderSnapshot().phase, 'unsaved');
  assert.equal(app.queue().length, 0);
  assert.deepEqual(app.notedIds(), ['rec-1', 'rec-2']);
  app.recorder.stop = async () => { throw new Error('Already closed'); };
  phone.moveFails = false;
  assert.equal(await app.stop(), 'rec-2');
  assert.deepEqual(app.queue().map((r) => [r.id, r.durationMs, r.draftId, r.target]), [
    ['rec-1', 45_000, 'd7', 'stage:2'], ['rec-2', 25_000, 'd7', 'stage:2'],
  ]);
  assert.deepEqual([app.noted(), filesIn(scribeDir())], [[], []]);
});

test('a media services reset, then killed before Resume: the part recorded is queued at the next launch, the empty new file deleted', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(10 * 60_000, Date.now() - 60_000);
  app.recorder.mediaReset();
  app.view.render();
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.durationMs]), [['rec-1', 10 * 60_000]]);
  assert.deepEqual([app.noted(), filesIn(scribeDir()), toasts], [[], [], [SAVED]]);
});

test('a media services reset, Resume, then killed: both parts are queued at the next launch', async () => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(10 * 60_000, Date.now() - 60_000);
  app.recorder.mediaReset();
  app.view.render();
  await app.pauseResume();
  app.recorder.speak(2 * 60_000, Date.now() - 30_000);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.durationMs, r.draftId]), [['rec-1', 10 * 60_000, 'd1'], ['rec-2', 2 * 60_000, 'd1']]);
  assert.deepEqual([app.noted(), filesIn(scribeDir()), toasts], [[], [], [SAVED]]);
});

test('a media services reset never resumed, then Stop: the part recorded is queued, the empty new file deleted', async () => {
  const app = launch();
  await settle();
  await app.start();
  app.recorder.speak(10 * 60_000);
  app.recorder.mediaReset();
  app.view.render();
  assert.equal(await app.stop(), 'rec-1');
  assert.deepEqual(app.queue().map((r) => [r.id, r.uri, r.durationMs]), [['rec-1', `${DOCS}/recordings/rec-1.aac`, 10 * 60_000]]);
  assert.deepEqual([app.noted(), filesIn(scribeDir())], [[], []]);
});

test('a media services reset, Resume, then Discard: every part and every note goes', async () => {
  const app = launch();
  await settle();
  await app.start();
  app.recorder.speak(10 * 60_000);
  app.recorder.mediaReset();
  app.view.render();
  await app.pauseResume();
  app.recorder.speak(60_000);
  await app.store.discardRecording();
  await settle();
  assert.deepEqual([app.queue(), app.noted(), filesIn(scribeDir())], [[], [], []]);
});

// --- the dictations that survive a kill (2026-10-09) ---------------------------
// A form's Dictate and Listen in and My Notes' dictation (src/lib/useDictation.ts
// `survives`) record as Scribe does on a phone. Their words were going to a
// place that does not outlive a kill (a form's unsaved text, an unsaved note),
// so one found after a kill goes into Scribe's list with no note of its own,
// as a dictation that could not be sent goes (src/lib/dictation.ts keepClip).

const NOTES = { module: 'notes', what: 'dictating a note', survives: true };
const LISTEN = { module: 'encounter', what: 'transcribing the encounter', use: 'recording', survives: true };
const DICTATE = { module: 'shadess', what: 'dictating', use: 'recording', survives: true };
const answered = (body) => (to, form) => { phone.sent = { to, parts: form.parts }; return body; };

test('a dictation that survives a kill is noted before its first sound, in the folder Scribe records into, with no Scribe note', async () => {
  const app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  assert.equal(d.state, 'recording');
  assert.deepEqual(phone.prepares, [app.voice.SCRIBE_VOICE], 'prepared with the format that survives a kill');
  const [noted, ...more] = JSON.parse(d.recorder.noted);
  assert.deepEqual(more, []);
  assert.deepEqual(noted, {
    v: 1, id: 'rec-1', name: 'recording-1.aac', uri: `${DOCS}/ExpoAudio/recording-1.aac`, kind: 'dictation', startedAt: noted.startedAt,
  }, 'noted before record(): a dictation, for no Scribe note');
  assert.ok(excluded.includes(`${DOCS}/ExpoAudio/`), 'the folder is left out of backups');
  assert.equal(app.mic.micHolders().quick !== null, true, 'My Notes\' dictation is still a quick microphone (lib/mic.ts)');
});

test('Stop with words back: they go to the screen, the file is deleted, the note goes, nothing is queued; sent as ADTS', async () => {
  const app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(40_000);
  phone.upload = answered({ success: true, text: ' a note about the clinic ', backupId: 12 });
  await d.finish();
  assert.deepEqual(d.said, ['a note about the clinic']);
  assert.deepEqual(d.errors, []);
  assert.equal(phone.sent.to, '/transcribe');
  const audio = phone.sent.parts.find(([k]) => k === 'audio')[1];
  assert.deepEqual([audio.name, audio.type, audio.uri], ['speech.aac', 'audio/aac', `${DOCS}/ExpoAudio/recording-1.aac`]);
  assert.deepEqual(phone.sent.parts.find(([k]) => k === 'module'), ['module', 'notes']);
  assert.deepEqual([app.noted(), app.queue(), filesIn(scribeDir())], [[], [], []]);
  assert.equal(d.state, 'idle');
});

test('Stop with no connection: kept in Scribe\'s list under its noted id, as before, and the note goes once the queue holds it', async () => {
  const app = launch();
  await settle();
  const d = app.dictation(LISTEN);
  await d.start();
  d.recorder.speak(5 * 60_000);
  await d.finish();
  assert.deepEqual(d.errors, ["No connection — check your network. The recording is kept in Scribe's list and will be sent again from there"]);
  assert.deepEqual(app.queue().map((r) => [r.id, r.uri, r.kind, r.durationMs, r.draftId, r.module]),
    [['rec-1', `${DOCS}/recordings/rec-1.aac`, 'encounter', 5 * 60_000, undefined, undefined]]);
  assert.deepEqual([app.noted(), filesIn(scribeDir())], [[], []]);
});

test('Stop with no connection and a queue the phone will not write: the note stays, and a kill then queues it once', async () => {
  let app = launch({ os: 'android' });
  await settle();
  const d = app.dictation(DICTATE);
  await d.start();
  d.recorder.speak(60_000, Date.now() - 10_000);
  phone.full.add(QUEUE);
  await d.finish();
  assert.match(d.errors[0], /kept in Scribe's list/);
  assert.deepEqual(app.notedIds(), ['rec-1'], 'still noted');
  app.kill();
  app = launch({ os: 'android', phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.kind, r.durationMs]), [['rec-1', 'dictation', 60_000]]);
  assert.deepEqual([app.noted(), toasts], [[], [SAVED]]);
});

for (const os of ['ios', 'android']) {
  for (const [name, options, kind] of [['My Notes\' dictation', NOTES, 'dictation'], ['a Listen in', LISTEN, 'encounter'], ['a Dictate', DICTATE, 'dictation']]) {
    test(`killed while ${name} records (${os}): the next launch puts it in Scribe's list once, as a dictation that could not be sent`, async () => {
      let app = launch({ os });
      await settle();
      const d = app.dictation(options);
      await d.start();
      const lastWrite = Date.now() - 30_000;
      d.recorder.speak(3 * 60_000, lastWrite);
      assert.equal(d.recorder.uri, `${scribeDir()}/recording-1.aac`);
      if (os === 'ios') storage.set(LIVE, JSON.stringify(app.noted().map((n) => ({ ...n, uri: 'file:///var/old-container/Documents/ExpoAudio/recording-1.aac' }))));
      app.kill();

      app = launch({ os, phoneKept: true });
      await settle();
      assert.deepEqual(app.queue(), [{ id: 'rec-1', uri: `${DOCS}/recordings/rec-1.aac`, kind, at: lastWrite, durationMs: 3 * 60_000, status: 'waiting' }],
        'no Scribe note of its own: Scribe makes one for it, as for a dictation kept after a failed send');
      assert.deepEqual([app.noted(), filesIn(scribeDir()), toasts], [[], [], [SAVED]]);

      app.kill();
      app = launch({ os, phoneKept: true });
      await settle();
      assert.equal(app.queue().length, 1, 'not queued twice');
      assert.deepEqual(toasts, []);
    });
  }
}

test('killed while a dictation is being sent: the next launch puts it in Scribe\'s list', async () => {
  let app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(90_000, Date.now() - 10_000);
  phone.upload = () => new Promise(() => {});
  d.finish();
  await settle();
  assert.equal(d.state, 'transcribing');
  assert.deepEqual(app.notedIds(), ['rec-1'], 'still noted while it goes up');
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.kind, r.durationMs]), [['rec-1', 'dictation', 90_000]]);
  assert.deepEqual(toasts, [SAVED]);
});

test('while a dictation is being sent, a search for lost recordings leaves it alone', async () => {
  const app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(90_000, Date.now() - 10_000);
  let answer;
  phone.upload = () => new Promise((resolve) => { answer = resolve; });
  d.finish();
  await settle();
  await app.live.recoverInterrupted({ signedIn: true });
  assert.deepEqual([app.queue(), filesIn(scribeDir())], [[], ['recording-1.aac']], 'neither queued nor swept away');
  answer({ success: true, text: 'the words', backupId: 4 });
  await settle();
  assert.deepEqual(d.said, ['the words']);
  assert.deepEqual([app.noted(), app.queue(), filesIn(scribeDir())], [[], [], []]);
});

// Only the Stop that stopped the recorder deals with the dictation (src/lib/useDictation.ts
// `stopping`): another while it is still going — a second tap on Stop, which shows until the
// microphone is given back; cancel; a newer recording taking the microphone — waits for it and
// touches nothing.
const slowStop = () => { let done; phone.stopWait = new Promise((r) => { done = r; }); return () => { phone.stopWait = null; done(); }; };
const uploads = () => { const sent = []; phone.upload = (to, form) => { sent.push(form.parts.find(([k]) => k === 'audio')[1].uri); return new Promise(() => {}); }; return sent; };

for (const [name, again] of [['a second tap on Stop', (d) => d.tap()], ['cancel', (d) => d.cancel()]]) {
  test(`${name} while the first Stop is still going: sent once, still noted while it goes up, and a kill then puts it in Scribe's list once`, async () => {
    let app = launch();
    await settle();
    const d = app.dictation(NOTES);
    await d.start();
    d.recorder.speak(90_000, Date.now() - 10_000);
    const sent = uploads();
    const stopped = slowStop();
    d.tap();
    await settle();
    assert.equal(d.state, 'recording', 'Stop still shows while the recorder stops');
    const second = again(d);
    await settle();
    assert.equal(d.state, 'recording', 'the second does nothing of its own');
    assert.deepEqual(app.notedIds(), ['rec-1']);
    stopped();
    await settle();
    await second;
    assert.equal(d.state, 'transcribing');
    assert.deepEqual(sent, [`${DOCS}/ExpoAudio/recording-1.aac`], 'sent once');
    assert.deepEqual([app.notedIds(), filesIn(scribeDir())], [['rec-1'], ['recording-1.aac']], 'still noted while it goes up');
    await app.live.recoverInterrupted({ signedIn: true });
    assert.deepEqual([app.queue(), filesIn(scribeDir())], [[], ['recording-1.aac']], 'a search meanwhile leaves it alone');
    app.kill();
    app = launch({ phoneKept: true });
    await settle();
    assert.deepEqual(app.queue().map((r) => [r.id, r.kind, r.durationMs]), [['rec-1', 'dictation', 90_000]]);
    assert.deepEqual([app.noted(), filesIn(scribeDir()), toasts], [[], [], [SAVED]]);
  });
}

test('a media services reset, then two taps on Stop: the noted file is the one sent, the empty new one deleted, nothing left behind', async () => {
  let app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(2 * 60_000);
  d.recorder.mediaReset();
  const sent = [];
  phone.upload = (to, form) => { sent.push(form.parts.find(([k]) => k === 'audio')[1].uri); return { success: true, text: 'the words', backupId: 3 }; };
  const stopped = slowStop();
  d.tap();
  await settle();
  const second = d.tap();
  stopped();
  await settle();
  await second;
  await settle();
  assert.deepEqual(sent, [`${DOCS}/ExpoAudio/recording-1.aac`], 'the noted file, once');
  assert.deepEqual([d.said, d.errors, d.state], [['the words'], [], 'idle']);
  assert.deepEqual([app.noted(), app.queue(), filesIn(scribeDir())], [[], [], []]);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual([app.queue(), toasts], [[], []]);
});

test('a Scribe recording started while a dictation\'s Stop is still going: the dictation is sent once by that Stop, and a kill keeps both', async () => {
  let app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(60_000, Date.now() - 20_000);
  const sent = uploads();
  const stopped = slowStop();
  d.tap();
  await settle();
  const started = app.store.startRecording('encounter', 'sickvisit', { draftId: 'd1', target: 'transcript', module: 'sick' });
  await settle();
  stopped();
  assert.equal(await started, true);
  await settle();
  app.view.render();
  assert.deepEqual(sent, [`${DOCS}/ExpoAudio/recording-1.aac`], 'sent once');
  assert.equal(d.state, 'transcribing');
  app.recorder.speak(5 * 60_000, Date.now() - 5_000);
  assert.deepEqual(app.notedIds(), ['rec-1', 'rec-2'], 'the dictation still noted while it goes up');
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.kind, r.draftId, r.durationMs]),
    [['rec-1', 'dictation', undefined, 60_000], ['rec-2', 'encounter', 'd1', 5 * 60_000]]);
  assert.deepEqual([app.noted(), filesIn(scribeDir())], [[], []]);
});

test('a dictation while a Scribe recording is paused: both are noted, a search meanwhile takes neither, and a kill keeps both', async () => {
  let app = launch();
  await settle();
  await app.start('encounter', 'sickvisit', { draftId: 'd1', target: 'transcript', module: 'sick' });
  app.recorder.speak(10 * 60_000, Date.now() - 60_000);
  await app.pauseResume();
  assert.equal(app.store.getRecorderSnapshot().phase, 'paused');
  const d = app.dictation(NOTES);
  await d.start();
  assert.equal(d.state, 'recording', 'a quick microphone may go while the recording is paused');
  d.recorder.speak(30_000, Date.now() - 30_000);
  assert.deepEqual(app.notedIds(), ['rec-1', 'rec-2']);
  // Sign-in read again, say: neither file is taken for a lost one, nor swept away.
  await app.live.recoverInterrupted({ signedIn: true });
  assert.deepEqual([app.queue(), filesIn(scribeDir())], [[], ['recording-1.aac', 'recording-2.aac']]);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.kind, r.draftId, r.durationMs]),
    [['rec-1', 'encounter', 'd1', 10 * 60_000], ['rec-2', 'dictation', undefined, 30_000]], 'the visit to its note, the dictation to Scribe\'s list');
  assert.deepEqual([app.noted(), filesIn(scribeDir()), toasts], [[], [], [SAVED]]);
});

test('a dictation\'s screen closed in the app while it listens: dropped as before, its file and note gone, nothing found later', async () => {
  let app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(20_000);
  mounted.splice(mounted.indexOf(d.view), 1);
  d.view.unmount();
  await settle();
  assert.equal(app.mic.micHolders().quick, null, 'the microphone given back');
  assert.deepEqual([app.noted(), app.queue(), filesIn(scribeDir())], [[], [], []]);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual([app.queue(), toasts], [[], []]);
});

test('a dictation\'s screen taken down with the app away (Android, after a swipe): the note stays, and the next mount puts it in Scribe\'s list', async () => {
  const app = launch({ os: 'android' });
  await settle();
  const d = app.dictation(LISTEN);
  await d.start();
  d.recorder.speak(4 * 60_000, Date.now() - 10_000);
  reactNative.AppState.currentState = 'background';
  for (const view of [d.view, app.view]) { mounted.splice(mounted.indexOf(view), 1); view.unmount(); }
  await settle();
  assert.equal(d.recorder.released, true, 'expo-audio\'s hook let the recorder go');
  assert.equal(app.mic.micHolders().recording, null);
  assert.equal(app.busy.isBusy(), false);
  assert.deepEqual(app.notedIds(), ['rec-1'], 'the note stays');
  assert.deepEqual(filesIn(scribeDir()), ['recording-1.aac']);
  // The screens come back in the same running app.
  reactNative.AppState.currentState = 'active';
  app.mountProvider({ ready: true, signedIn: true });
  await settle();
  assert.deepEqual(app.queue().map((r) => [r.id, r.kind, r.durationMs]), [['rec-1', 'encounter', 4 * 60_000]]);
  assert.deepEqual([app.noted(), toasts], [[], [SAVED]]);
});

test('a phone that refuses the format: the dictation records .m4a in the cache as before, notes nothing, and is sent as .m4a', async () => {
  const app = launch();
  await settle();
  phone.refuseAdts = true;
  const d = app.dictation(NOTES);
  await d.start();
  assert.deepEqual(phone.prepares, [app.voice.SCRIBE_VOICE, app.voice.VOICE]);
  assert.ok(warnings.some((w) => /\[Dictation\] the recording format was refused; recording as \.m4a/.test(w)));
  assert.match(d.recorder.uri, /^file:\/\/\/phone\/Caches\/ExpoAudio\/recording-\d+\.m4a$/);
  assert.deepEqual(app.noted(), []);
  d.recorder.speak(10_000);
  phone.upload = answered({ success: true, text: 'words', backupId: 1 });
  await d.finish();
  const audio = phone.sent.parts.find(([k]) => k === 'audio')[1];
  assert.deepEqual([audio.name, audio.type], ['speech.m4a', 'audio/mp4']);
  assert.deepEqual(d.said, ['words']);
});

test('a dictation whose start fails leaves no note and no file; one whose note can\'t be written records on, as before', async () => {
  let app = launch();
  await settle();
  phone.recordFails = true;
  let d = app.dictation(DICTATE);
  await d.start();
  assert.equal(d.state, 'idle');
  assert.deepEqual([app.noted(), filesIn(scribeDir())], [[], []]);

  app = launch();
  await settle();
  phone.full.add(LIVE);
  d = app.dictation(DICTATE);
  await d.start();
  assert.equal(d.state, 'recording');
  assert.ok(warnings.some((w) => /\[Dictation\] the recording could not be noted on the phone; a kill would lose it/.test(w)));
  d.recorder.speak(10_000);
  phone.upload = answered({ success: true, text: 'words', backupId: 1 });
  await d.finish();
  assert.deepEqual([d.said, filesIn(scribeDir())], [['words'], []]);
});

test('cancel throws a dictation\'s file and note away', async () => {
  const app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(10_000);
  await d.cancel();
  assert.deepEqual([d.state, app.noted(), app.queue(), filesIn(scribeDir())], ['idle', [], [], []]);
});

test('an iPhone\'s media services reset mid-dictation: Stop sends the noted file, its length from its size, and deletes the empty new one', async () => {
  const app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(2 * 60_000);
  d.recorder.mediaReset();
  d.tick();
  phone.upload = () => { throw new ApiError(503, 'Service unavailable'); };
  await d.finish();
  assert.deepEqual(app.queue().map((r) => [r.id, r.uri, r.durationMs]), [['rec-1', `${DOCS}/recordings/rec-1.aac`, 2 * 60_000]]);
  assert.deepEqual([app.noted(), filesIn(scribeDir())], [[], []]);
});

test('the session ends while a dictation is sent (401): it is kept in Scribe\'s list, its note gone', async () => {
  const app = launch();
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  d.recorder.speak(10_000);
  phone.upload = () => { throw new ApiError(401, 'Signed out'); };
  await d.finish();
  assert.deepEqual([app.noted(), app.queue().map((r) => r.id), filesIn(scribeDir())], [[], ['rec-1'], []]);
});

test('a dictation started while a lost recording is still being looked at waits for it', async (t) => {
  let app = launch();
  await settle();
  await app.start();
  app.recorder.speak(60_000);
  app.kill();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  app = launch({ phoneKept: true });
  await settle();
  const d = app.dictation(NOTES);
  phone.online = true;
  const starting = d.start();
  await settle();
  assert.equal(d.recorder.state, 'idle', 'not prepared yet');
  t.mock.timers.tick(2_000);
  await settle();
  await starting;
  d.tick();
  assert.equal(d.state, 'recording');
  assert.deepEqual(app.queue().map((r) => r.id), ['rec-1']);
  assert.deepEqual(filesIn(scribeDir()), ['recording-2.aac'], 'its own file, not swept away');
});

test('the quick microphones are as before: VOICE in the cache, nothing noted, so a kill still loses theirs', async () => {
  let app = launch();
  await settle();
  const q = app.dictation({});
  await q.start();
  assert.deepEqual(phone.prepares, [undefined], 'prepared with no options: the recorder\'s own VOICE');
  assert.match(q.recorder.uri, /^file:\/\/\/phone\/Caches\//);
  assert.deepEqual(app.noted(), []);
  q.recorder.speak(10_000);
  app.kill();
  app = launch({ phoneKept: true });
  await settle();
  assert.deepEqual([app.queue(), toasts], [[], []]);
  const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
  for (const f of ['components/Composer.tsx', 'components/chat/VoiceConversation.tsx', 'components/scribe/RefineSheet.tsx']) assert.doesNotMatch(read(f), /survives:/, f);
  for (const f of ['components/notekit/Fields.tsx', 'components/notekit/Encounter.tsx', 'app/(app)/note/[id].tsx']) assert.match(read(f), /survives: true \}\);/, f);
});

test('the web build: a dictation asked to survive records as it always did, and nothing is noted', async () => {
  const app = launch({ os: 'web' });
  await settle();
  const d = app.dictation(NOTES);
  await d.start();
  assert.deepEqual(phone.prepares, [undefined]);
  assert.deepEqual(app.noted(), []);
});
