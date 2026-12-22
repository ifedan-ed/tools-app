// Only ever one recording (src/lib/mic.ts). The owner's report: "when I
// click record somewhere else it overwrites the old one while ongoing". A
// new recording — Scribe's Record for any note, a form's Listen in, a
// Dictate button — stops the one going and saves it as its own Stop would,
// says so, then starts. The Assistant's mic and Read aloud never cut a
// recording that is going: they say why, and go once it is paused.
// Chromium's fake microphone; each of the app's recorders is one
// MediaRecorder here, counted so "never two at once" can be checked.
const { test, expect } = require('./fixtures');
const { chooseNote } = require('./scribe-helpers');

test.beforeEach(async ({ context, api }) => {
  await context.addInitScript(() => {
    const Real = window.MediaRecorder;
    const made = [];
    window.MediaRecorder = class extends Real { constructor(...args) { super(...args); made.push(this); } };
    window.__recording = () => made.filter((r) => r.state === 'recording').length;
  });
  api.on('/transcribe', { text: 'mother reports two days of fever', backupId: 7 });
});

const recording = (page) => page.evaluate(() => window.__recording());
const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('pa:recordings') || '[]').map((r) => ({ kind: r.kind, noteType: r.noteType })));
// The Scribe notes on the phone: a stopped recording's words land in the note it was made for.
// Each Scribe draft is its own item, "pa:scribeDraft:<id>" (lib/scribe/drafts.ts), in the order made.
const notes = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pa:scribeDraft:'))
  .map((k) => JSON.parse(localStorage.getItem(k))).sort((a, b) => a.createdAt - b.createdAt).map((d) => ({ type: d.type, transcript: d.transcript })));
const SAVED = 'Saved the earlier recording; it\'s being transcribed';
const WAIT = 'Finish or pause the recording first';

// Each type's capture button on Scribe, by the website's verb.
const CAPTURE = { 'Encounter HPI': 'Start Recording', 'Sick Visit': 'Listen In' };

