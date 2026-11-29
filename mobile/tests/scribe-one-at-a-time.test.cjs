// One recording at a time, exactly as lib/mic.ts has it, from the Scribe's
// capture buttons too (src/lib/scribe/capture.ts): the launcher and the action
// bar stay enabled while another recording runs, and a start saves the one
// going first ("Saved the earlier recording; it's being transcribed") — with
// its own note and target — then records for the new note. The real
// RecorderProvider and mic.ts run on just enough of React, as in
// tests/one-recording.test.cjs.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const SRC = path.join(__dirname, '../src');
const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

// Just enough of React to run RecorderProvider: hooks keep their place, state renders again, effects run.
let hooks = null;
stub('react', {
  useRef: (i) => hooks.useRef(i), useState: (i) => hooks.useState(i), useEffect: (e, d) => hooks.useEffect(e, d),
  useSyncExternalStore: (s, get) => get(), useMemo: (fn) => fn(),
});
function mount(component) {
  const slots = [];
  let at = 0;
  let effects = [];
  const own = {
    useRef: (initial) => { const k = at++; if (!slots[k]) slots[k] = { current: initial }; return slots[k]; },
    useState: (initial) => {
      const k = at++;
      if (!slots[k]) {
        const slot = { value: typeof initial === 'function' ? initial() : initial };
        slot.set = (next) => { const v = typeof next === 'function' ? next(slot.value) : next; if (!Object.is(v, slot.value)) { slot.value = v; view.render(); } };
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
      const outer = hooks; hooks = own; at = 0; effects = [];
      try { component(); } finally { hooks = outer; }
      const run = effects; effects = [];
      for (const e of run) e();
    },
  };
  view.render();
  return view;
}

class Recorder {
  constructor() { this.state = 'idle'; this.uri = null; }
  async prepareToRecordAsync() { this.state = 'prepared'; this.uri = `file:///cache/r-${Math.random()}.m4a`; }
  record() { this.state = 'recording'; }
  pause() { if (this.state === 'recording') this.state = 'paused'; }
  async stop() { this.state = 'stopped'; }
  getStatus() { return { isRecording: this.state === 'recording', durationMillis: 30_000 }; }
}
stub('expo-audio', {
  useAudioRecorder: () => { const r = hooks.useRef(null); if (!r.current) r.current = new Recorder(); return r.current; },
  useAudioRecorderState: (r) => r.getStatus(),
  requestRecordingPermissionsAsync: async () => ({ granted: true }),
  requestNotificationPermissionsAsync: async () => ({ granted: true }),
  setAudioModeAsync: async () => {},
  AudioQuality: {}, IOSOutputFormat: {},
});
stub('react-native', { Platform: { OS: 'ios' } });
stub('expo-keep-awake', { activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); } },
});
// The folder Scribe records into, for the note kept while it records (src/lib/liveRecording.ts): empty here.
class File { constructor(...at) { this.uri = at.map((x) => x.uri ?? x).join('/'); this.exists = false; } delete() {} }
class Directory { constructor(...at) { this.uri = at.map((x) => x.uri ?? x).join('/'); this.exists = false; } list() { return []; } }
stub('expo-file-system', { File, Directory, Paths: { document: { uri: 'file:///app/Documents' } } });
let n = 0;
stub(path.join(SRC, 'lib/chats.ts'), { newKey: () => `rec-${++n}` });
const saved = [];
stub(path.join(SRC, 'lib/recordings.ts'), { addRecording: async (uri, kind, durationMs, id, noteType, to) => { saved.push({ id, kind, noteType, ...to }); }, queueSaved: () => true });
const toasts = [];
stub(path.join(SRC, 'components/ui.tsx'), { useToast: () => (m) => toasts.push(m) });

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const store = require(path.join(SRC, 'lib/recorder.ts'));
const { RecorderProvider } = require(path.join(SRC, 'components/RecorderProvider.tsx'));
const capture = require(path.join(SRC, 'lib/scribe/capture.ts'));
const { SAVED_EARLIER } = require(path.join(SRC, 'lib/mic.ts'));

test('Start Recording while a Listen In runs: the Listen In is saved, with its own note and target, and the new note records', async () => {
  mount(() => RecorderProvider());
  const first = await capture.startCapture('sickvisit');
  await settle();
  assert.equal(first.started, true);
  assert.equal(store.getRecorderSnapshot().draftId, first.draft.id);
  const second = await capture.startCapture('encounter');
  await settle();
  assert.equal(second.started, true, 'the launcher was not refused');
  assert.deepEqual(toasts, [SAVED_EARLIER]);
  assert.deepEqual(saved, [{ id: 'rec-1', kind: 'encounter', noteType: 'sickvisit', draftId: first.draft.id, target: 'transcript', module: 'sick' }]);
  const now = store.getRecorderSnapshot();
  assert.deepEqual([now.phase, now.draftId, now.target], ['recording', second.draft.id, 'transcript']);
});

test('a Dictate into a Hospital Course document while a dictation runs: the same rule, each to its own place', async () => {
  const hc = await capture.startCapture('soap', 'full');
  await settle();
  const d = require(path.join(SRC, 'lib/scribe/drafts.ts')).newDraft('hospital');
  assert.equal(await capture.recordFor(d.id, 'field:hp'), true);
  await settle();
  assert.equal(toasts.at(-1), SAVED_EARLIER);
  assert.deepEqual(saved.at(-1), { id: saved.at(-1).id, kind: 'dictation', noteType: 'soap', draftId: hc.draft.id, target: 'transcript', module: 'soap' });
  assert.deepEqual([store.getRecorderSnapshot().draftId, store.getRecorderSnapshot().target], [d.id, 'field:hp']);
});
