// Only ever one recording (src/lib/mic.ts). A new recording — Scribe's
// Record for any note, a form's Listen in, a Dictate button — stops the one
// going and saves it exactly as its own Stop would, says so, then starts. A
// spoken question and Read aloud never cut a recording that is going: they
// are refused with a reason, and may go while it is paused.
//
// The app's own recorder (components/RecorderProvider.tsx) and useDictation
// (Listen in, Dictate, the Assistant's question) run here as they are, on
// just enough of React to run them. The phone is an iPhone as expo-audio 57
// has it: one audio mode for the whole app, where turning recording off
// stops every recorder that is recording (ios/AudioModule.swift,
// setAudioMode) and a recorder can't record again until it is turned back on
// (ios/AudioRecorder.swift, startRecording). That is how a question asked
// during a visit used to cut the visit short: its own Stop turned recording
// off for everyone. And without background recording in that mode, the app
// leaving the screen pauses every recorder recording, and coming back
// records again on every one that isn't — one the person paused too
// (OnAppEntersBackground/Foreground; Android's AudioModule.kt does the same).
// Read aloud's fallback, the phone's own voice (expo-speech), is held to the
// same: refused over a recording going, read in a paused one's mode, and
// stopped — heard to stop — before a new recording, or the paused one, records.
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

// Just enough of React for a hook, or a component that renders nothing:
// each hook keeps its place from one render to the next, a state change
// renders again, an effect runs after a render when its deps changed (every
// render with none), and unmounting runs every cleanup.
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
    useRef: (initial) => {
      const k = at++;
      if (!slots[k]) slots[k] = { current: initial };
      return slots[k];
    },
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
      effects.push(() => {
        if (typeof slot.cleanup === 'function') slot.cleanup();
        slot.cleanup = effect();
      });
    },
  };
  const view = {
    current: undefined,
    render() {
      const outer = hooks;
      hooks = own;
      at = 0;
      effects = [];
      try { view.current = component(); } finally { hooks = outer; }
      const run = effects;
      effects = [];
      for (const effect of run) effect();
    },
    unmount() {
      if (!alive) return;
      alive = false;
      for (const slot of slots) if (slot && typeof slot.cleanup === 'function') slot.cleanup();
    },
  };
  view.render();
  mounted.push(view);
  return view;
}

