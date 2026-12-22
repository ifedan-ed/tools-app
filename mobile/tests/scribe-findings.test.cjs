require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inferSystems, retainFindings, setAll, formatForAI, ROS_SYSTEMS, PE_SYSTEMS } = require('../src/lib/notekit/systems.ts');

test('updating the complaint preserves previously documented rows once and leaves new rows unmarked', () => {
  const prior = inferSystems('ear pain');
  const theNewList = inferSystems('abdominal pain');
  const entered = Object.freeze({ ears_status: 'abnormal', ears_note: 'left ear finding', general_status: 'notrev' });
  assert.equal(theNewList.pe.some(x => x.key === 'ears'), false);
  const a = retainFindings(theNewList.pe, prior.pe, entered);
  assert.deepEqual(a.slice(0, theNewList.pe.length), theNewList.pe);
  assert.equal(a.filter(x => x.key === 'ears').length, 1);
  assert.equal(a.filter(x => x.key === 'general').length, 1);
  assert.deepEqual(retainFindings(theNewList.pe, a, entered), a);
  assert.match(formatForAI(a, entered, 'Physical Examination'), /Ears: ABNORMAL — left ear finding/);
  assert.doesNotMatch(formatForAI(a, entered, 'Physical Examination'), /: NORMAL \[/);
});

test('bulk normal fills blank rows only and never converts findings or notes to negatives', () => {
  const data = Object.freeze({ constitutional_status: 'notrev', eyes_status: 'abnormal', eyes_note: 'redness', ent_note: 'kept on toggle' });
  const result = setAll(data, ROS_SYSTEMS, 'wnl');
  for (const [k,v] of Object.entries(data)) assert.equal(result[k], v);
  assert.ok(!result.ent_status);
  assert.equal(result.skin_status, 'wnl');
  assert.match(formatForAI(ROS_SYSTEMS, result, 'Review of Systems'), /Eyes: ABNORMAL — redness/);
  const cleared = setAll(result, ROS_SYSTEMS, '');
  assert.equal(cleared.eyes_note, '');
  assert.equal(cleared.eyes_status, '');
});

test('the physical exam request distinguishes an unexamined system from a symptom that was not reviewed', () => {
  assert.match(formatForAI(PE_SYSTEMS, { ears_status: 'notrev' }, 'Physical Examination'), /Ears: Not examined/);
  assert.match(formatForAI(ROS_SYSTEMS, { eyes_status: 'notrev' }, 'Review of Systems'), /Eyes: Not reviewed/);
});
