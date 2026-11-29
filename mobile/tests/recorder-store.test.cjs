// The app's one recorder (src/lib/recorder.ts): RecorderProvider registers
// itself as the controller once, and every screen drives the same recording
// through start/pauseResume/stop/discard — a second start while one is
// running goes to the same controller, which saves the running one first
// (the real provider, in tests/one-recording.test.cjs), and the state read
// on one "screen" is the same state read on another, because it never lived
// on either.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  discardRecording, getRecorderSnapshot, isRecorderActive, pauseResumeRecording, pushRecorderState,
  recorderKind, registerController, resetRecorderState, startAsked, startKey, startRecording, stopRecording,
} = require('../src/lib/recorder.ts');

// A stand-in for RecorderProvider's real controller: it mirrors what the
// provider itself does (push a snapshot in on start, reset on stop/discard)
// without touching expo-audio.
function fakeController() {
  const calls = { start: 0, started: [], pauseResume: 0, stop: 0, discard: 0 };
  let nextStopId = 'rec-1';
  return {
    calls,
    controller: {
      start: async (kind, noteType) => { calls.start++; calls.started.push([kind, noteType]); pushRecorderState({ phase: 'recording', kind, noteType: noteType ?? null, durationMs: 0, level: 0, foregroundOnly: false }); return true; },
      pauseResume: () => { calls.pauseResume++; },
      stop: async () => { calls.stop++; const id = nextStopId; resetRecorderState(); return id; },
      discard: async () => { calls.discard++; resetRecorderState(); },
    },
    setNextStopId: (id) => { nextStopId = id; },
  };
}

beforeEach(() => {
  registerController(null);
  resetRecorderState();
});

test('starting from idle reaches the controller and the screen that started it', async () => {
  const { controller, calls } = fakeController();
  registerController(controller);
  const started = await startRecording('encounter');
  assert.equal(started, true);
  assert.equal(calls.start, 1);
  assert.equal(isRecorderActive(), true);
  assert.equal(recorderKind(), 'encounter');
});

test('the note chosen before recording goes to the controller with the kind, and every screen reads it', async () => {
  const { controller } = fakeController();
  registerController(controller);
  await startRecording('encounter', 'sickvisit');
  assert.equal(getRecorderSnapshot().noteType, 'sickvisit');
  assert.equal(recorderKind(), 'encounter');
  await stopRecording();
  assert.equal(getRecorderSnapshot().noteType, null);
});

test('starting again while one runs is not refused here: it reaches the controller with the new kind and note', async () => {
  const { controller, calls } = fakeController();
  registerController(controller);
  await startRecording('encounter', 'hpi');
  // Scribe's Record for another note while the first is going: the store
  // no longer says no. The provider stops and saves the first, then starts
  // (the real provider, in tests/one-recording.test.cjs).
  await startRecording('dictation', 'soap');
  assert.deepEqual(calls.started, [['encounter', 'hpi'], ['dictation', 'soap']]);
  assert.equal(calls.stop, 0, 'saving the first is the provider\'s, not the store\'s');
});

test('pause, resume and stop go to the one controller the provider registered', async () => {
  const { controller, calls } = fakeController();
  registerController(controller);
  await startRecording('dictation');
  pauseResumeRecording();
  pauseResumeRecording();
  assert.equal(calls.pauseResume, 2);
  const id = await stopRecording();
  assert.equal(id, 'rec-1');
  assert.equal(calls.stop, 1);
  assert.equal(isRecorderActive(), false);
  assert.equal(recorderKind(), null);
});

test('discard resets to idle without a stopped recording\'s id', async () => {
  const { controller, calls } = fakeController();
  registerController(controller);
  await startRecording('encounter');
  await discardRecording();
  assert.equal(calls.discard, 1);
  assert.equal(isRecorderActive(), false);
});

test('a command with no provider mounted does nothing rather than throwing', async () => {
  // Before RecorderProvider has registered (or after it unmounts): the bar
  // and the Record screen must not crash reaching for a recorder that isn't
  // there yet.
  assert.equal(await startRecording('encounter'), false);
  pauseResumeRecording();
  assert.equal(await stopRecording(), undefined);
  await discardRecording();
  assert.equal(isRecorderActive(), false);
});

test('state started on one screen is the same state read on another: nothing resets on navigation', async () => {
  const { controller } = fakeController();
  registerController(controller);
  // "Scribe" starts it.
  await startRecording('encounter');
  const fromScribe = getRecorderSnapshot();
  assert.equal(fromScribe.phase, 'recording');
  // "Navigating" is nothing more than another piece of code reading the same
  // module-level store — there is no screen-owned state to lose.
  const fromAnotherScreen = getRecorderSnapshot();
  assert.deepEqual(fromAnotherScreen, fromScribe);
  assert.equal(recorderKind(), 'encounter');
  // Pushing a status tick (as the provider does every ~250ms while it keeps
  // recording in the background) is visible the same way everywhere too.
  pushRecorderState({ durationMs: 4_000, level: 0.5 });
  assert.equal(getRecorderSnapshot().durationMs, 4_000);
});

test('the Record screen starts at once only for Scribe\'s key, and only once: never for a link from outside the app', () => {
  // pedai://record?start=1, or any key the app didn't make.
  assert.equal(startAsked(undefined), false);
  assert.equal(startAsked('1'), false);
  const key = startKey();
  assert.equal(startAsked(key), true);
  // The same page opened again (the browser's Back, then Forward) doesn't start another.
  assert.equal(startAsked(key), false);
  assert.notEqual(startKey(), startKey());
});