// notifications: Android's notification permission (a background recording
// there runs as a service with a notification).
const phone = { mode: {}, modes: [], recorders: [], mostLive: 0, player: null, notifications: true, speaking: false, spoken: [], speechStops: 0, pending: [] };
// A voice being heard as a recorder records: it is in the recording.
const voiceHeard = () => phone.speaking || !!phone.player?.playing;
const liveNow = () => phone.recorders.filter((r) => r.state === 'recording').length;
let files = 0;
class Recorder {
  constructor() {
    this.state = 'idle';
    this.allowed = !!phone.mode.allowsRecording;
    this.uri = null;
    this.cut = false;
    this.overVoice = false;
    phone.recorders.push(this);
  }
  async prepareToRecordAsync() {
    this.state = 'prepared';
    this.cut = false;
    this.uri = `file:///cache/recording-${++files}.m4a`;
  }
  record() {
    if (!this.allowed) throw new Error('Recording not allowed on iOS. Enable with Audio.setAudioModeAsync');
    if (this.state !== 'prepared' && this.state !== 'paused') return;
    this.state = 'recording';
    if (voiceHeard()) this.overVoice = true;
    phone.mostLive = Math.max(phone.mostLive, liveNow());
  }
  pause() { if (this.state === 'recording') this.state = 'paused'; }
  async stop() { if (this.state === 'recording' || this.state === 'paused') this.state = 'stopped'; }
  // A recording cut short reads as 0:00 from then on.
  getStatus() { return { isRecording: this.state === 'recording', durationMillis: this.cut ? 0 : 60_000 }; }
}
phone.background = () => {
  if (!phone.mode.allowsBackgroundRecording) for (const r of phone.recorders) r.pause();
};
phone.foreground = () => {
  if (!phone.mode.allowsBackgroundRecording) for (const r of phone.recorders) if (r.allowed && r.state !== 'recording') r.record();
};
stub('expo-audio', {
  useAudioRecorder: () => {
    const ref = hooks.useRef(null);
    if (!ref.current) ref.current = new Recorder();
    return ref.current;
  },
  // The real hook polls; here a render (app.tick()) reads the status afresh.
  useAudioRecorderState: (recorder) => recorder.getStatus(),
  requestRecordingPermissionsAsync: async () => ({ granted: true }),
  requestNotificationPermissionsAsync: async () => ({ granted: phone.notifications !== false }),
  setAudioModeAsync: async (mode) => {
    phone.modes.push(mode);
    phone.mode = mode;
    for (const r of phone.recorders) {
      if (!mode.allowsRecording && r.state === 'recording') { r.state = 'stopped'; r.cut = true; }
      r.allowed = !!mode.allowsRecording;
    }
  },
  // A player's remove() only forgets it: on a phone it plays on until pause
  // or release (ios/AudioModule.swift and AudioModule.kt, Function("remove")).
  // And on iOS a pause (or the end of playback) switches the audio session off
  // 0.1 s later unless the player keeps it on, cutting any recorder running by
  // then (ios/AudioModule.swift deactivateSession checks players only).
  createAudioPlayer: (uri, opts = {}) => (phone.player = {
    uri, opts, playing: false, addListener() {}, play() { this.playing = true; },
    pause() { this.playing = false; if (!opts.keepAudioSessionActive) phone.sessionOffSoon = true; },
    remove() {}, release() { this.playing = false; },
  }),
  AudioQuality: {},
  IOSOutputFormat: {},
});
// expo-speech: the phone's own voice, heard from speak() until it is done or
// stopped; stop() goes quiet a tick later, as the native one answers.
stub('expo-speech', {
  __esModule: true,
  maxSpeechInputLength: 4000,
  speak: (text, opts) => {
    phone.spoken.push(text);
    phone.pending.push(opts);
    phone.speaking = true;
    setImmediate(() => opts.onStart?.());
  },
  stop: () => {
    phone.speechStops++;
    return new Promise((resolve) => setImmediate(() => {
      phone.speaking = false;
      phone.pending.splice(0).forEach((o) => o.onStopped?.());
      resolve();
    }));
  },
});
const reactNative = { Platform: { OS: 'ios' } };
stub('react-native', reactNative);
stub('expo-keep-awake', { activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} });
class File {
  constructor(dir, name) { this.uri = `file:///cache/${name}`; this.exists = true; }
  write() {}
  delete() { this.exists = false; }
}
stub('expo-file-system', { File, Paths: { cache: {} } });
stub(path.join(SRC, 'lib/api.ts'), { authHeaders: () => ({}), serverUrl: () => 'https://pedshub.test' });
let online = true;
stub(path.join(SRC, 'lib/net.ts'), { isOnline: () => online });
let keys = 0;
stub(path.join(SRC, 'lib/chats.ts'), { newKey: () => `rec-${++keys}` });

// What happens to the audio once stopped: the app-wide recorder's goes into
// the queue on the phone (lib/recordings.ts addRecording, "saved" here,
// whole unless something cut it short first); a dictation's is sent once
// (lib/dictation.ts transcribeClip) and its words come back ("said").
let app = null;
const cutShort = (uri) => !!phone.recorders.find((r) => r.uri === uri)?.cut;
stub(path.join(SRC, 'lib/recordings.ts'), {
  addRecording: async (uri, kind, durationMs, id, noteType) => {
    if (app.saveFails) throw new Error("The recording didn't save");
    app.saved.push({ kind, noteType, whole: !cutShort(uri) });
  },
  // The queue on the phone holds what was added (lib/liveRecording.ts lets a note go only then).
  queueSaved: () => true,
});
stub(path.join(SRC, 'lib/dictation.ts'), {
  transcribeClip: async (uri, module) => (cutShort(uri) ? 'cut short' : `${module} words`),
});
stub(path.join(SRC, 'components/ui.tsx'), { useToast: () => (message) => app.toasts.push(message) });
let fetched = 0;
let ttsStatus = 200;
global.fetch = async () => { fetched++; return { ok: ttsStatus < 400, status: ttsStatus, headers: { get: () => 'audio/mpeg' }, arrayBuffer: async () => new ArrayBuffer(8) }; };

