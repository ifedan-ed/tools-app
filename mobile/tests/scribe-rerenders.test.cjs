// Re-rendering only what changed: the recorder ticks four times a second, but
// lists and chips read its time to the second, and screens that only need
// where it stands read a snapshot that changes with its phase. One note's
// page changes only with that note: an edit replaces only the draft edited.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, getAllKeys: async () => [] },
});
const recorder = require('../src/lib/recorder.ts');
const drafts = require('../src/lib/scribe/drafts.ts');

test('the recorder\'s ticks: to the second for lists, by phase for pages', () => {
  recorder.pushRecorderState({ phase: 'recording', draftId: 'd1', durationMs: 1000, level: 0.2 });
  const s1 = recorder.getBySecond();
  const p1 = recorder.getByPhase();
  recorder.pushRecorderState({ durationMs: 1250, level: 0.6 });
  recorder.pushRecorderState({ durationMs: 1500, level: 0.1 });
  assert.equal(recorder.getBySecond(), s1, 'the same second: the same snapshot');
  assert.equal(recorder.getByPhase(), p1);
  recorder.pushRecorderState({ durationMs: 2100, level: 0.3 });
  assert.notEqual(recorder.getBySecond(), s1);
  assert.equal(recorder.getBySecond().durationMs, 2000);
  assert.equal(recorder.getByPhase(), p1, 'time alone never changes the phase snapshot');
  recorder.pushRecorderState({ phase: 'paused' });
  assert.notEqual(recorder.getByPhase(), p1);
  assert.equal(recorder.getByPhase().phase, 'paused');
  recorder.resetRecorderState();
});

test('an edit to one draft leaves the others as they were (their pages don\'t re-render)', () => {
  const a = drafts.newDraft('encounter');
  const b = drafts.newDraft('soap');
  const before = drafts.getDraft(b.id);
  drafts.updateDraft(a.id, { transcript: 'typed' }, { edit: true });
  assert.equal(drafts.getDraft(b.id), before);
  assert.notEqual(drafts.getDraft(a.id).transcript, '');
});
