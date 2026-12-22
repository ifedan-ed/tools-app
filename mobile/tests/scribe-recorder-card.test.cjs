// Render the card's real React elements against the recorder snapshot.
// Phone storage, the microphone and the network are not used in this test.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

function stub(name, exports) {
  const file = require.resolve(name);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

let snapshot;
stub('react', {
  ...require('react'),
  useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
  useRef: current => ({ current }),
  useEffect: () => {},
});
stub('react-native', { Text: 'Text', View: 'View', StyleSheet: { create: s => s } });
stub('@/lib/recorder', { useRecorderSnapshot: () => snapshot });
stub('@/lib/noteTypes', { noteType: () => ({ name: 'Sick Visit' }) });
stub('@/lib/format', { clock: ms => ms === 75000 ? '01:15' : '00:00' });
stub('@/lib/theme', { colors: {} });
stub('@/components/Icon', {});
stub('@/components/ui', {});
stub('@/components/scribe/styles', { sc: {} });

const { RecorderCard } = require('@/components/scribe/RecorderCard');
const text = el => {
  if (typeof el === 'string') return el;
  if (Array.isArray(el)) return el.map(text).filter(Boolean).join(' ');
  return el?.props ? text(el.props.children) : '';
};
const card = (k, more = {}) => {
  snapshot = { phase: k, durationMs: 75000, interrupted: false, ...more };
  return text(RecorderCard({ draft: { type: 'sickvisit', recorded: [] }, state: { k, ms: 75000, ...more } }));
};

test('a stopped file that did not save has a retry message and a duration, with no Resume instruction', () => {
  const copy = card('unsaved');
  assert.match(copy, /RECORDING NOT SAVED.*01:15.*Retry save/);
  assert.doesNotMatch(copy, /Resume|keeps recording|transcribing/i);
});

test('a phone with background recording off is never told that locking it will keep recording', () => {
  const copy = card('recording', { foregroundOnly: true });
  assert.match(copy, /Pauses outside the app/);
  assert.doesNotMatch(copy, /Keeps recording/);
  assert.match(card('recording'), /Keeps recording if you leave this screen or lock the phone/);
});

test('the recorder distinguishes a manual pause from an interruption without guessing its cause', () => {
  assert.match(card('paused'), /PAUSED.*Resume/);
  const copy = card('paused', { interrupted: true });
  assert.match(copy, /INTERRUPTED.*Resume/);
  assert.doesNotMatch(copy, /call/i);
});

test('the close-app warning appears once, only when recovery is unavailable', () => {
  const warning = /swipe PedsHub Tools away/g;
  assert.equal(card('recording').match(warning), null);
  assert.equal(card('recording', { lostIfKilled: true }).match(warning)?.length, 1);
});