const REAL = ['lib/mic.ts', 'lib/busy.ts', 'lib/recorder.ts', 'lib/notekit/speech.ts', 'lib/useDictation.ts', 'components/RecorderProvider.tsx']
  .map((f) => path.join(SRC, f));
const SAVED = "Saved the earlier recording; it's being transcribed";
const SENT = "Stopped the earlier recording; it's being transcribed";
const WAIT = 'Finish or pause the recording first';

// RecorderProvider's audio mode for a visit, on an iPhone.
const VISIT = { allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: true, interruptionMode: 'doNotMix' };

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

/** A fresh app: the real owner, recorder store, provider, Read aloud and
 * useDictation loaded anew, with the provider mounted above every screen as
 * in app/_layout.tsx. */
function fresh() {
  for (const view of mounted.splice(0)) view.unmount();
  for (const file of REAL) delete require.cache[file];
  Object.assign(phone, { mode: {}, modes: [], recorders: [], mostLive: 0, player: null, notifications: true, speaking: false, spoken: [], speechStops: 0, pending: [] });
  reactNative.Platform.OS = 'ios';
  fetched = 0;
  ttsStatus = 200;
  online = true;
  app = { toasts: [], saved: [], said: [], errors: [], saveFails: false };
  app.mic = require(REAL[0]);
  app.busy = require(REAL[1]);
  app.store = require(REAL[2]);
  app.speech = require(REAL[3]);
  const { useDictation } = require(REAL[4]);
  const { RecorderProvider } = require(REAL[5]);
  mount(() => RecorderProvider());
  app.visit = phone.recorders[0];
  // The status poll: every recorder mounted reads expo-audio's status again.
  app.tick = () => { for (const view of mounted) view.render(); };
  /** useDictation as the screens use it: a form's Listen in or a Dictate
   * button ("recording"), or the Assistant's question ("quick"). */
  app.dictation = (use) => {
    const options = use === 'recording' ? { module: 'encounter', what: 'transcribing the encounter', use } : undefined;
    const view = mount(() => useDictation((text) => app.said.push(text), (message) => app.errors.push(message), options));
    return {
      rec: phone.recorders.at(-1),
      get state() { return view.current.state; },
      start: async () => { await view.current.start(); await settle(); },
      finish: async () => { await view.current.finish(); await settle(); },
    };
  };
  app.start = async (kind, note) => { const started = await app.store.startRecording(kind, note); await settle(); app.tick(); return started; };
  app.pauseResume = async () => { app.store.pauseResumeRecording(); await settle(); app.tick(); };
  app.phase = () => app.store.getRecorderSnapshot().phase;
  return app;
}
afterEach(() => { for (const view of mounted.splice(0)) view.unmount(); });

test('why: on an iPhone, turning recording off when a question is done stops the visit too', async () => {
  // What useDictation did on main: its own recorder, and setAudioModeAsync({ allowsRecording: false }) once done.
  const { setAudioModeAsync } = require('expo-audio');
  fresh();
  const visit = new Recorder();
  await setAudioModeAsync(VISIT);
  await visit.prepareToRecordAsync();
  visit.record();
  const question = new Recorder();
  await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
  await question.prepareToRecordAsync();
  question.record();
  assert.equal(liveNow(), 2, 'two recordings at once');
  await question.stop();
  await setAudioModeAsync({ allowsRecording: false });
  assert.equal(visit.state, 'stopped', 'the visit stopped with nobody tapping Stop');
  assert.equal(visit.getStatus().durationMillis, 0, 'and reads 0:00');
  assert.throws(() => visit.record(), /not allowed/, 'and Resume cannot bring it back');
});

test('Listen in while a visit is recording: the visit is stopped and saved whole, with its note, then Listen in starts', async () => {
  const app = fresh();
  const listen = app.dictation('recording');
  assert.equal(await app.start('encounter', 'sickvisit'), true);
  await listen.start();
  assert.deepEqual(app.saved, [{ kind: 'encounter', noteType: 'sickvisit', whole: true }]);
  assert.deepEqual(app.toasts, [SAVED]);
  assert.equal(app.phase(), 'idle');
  assert.equal(app.visit.state, 'stopped');
  assert.equal(listen.rec.state, 'recording');
  assert.equal(listen.state, 'recording');
  assert.equal(phone.mostLive, 1, 'never two recording at once');
  // Listen in's own Stop: its words are written down, and recording is turned off.
  await listen.finish();
  assert.deepEqual(app.said, ['encounter words']);
  assert.equal(phone.mode.allowsRecording, false);
});

