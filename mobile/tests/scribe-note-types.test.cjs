// The Scribe's note types are the website's (src/lib/noteTypes.ts): the
// eight tabs of public/index.html's sidebar, with their names, groups and
// order, read from the website's own markup; each tab's capture verb read
// from its component; Dictation HPI's and SOAP Note's sub-choices with the
// website's values and words; and the app's "Write the …" verbs.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('@react-native-async-storage/async-storage', { __esModule: true, default: { getItem: async () => null, setItem: async () => {} } });

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const notes = require('../src/lib/noteTypes.ts');

test('eight types, in the website sidebar\'s groups and order, with its names', () => {
  const html = read('public/index.html');
  const sidebar = html.slice(html.indexOf('<div class="sidebar-tabs">'), html.indexOf('Clinical Tools</span>'));
  const site = [];
  let group = '';
  for (const m of sidebar.matchAll(/sidebar-section-label">([^<]+)<|data-tab="([a-z]+)"[\s\S]*?<span>([^<]+)<\/span>/g)) {
    if (m[1]) group = m[1];
    else site.push([m[2], m[3], group]);
  }
  assert.equal(site.length, 8);
  assert.deepEqual(notes.NOTE_TYPES.map((t) => [t.id, t.name, t.group]), site);
  assert.deepEqual(notes.GROUPS, ['Encounters', 'Notes']);
});

test('each type\'s capture verb is the website\'s; Hospital Course and Chart Review start with New …', () => {
  const verbs = Object.fromEntries(notes.NOTE_TYPES.map((t) => [t.id, t.capture || t.newVerb]));
  assert.deepEqual(verbs, {
    encounter: 'Start Recording', dictation: 'Start Dictation', ed: 'Listen In', hospital: 'New Hospital Course',
    chart: 'New Chart Review', soap: 'Dictate', wellvisit: 'Listen In', sickvisit: 'Listen In',
  });
  // Read from the website's own buttons.
  assert.match(read('public/components/encounter.html'), /<span>Start Recording<\/span>/);
  assert.match(read('public/components/dictation.html'), /<span>Start Dictation<\/span>/);
  assert.match(read('public/components/soap.html'), /<span>Dictate<\/span>/);
  for (const c of ['sickvisit', 'ed-encounter']) assert.match(read(`public/components/${c}.html`), /<\/i> Listen In<\/button>/);
});

test('the sub-choices are the website\'s values, with its words read out', () => {
  const dictation = read('public/components/dictation.html');
  const soap = read('public/components/soap.html');
  const options = (html, id) => [...html.slice(html.indexOf(`id="${id}"`)).split('</select>')[0].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(notes.noteType('dictation').variants.map((v) => [v.id, v.full]), options(dictation, 'dict-output-type'));
  assert.deepEqual(notes.noteType('soap').variants.map((v) => [v.id, v.full]), options(soap, 'soap-type'));
  assert.deepEqual(notes.noteType('dictation').variants.map((v) => v.label), ['HPI', 'Full SOAP', 'Subjective', 'PICU']);
  assert.deepEqual(notes.noteType('soap').variants.map((v) => v.label), ['Full SOAP', 'Subjective', 'PICU']);
  for (const t of notes.NOTE_TYPES) if (t.id !== 'dictation' && t.id !== 'soap') assert.equal(t.variants, undefined, t.id);
  assert.equal(notes.variantOf('soap', 'nonsense'), 'full');
  assert.equal(notes.variantOf('encounter', 'full'), undefined);
});

test('the write verbs, kept as "Write the …"', () => {
  const verbs = [
    ['encounter', null], ['dictation', 'hpi'], ['dictation', 'soap-full'], ['dictation', 'soap-subjective'], ['dictation', 'soap-picu'],
    ['soap', 'full'], ['soap', 'subjective'], ['soap', 'picu'], ['sickvisit', null], ['wellvisit', null], ['hospital', null], ['chart', null],
  ].map(([t, v]) => notes.writeVerb(t, v));
  assert.deepEqual(verbs, [
    'Write the HPI', 'Write the HPI', 'Write the SOAP note', 'Write the subjective', 'Write the PICU note',
    'Write the SOAP note', 'Write the subjective', 'Write the PICU note', 'Write the sick visit note', 'Write the well visit note',
    'Write the hospital course', 'Write the chart review',
  ]);
  assert.equal(notes.writeVerb('ed', null, 1), 'Write the stage 1 note');
  assert.equal(notes.writeVerb('ed', null, 3), 'Write the stage 3 note');
});

test('Gender is the website\'s Male | Female, with Non-binary/Other on Sick Visit and ED, shown as Other', () => {
  for (const t of notes.NOTE_TYPES) {
    const expected = t.id === 'sickvisit' || t.id === 'ed' ? ['Male', 'Female', 'Non-binary/Other'] : ['Male', 'Female'];
    assert.deepEqual(t.genders, expected, t.id);
  }
  for (const c of ['sickvisit', 'ed-encounter']) assert.match(read(`public/components/${c}.html`), /<option>Non-binary\/Other<\/option>/);
  assert.deepEqual(notes.genderOptions(notes.GENDERS_OTHER)[2], ['Non-binary/Other', 'Other', 'Non-binary or other']);
});

test('the HPI\'s Setting gains the website\'s ED (Emergency Dept)', () => {
  const site = [...read('public/components/encounter.html').matchAll(/<option value="(outpatient|inpatient|ed)">([^<]+)<\/option>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(notes.SETTINGS.map(([v, , full]) => [v, full]), site);
  assert.deepEqual(notes.SETTINGS.map(([, label]) => label), ['Outpatient', 'Inpatient', 'ED']);
});

test('placeholders and titles are the website\'s', () => {
  assert.match(read('public/components/encounter.html'), new RegExp(notes.noteType('encounter').transcriptPlaceholder.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')));
  assert.match(read('public/components/soap.html'), /data-placeholder="Dictate or type encounter details..."/);
  assert.equal(notes.noteType('soap').transcriptPlaceholder, 'Dictate or type encounter details...');
  assert.equal(notes.noteType('sickvisit').labelPlaceholder, 'Patient label (e.g. John D, 5y fever)');
  assert.deepEqual(notes.NOTE_TYPES.map((t) => t.noteTitle), ['Generated HPI', 'Output', 'Stage 1 Note', 'Hospital Course', 'Chart Review', 'SOAP Note', 'Well Visit Note', 'Sick Visit Note']);
});

test('the recorder\'s module for each type is the website\'s (recordingModules.js), so a backup is labelled the same', () => {
  const table = read('public/js/recordingModules.js');
  for (const t of notes.NOTE_TYPES.filter((x) => x.kind)) assert.match(table, new RegExp(`\\b'?${t.module}'?: *\\{`), t.id);
});