/** Scribe's capture button for the note chosen, then back: the bar keeps it going. */
async function startVisit(page, note) {
  await page.goto('/scribe');
  if (note) await chooseNote(page, note);
  await page.getByLabel(CAPTURE[note || 'Encounter HPI'], { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.waitForTimeout(1200);
  await page.getByLabel('Back', { exact: true }).last().click();
  await expect(page.getByLabel('Open the recording')).toBeVisible();
  expect(await recording(page)).toBe(1);
}

test('Listen In on another note\'s page while a visit records: the visit is saved and sent with its note, then Listen In records alone', async ({ page, api }) => {
  await startVisit(page);
  // A Sick Visit opened by Paste or type, and its own Listen In: still offered while the visit records.
  await chooseNote(page, 'Sick Visit');
  await page.getByLabel('Paste or type', { exact: true }).click();
  await page.getByLabel('Listen In', { exact: true }).last().click();
  await expect(page.getByText(SAVED, { exact: true })).toBeVisible();
  // The visit stopped and saved as its own Stop would: sent under its own module, its words in its own note.
  await expect.poll(() => api.calls('/transcribe').length).toBe(1);
  expect(String(api.calls('/transcribe')[0].body)).toMatch(/name="module"\s+encounter\s/);
  await expect.poll(() => notes(page)).toEqual([
    { type: 'encounter', transcript: 'mother reports two days of fever' }, { type: 'sickvisit', transcript: '' },
  ]);
  // Listen In is the one recording now.
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  expect(await recording(page)).toBe(1);
  await page.waitForTimeout(800);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByLabel('Encounter Recording / Dictation')).toHaveValue('mother reports two days of fever');
  expect(String(api.calls('/transcribe')[1].body)).toMatch(/name="module"\s+sick\s/);
  expect(await recording(page)).toBe(0);
});

test('Dictate on the hospital course while a visit records: the visit is saved first', async ({ page }) => {
  await startVisit(page);
  await chooseNote(page, 'Hospital Course');
  await page.getByLabel('New Hospital Course', { exact: true }).click();
  await page.getByLabel('Dictate', { exact: true }).first().click();
  await expect(page.getByText(SAVED, { exact: true })).toBeVisible();
  await expect.poll(() => notes(page)).toEqual([{ type: 'encounter', transcript: 'mother reports two days of fever' }, { type: 'hospital', transcript: '' }]);
  await expect(page.getByLabel('Stop', { exact: true })).toBeVisible();
  expect(await recording(page)).toBe(1);
});

test('a capture button on Scribe for another note while one is going: the first is saved with its note, the new one starts', async ({ page }) => {
  await startVisit(page);
  // The launcher is never disabled while a recording runs: a start saves the one going first.
  await chooseNote(page, 'Sick Visit');
  await page.getByLabel('Listen In', { exact: true }).click();
  await expect(page.getByText(SAVED, { exact: true })).toBeVisible();
  // The new one's page, recording.
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await expect(page.getByText('Sick Visit', { exact: true }).last()).toBeVisible();
  await expect.poll(() => notes(page)).toEqual([{ type: 'encounter', transcript: 'mother reports two days of fever' }, { type: 'sickvisit', transcript: '' }]);
  expect(await recording(page)).toBe(1);
  // The new one, stopped, lands in its own note.
  await page.waitForTimeout(800);
  await page.getByLabel('Stop and transcribe').last().click();
  await expect.poll(() => notes(page)).toEqual([{ type: 'encounter', transcript: 'mother reports two days of fever' }, { type: 'sickvisit', transcript: 'mother reports two days of fever' }]);
});

test('the Assistant\'s mic and Read aloud wait while a visit records; paused, a question goes and the visit goes on after', async ({ page, api }) => {
  api.on('/user/features', { features: { read_aloud: true } });
  api.on('/sick-visit/note', { success: true, note: 'Sick visit note' });
  api.on('/suggest-codes', { success: true, icd10: [], cpt: [] });
  api.on('/dont-miss', { success: true, points: [] });
  await startVisit(page);
  // Read aloud on a written note: refused, nothing fetched, the visit untouched.
  // A Sick Visit typed on Scribe (the visit going on), written.
  await chooseNote(page, 'Sick Visit');
  await page.getByLabel('Paste or type', { exact: true }).click();
  await page.getByLabel('Encounter Recording / Dictation').fill('Fever for two days.');
  await page.getByLabel('Chief complaint', { exact: true }).fill('fever');
  await page.getByLabel('Done editing', { exact: true }).click();
  await page.getByLabel('Write the sick visit note', { exact: true }).click();
  await page.getByLabel('Read', { exact: true }).click();
  await expect(page.getByText(WAIT, { exact: true })).toBeVisible();
  expect(api.calls('/text-to-speech')).toHaveLength(0);
  await expect(page.getByLabel('Open the recording')).toContainText('Recording ·');
  // The Assistant's mic: refused the same way.
  await page.getByLabel('Back', { exact: true }).last().click();
  await page.getByText('Assistant', { exact: true }).last().click();
  await page.getByLabel('Speak a question').click();
  await expect(page.getByText(WAIT, { exact: true }).last()).toBeVisible();
  await expect(page.getByLabel('Done speaking')).toHaveCount(0);
  expect(await recording(page)).toBe(1);
  // Paused, the question goes; the visit then goes on, still the same one.
  await page.getByLabel('Pause', { exact: true }).click();
  await expect(page.getByLabel('Open the recording')).toContainText('Paused');
  await page.getByLabel('Speak a question').click();
  await expect(page.getByLabel('Done speaking')).toBeVisible();
  expect(await recording(page)).toBe(1);
  await page.waitForTimeout(800);
  await page.getByLabel('Done speaking').click();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('mother reports two days of fever');
  await page.getByLabel('Resume', { exact: true }).click();
  await expect(page.getByLabel('Open the recording')).toContainText('Recording ·');
  expect(await recording(page)).toBe(1);
  expect(await kept(page)).toEqual([]);
});

test('a link to the Record screen from outside the app never turns the microphone on, nor ends the recording going', async ({ page }) => {
  // pedai://record?…&start=1 from another app, a web page or a QR code; on
  // the web, the same path. /record only ever opens a page.
  const link = '/record?kind=encounter&note=sickvisit&start=1';
  await page.goto(link);
  await expect(page).toHaveURL(/\/scribe$/);
  await page.waitForTimeout(800);
  expect(await recording(page)).toBe(0);
  expect(await notes(page)).toEqual([]);
  // With a visit going, the same link opened in the app shows that visit's page.
  await startVisit(page);
  await page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')); }, link);
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await expect(page.getByLabel('Stop and transcribe').last()).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.getByText(SAVED, { exact: true })).toHaveCount(0);
  expect(await kept(page)).toEqual([]);
  expect(await notes(page)).toEqual([{ type: 'encounter', transcript: '' }]);
  expect(await recording(page)).toBe(1);
});