test('Scribe\'s Record for another note while one is going: the first is saved with its own note, the second recorded', async () => {
  const app = fresh();
  await app.start('encounter', 'hpi');
  assert.equal(await app.start('dictation', 'soap'), true);
  assert.deepEqual(app.saved, [{ kind: 'encounter', noteType: 'hpi', whole: true }]);
  const now = app.store.getRecorderSnapshot();
  assert.deepEqual([now.phase, now.kind, now.noteType], ['recording', 'dictation', 'soap']);
  assert.equal(app.visit.state, 'recording');
  assert.deepEqual(app.toasts, [SAVED]);
  assert.equal(phone.mostLive, 1);
  // The second, stopped, is saved with its own note.
  await app.store.stopRecording();
  assert.deepEqual(app.saved[1], { kind: 'dictation', noteType: 'soap', whole: true });
});

test('Scribe\'s Record while a form\'s Listen in is going: Listen in stops and its words are still written down', async () => {
  const app = fresh();
  const listen = app.dictation('recording');
  await listen.start();
  assert.equal(await app.start('encounter', 'hpi'), true);
  assert.deepEqual(app.said, ['encounter words']);
  assert.equal(listen.rec.state, 'stopped');
  assert.equal(listen.state, 'idle');
  assert.equal(app.visit.state, 'recording');
  // Listen in's audio is sent, as its own Stop sends it, not kept on the
  // phone: the toast doesn't say it was saved.
  assert.deepEqual(app.toasts, [SENT]);
  assert.equal(phone.mostLive, 1);
});

test('Listen in on another box while one is going: the first is stopped and sent, and the toast doesn\'t say saved', async () => {
  const app = fresh();
  const first = app.dictation('recording');
  const second = app.dictation('recording');
  await first.start();
  await second.start();
  assert.deepEqual(app.said, ['encounter words']);
  assert.equal(first.rec.state, 'stopped');
  assert.equal(second.rec.state, 'recording');
  assert.deepEqual(app.toasts, [SENT]);
  assert.equal(phone.mostLive, 1);
});

test('a spoken question while a recording is going is refused, and the recording is not touched', async () => {
  const app = fresh();
  const question = app.dictation('quick');
  await app.start('encounter', 'hpi');
  const modes = phone.modes.length;
  await question.start();
  assert.deepEqual(app.errors, [WAIT]);
  assert.equal(question.rec.state, 'idle', 'its recorder never started');
  assert.equal(question.state, 'idle');
  assert.equal(app.visit.state, 'recording');
  assert.equal(phone.modes.length, modes, 'the audio mode was not changed');
  assert.deepEqual(app.saved, []);
  assert.deepEqual(app.toasts, []);
});

test('a spoken question while the recording is paused goes, and the recording can go on afterwards in its own mode', async () => {
  const app = fresh();
  const question = app.dictation('quick');
  await app.start('encounter', 'hpi');
  await app.pauseResume();
  assert.equal(app.phase(), 'paused');
  await question.start();
  assert.equal(question.rec.state, 'recording');
  await question.finish();
  assert.deepEqual(app.said, ['assistant words']);
  // The visit's own mode back, not recording turned off.
  assert.deepEqual(phone.mode, VISIT);
  await app.pauseResume();
  assert.equal(app.visit.state, 'recording');
  assert.equal(app.phase(), 'recording');
  assert.deepEqual(app.saved, []);
  assert.equal(phone.mostLive, 1);
  await app.store.stopRecording();
  assert.deepEqual(app.saved, [{ kind: 'encounter', noteType: 'hpi', whole: true }]);
});

test('a question asked in the pause records in the recording\'s audio mode: leaving the app and coming back never restarts the paused visit', async () => {
  const app = fresh();
  const question = app.dictation('quick');
  await app.start('encounter', 'hpi');
  await app.pauseResume();
  await question.start();
  assert.deepEqual(phone.mode, VISIT);
  // The phone locked, or another app opened, before Done; then back.
  phone.background();
  phone.foreground();
  app.tick();
  assert.equal(app.visit.state, 'paused', 'still paused: only Resume records it again');
  assert.equal(app.phase(), 'paused');
  assert.equal(question.rec.state, 'recording', 'the question went on, as the visit would have');
  assert.equal(phone.mostLive, 1, 'never two recording at once');
  await question.finish();
  assert.deepEqual(app.said, ['assistant words']);
  assert.deepEqual(phone.mode, VISIT);
});

