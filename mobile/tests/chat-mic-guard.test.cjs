// The chat's microphones while a Scribe recording is on (micGuard.ts):
// lib/mic.ts's rule, unchanged — greyed and refused, in mic.ts's own words,
// only while the recording is live; while it is paused they work. The box
// itself (its mic and Voice conversation, tapped while a visit records) is
// held by chat-redesign.spec.js in the browser build.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
// lib/mic.ts reads Platform and asks for notification permission for background recording (main's recordingMode).
stub('react-native', { Platform: { OS: 'ios' } });
stub('expo-audio', { __esModule: true, setAudioModeAsync: async () => {}, requestNotificationPermissionsAsync: async () => ({ granted: true }) });

const { micGuard, pressMic } = require('../src/components/chat/micGuard.ts');
const { RECORDING_GOING } = require('../src/lib/mic.ts');

test('live: greyed, and a tap is refused with RECORDING_GOING', () => {
  assert.deepEqual(micGuard('recording'), { greyed: true, refusal: RECORDING_GOING });
  assert.equal(RECORDING_GOING, 'Finish or pause the recording first');
});

test('paused, idle or finishing: the mic works', () => {
  for (const phase of ['paused', 'idle', 'finishing']) assert.deepEqual(micGuard(phase), { greyed: false, refusal: null }, phase);
});

test('a tap while live is refused before anything starts; paused, it starts', () => {
  let started = 0;
  const start = () => { started++; };
  assert.equal(pressMic('recording', start), RECORDING_GOING);
  assert.equal(started, 0, 'nothing starts while the recording is live');
  for (const phase of ['paused', 'idle', 'finishing']) assert.equal(pressMic(phase, start), null, phase);
  assert.equal(started, 3);
  // A saved chat still opening: refused with the screen's reason; a live recording's comes first.
  assert.equal(pressMic('idle', start, 'Wait for the chat to open'), 'Wait for the chat to open');
  assert.equal(pressMic('recording', start, 'Wait for the chat to open'), RECORDING_GOING);
  assert.equal(started, 3);
});