test('a question with nothing recording records in the same mode as a visit, and turns recording off when done', async () => {
  const app = fresh();
  const question = app.dictation('quick');
  await question.start();
  assert.deepEqual(phone.mode, VISIT);
  await question.finish();
  assert.equal(phone.mode.allowsRecording, false);
  assert.equal(phone.mode.allowsBackgroundRecording, false);
});

// The quick recorders used to have no background recording: expo-audio
// paused them as the app left the screen and recorded again on return, so a
// Listen in stopped hearing the visit when the phone locked itself
// (ios/AudioModule.swift OnAppEntersBackground; AudioModule.kt the same).
test('a Listen in goes on hearing with the phone locked or another app in front', async () => {
  const app = fresh();
  const listen = app.dictation('recording');
  await listen.start();
  assert.deepEqual(phone.mode, VISIT, 'the visit\'s own background mode');
  phone.background();
  assert.equal(listen.rec.state, 'recording', 'still recording with the screen locked');
  phone.foreground();
  assert.equal(listen.rec.state, 'recording');
  await listen.finish();
  assert.deepEqual(app.said, ['encounter words']);
  assert.deepEqual(app.errors, []);
});

test('a spoken question goes on recording with the screen locked too', async () => {
  const app = fresh();
  const question = app.dictation('quick');
  await question.start();
  phone.background();
  assert.equal(question.rec.state, 'recording');
  phone.foreground();
  await question.finish();
  assert.deepEqual(app.said, ['assistant words']);
});

test('on Android with notifications off, a Listen in records with the app in front and says it will pause outside it', async () => {
  const app = fresh();
  reactNative.Platform.OS = 'android';
  phone.notifications = false;
  const listen = app.dictation('recording');
  await listen.start();
  assert.equal(listen.rec.state, 'recording');
  assert.equal(phone.mode.allowsBackgroundRecording, false, 'no service without notification permission');
  assert.equal(app.errors.length, 1);
  assert.match(app.errors[0], /pauses while the phone is locked or another app is open/);
  phone.background();
  assert.equal(listen.rec.state, 'paused', 'as the person was told');
});

test('on Android with notifications on, Scribe\'s Record and a Listen in both record in the background', async () => {
  const app = fresh();
  reactNative.Platform.OS = 'android';
  const listen = app.dictation('recording');
  await listen.start();
  assert.equal(phone.mode.allowsBackgroundRecording, true);
  assert.equal(await app.start('encounter', 'hpi'), true);
  assert.equal(phone.mode.allowsBackgroundRecording, true);
  assert.equal(app.store.getRecorderSnapshot().foregroundOnly, false);
  assert.deepEqual(app.errors, []);
});

test('Resume while a question asked in the pause is still going: the question is finished first', async () => {
  const app = fresh();
  const question = app.dictation('quick');
  await app.start('encounter', 'hpi');
  await app.pauseResume();
  await question.start();
  await app.pauseResume();
  assert.deepEqual(app.said, ['assistant words']);
  assert.equal(question.rec.state, 'stopped');
  assert.equal(app.visit.state, 'recording');
  assert.deepEqual(phone.mode, VISIT);
  assert.equal(phone.mostLive, 1);
});

test('a question going when a recording starts is finished (its words still arrive), never dropped', async () => {
  const app = fresh();
  const question = app.dictation('quick');
  await question.start();
  assert.equal(await app.start('encounter', 'hpi'), true);
  assert.deepEqual(app.said, ['assistant words']);
  assert.deepEqual(app.toasts, [], 'only a saved recording is announced');
  assert.equal(app.visit.state, 'recording');
});

test('Read aloud while a recording is going is refused: nothing fetched, the audio mode not touched', async () => {
  const app = fresh();
  await app.start('encounter', 'hpi');
  const modes = phone.modes.length;
  await assert.rejects(app.speech.readAloud('Assessment', () => {}), { message: WAIT });
  assert.equal(fetched, 0);
  assert.equal(phone.modes.length, modes);
  assert.equal(app.visit.state, 'recording');
});

test('Read aloud while the recording is paused plays in the recording\'s mode; a new recording stops the reading', async () => {
  const app = fresh();
  const listen = app.dictation('recording');
  await app.start('encounter', 'hpi');
  await app.pauseResume();
  let ended = 0;
  await app.speech.readAloud('Assessment', () => { ended++; });
  assert.equal(fetched, 1);
  assert.equal(phone.player.playing, true);
  assert.deepEqual(phone.mode, VISIT, 'recording stays allowed, so the visit can still go on');
  phone.sessionOffSoon = false;
  await listen.start();
  assert.equal(phone.player.playing, false);
  assert.equal(listen.rec.overVoice, false, 'paused before Listen in recorded');
  assert.equal(phone.sessionOffSoon, false, 'stopping the reading must not switch the audio session off under the new recording');
  assert.equal(ended, 1, 'its button goes back to Read');
  assert.deepEqual(app.saved, [{ kind: 'encounter', noteType: 'hpi', whole: true }]);
});

test('Read aloud with nothing recording plays as before, and its Stop stops the voice', async () => {
  const app = fresh();
  await app.speech.readAloud('Assessment', () => {});
  assert.deepEqual(phone.mode, { playsInSilentMode: true, allowsRecording: false });
  assert.equal(phone.player.playing, true);
  app.speech.stopReading();
  assert.equal(phone.player.playing, false);
});

test('Read aloud with the server\'s voice failing, while a recording is going: refused the same, and the phone\'s voice says nothing', async () => {
  const app = fresh();
  await app.start('encounter', 'hpi');
  const modes = phone.modes.length;
  ttsStatus = 500;
  await assert.rejects(app.speech.readAloud('Assessment', () => {}), { message: WAIT });
  online = false;
  await assert.rejects(app.speech.readAloud('Assessment', () => {}), { message: WAIT });
  assert.equal(fetched, 0);
  assert.deepEqual(phone.spoken, []);
  assert.equal(phone.modes.length, modes);
  assert.equal(app.visit.state, 'recording');
});

test('the phone\'s voice while the recording is paused reads in the recording\'s mode; a new recording stops it before it records', async () => {
  const app = fresh();
  const listen = app.dictation('recording');
  await app.start('encounter', 'hpi');
  await app.pauseResume();
  ttsStatus = 500;
  let ended = 0;
  await app.speech.readAloud('Assessment', () => { ended++; });
  assert.deepEqual(phone.spoken, ['Assessment']);
  assert.equal(phone.speaking, true);
  assert.deepEqual(phone.mode, VISIT, 'recording stays allowed, so the visit can still go on');
  await listen.start();
  assert.equal(phone.speechStops, 1);
  assert.equal(phone.speaking, false);
  assert.equal(listen.rec.state, 'recording');
  assert.equal(listen.rec.overVoice, false, 'the phone\'s voice had stopped before Listen in recorded');
  assert.equal(ended, 1, 'its button goes back to Read');
  assert.deepEqual(app.saved, [{ kind: 'encounter', noteType: 'hpi', whole: true }]);
  assert.equal(phone.mostLive, 1);
});

test('the phone\'s voice, offline, with nothing recording: Scribe\'s Record stops it before the visit records', async () => {
  const app = fresh();
  online = false;
  await app.speech.readAloud('Assessment', () => {});
  assert.equal(fetched, 0);
  assert.equal(phone.speaking, true);
  assert.deepEqual(phone.mode, { playsInSilentMode: true, allowsRecording: false });
  online = true;
  assert.equal(await app.start('encounter', 'hpi'), true);
  assert.equal(phone.speechStops, 1);
  assert.equal(app.visit.state, 'recording');
  assert.equal(app.visit.overVoice, false);
});

test('Resume while the phone\'s voice reads in the pause: the voice stops before the visit records again', async () => {
  const app = fresh();
  await app.start('encounter', 'hpi');
  await app.pauseResume();
  ttsStatus = 403;
  let ended = 0;
  await app.speech.readAloud('Assessment', () => { ended++; });
  assert.equal(phone.speaking, true);
  await app.pauseResume();
  assert.equal(app.visit.state, 'recording');
  assert.equal(app.phase(), 'recording');
  assert.equal(phone.speaking, false);
  assert.equal(app.visit.overVoice, false);
  assert.equal(ended, 1);
  assert.deepEqual(phone.mode, VISIT);
});

test('an earlier recording that could not be saved is not recorded over: the new one does not start', async () => {
  const app = fresh();
  const listen = app.dictation('recording');
  await app.start('encounter', 'hpi');
  app.saveFails = true;
  await listen.start();
  assert.equal(listen.rec.state, 'idle');
  assert.notEqual(app.phase(), 'idle', 'still the recorder\'s, to Stop again');
  assert.deepEqual(app.toasts, ["The recording didn't save"], 'the failed save says why; nothing says it was saved');
  assert.deepEqual(app.errors, []);
  // Stop again, once it can be saved: the same recording, whole.
  app.saveFails = false;
  await app.store.stopRecording();
  assert.deepEqual(app.saved, [{ kind: 'encounter', noteType: 'hpi', whole: true }]);
});

test('two starts at once take turns: each earlier one saved, never two recording', async () => {
  const app = fresh();
  const listen = app.dictation('recording');
  await app.start('encounter', 'hpi');
  await Promise.all([listen.start(), app.start('dictation', 'soap')]);
  await settle();
  assert.equal(phone.mostLive, 1);
  assert.deepEqual(app.saved, [{ kind: 'encounter', noteType: 'hpi', whole: true }]);
  assert.deepEqual(app.said, ['encounter words']);
  const now = app.store.getRecorderSnapshot();
  assert.deepEqual([now.phase, now.kind, now.noteType], ['recording', 'dictation', 'soap']);
});

test('the microphone in use counts as busy, so an update never restarts the app over it', async () => {
  const app = fresh();
  const question = app.dictation('quick');
  assert.equal(app.busy.isBusy(), false);
  await question.start();
  assert.equal(app.busy.isBusy(), true);
  await question.finish();
  assert.equal(app.busy.isBusy(), false);
  await app.start('encounter', 'hpi');
  assert.equal(app.busy.isBusy(), true);
  await app.store.stopRecording();
  assert.equal(app.busy.isBusy(), false);
});

test('a pause the phone makes (a call) is published as interrupted; a tapped pause is not, and Resume clears it', async () => {
  const app = fresh();
  await app.start('encounter', 'hpi');
  // The phone pauses the recorder itself: nobody tapped Pause.
  app.visit.pause();
  app.tick();
  assert.equal(app.phase(), 'paused');
  assert.equal(app.store.getRecorderSnapshot().interrupted, true);
  await app.pauseResume();
  assert.equal(app.phase(), 'recording');
  assert.equal(app.store.getRecorderSnapshot().interrupted, false);
  await app.pauseResume();
  assert.equal(app.phase(), 'paused');
  assert.equal(app.store.getRecorderSnapshot().interrupted, false, 'the person paused it');
});

test('the recording carries the Scribe note it was started for, and where its words go, to the queue', async () => {
  const app = fresh();
  const seen = [];
  const recordings = require.cache[path.join(SRC, 'lib/recordings.ts')].exports;
  const before = recordings.addRecording;
  recordings.addRecording = async (uri, kind, durationMs, id, noteType, to) => { seen.push(to); return before(uri, kind, durationMs, id, noteType); };
  await app.store.startRecording('encounter', 'sickvisit', { draftId: 'd9', target: 'stage:2', module: 'ed' });
  await settle();
  assert.equal(app.store.getRecorderSnapshot().draftId, 'd9');
  assert.equal(app.store.getRecorderSnapshot().target, 'stage:2');
  await app.store.stopRecording();
  recordings.addRecording = before;
  assert.deepEqual(seen, [{ draftId: 'd9', target: 'stage:2', module: 'ed' }]);
  assert.deepEqual(app.saved, [{ kind: 'encounter', noteType: 'sickvisit', whole: true }]);
});

// So it can't come back: nothing records, or changes the audio mode, except through lib/mic.ts.
const sources = (dir = SRC) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name);
  if (e.isDirectory()) return sources(full);
  return /\.tsx?$/.test(e.name) ? [[path.relative(SRC, full), fs.readFileSync(full, 'utf8')]] : [];
});

test('only lib/mic.ts sets the audio mode; every recorder starts through it, and Read aloud — either voice — asks it first', () => {
  const all = sources();
  assert.deepEqual(all.filter(([, s]) => /setAudioModeAsync\s*\(/.test(s)).map(([f]) => f), ['lib/mic.ts']);
  const recorders = all.filter(([, s]) => /useAudioRecorder\s*\(|new AudioModule\.AudioRecorder|createAudioRecorder/.test(s));
  assert.deepEqual(recorders.map(([f]) => f).sort(), ['components/RecorderProvider.tsx', 'lib/useDictation.ts']);
  for (const [file, s] of recorders) assert.match(s, /startMic\(/, `${file} starts through startMic`);
  const players = all.filter(([, s]) => /createAudioPlayer\s*\(|useAudioPlayer\s*\(/.test(s));
  assert.deepEqual(players.map(([f]) => f), ['lib/notekit/speech.ts']);
  assert.match(players[0][1], /claimPlayback\(/);
  // The phone's own voice too: only Read aloud speaks, through the same claim.
  const voices = all.filter(([, s]) => /from "expo-speech"|require\(['"]expo-speech/.test(s));
  assert.deepEqual(voices.map(([f]) => f), ['lib/notekit/speech.ts']);
});

test('every recorder takes its audio mode from mic.ts recordingMode; nothing else asks for background recording', () => {
  const all = sources();
  for (const f of ['components/RecorderProvider.tsx', 'lib/useDictation.ts']) {
    const s = all.find(([file]) => file === f)[1];
    assert.match(s, /await recordingMode\(\)/, `${f} records in recordingMode()`);
  }
  assert.deepEqual(all.filter(([, s]) => /allowsBackgroundRecording:\s*(true|background)/.test(s)).map(([f]) => f), ['lib/mic.ts']);
  assert.deepEqual(all.filter(([, s]) => /requestNotificationPermissionsAsync\(/.test(s)).map(([f]) => f), ['lib/mic.ts']);
});

test('Listen in and Dictate are recordings; the Assistant\'s question is not', () => {
  const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
  // useDictation's options, the last argument: { module, what, use }.
  const options = /useDictation\([\s\S]*?\{ module, what: [^}]*\}\);/;
  assert.match(read('components/notekit/Encounter.tsx').match(options)[0], /use: "recording", survives: true \}\);$/);
  assert.match(read('components/notekit/Fields.tsx').match(options)[0], /use: "recording", survives: true \}\);$/);
  assert.doesNotMatch(read('components/Composer.tsx'), /use: "recording"/);
});

// No dictation stops by itself any more (they stopped at 3, 10, 15 and 30
// minutes). Scribe's Record keeps its 50-minute stop, with a warning at 45: a
// limit the owner keeps (docs/limits.md, "Limits the owner keeps").
test('no dictation stops by itself: a long Listen in goes on until its Stop; Scribe stops at 50 minutes', async () => {
  const app = fresh();
  const listen = app.dictation('recording');
  const timers = [];
  const realSetTimeout = global.setTimeout;
  global.setTimeout = (fn, ms, ...rest) => { timers.push(ms); return realSetTimeout(fn, ms, ...rest); };
  try {
    await listen.start();
    assert.ok(!timers.some((ms) => ms >= 60_000), 'no stop scheduled for later');
    assert.equal(listen.state, 'recording');
  } finally { global.setTimeout = realSetTimeout; }
  await listen.finish();
  const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
  assert.doesNotMatch(read('lib/useDictation.ts'), /longestMs|setTimeout/);
  const provider = read('components/RecorderProvider.tsx');
  assert.match(provider, /const WARN_AT = 45 \* 60_000;/);
  assert.match(provider, /const STOP_AT = 50 \* 60_000;/);
  assert.match(provider, /toast\("45 minutes — the recording stops at 50"\)/);
  assert.match(provider, /if \(ms > STOP_AT\) stop\(\);/);
  for (const f of ['app/(app)/note/[id].tsx', 'components/notekit/Fields.tsx', 'components/notekit/Encounter.tsx']) {
    assert.doesNotMatch(read(f), /longestMs/, f);
  }
});
