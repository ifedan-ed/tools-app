// The Scribe: the note is chosen before recording — the website's types,
// with its names — a recording (Chromium's fake microphone) comes back as a
// transcript on the note's page for review, and the note is written only when
// "Write the …" is tapped: each type to its endpoint, with the model, saved
// under the website's own type.
const { test, expect } = require('./fixtures');
const { chooseNote, scribeServer } = require('./scribe-helpers');

// Dictation HPI's "Generate as", each with its button and the request it makes.
const OUTPUTS = [
  ['Full SOAP Note', 'Write the SOAP note', 'full'],
  ['SOAP Subjective Only', 'Write the subjective', 'subjective'],
  ['PICU Daily Progress (by system)', 'Write the PICU note', 'picu'],
  ['HPI Only', 'Write the HPI', null],
];

test.beforeEach(async ({ api }) => {
  scribeServer(api, { transcript: '4 year old with 2 days of fever and ear pain, right TM bulging' });
  api.on('/generate-soap', ({ body }) => ({ success: true, soap: `${body.type} note` }));
  api.on('/generate-hpi', { success: true, hpi: 'HPI text' });
});

/** Scribe's capture button for a type, a second of recording, then Stop on the page. */
async function recordOne(page, type, verb) {
  await page.goto('/scribe');
  if (type) await chooseNote(page, type);
  await page.getByLabel(verb, { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.waitForTimeout(1000);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByLabel(/^(Transcript|Dictation|Input|Encounter Recording \/ Dictation|Stage 1 Recording \/ Dictation)$/)).toHaveValue(/TM bulging/);
}

for (const [output, button, type] of OUTPUTS) {
  test(`a dictation becomes ${output}`, async ({ page, api }) => {
    await recordOne(page, 'Dictation HPI', 'Start Dictation');
    // Transcript first: nothing written yet.
    expect(api.calls('/generate')).toHaveLength(0);
    await page.getByTestId('patient-info').getByLabel(output, { exact: true }).click();
    await expect(page.getByText('Setting', { exact: true })).toHaveCount(type ? 0 : 1);
    await page.getByLabel(button, { exact: true }).click();
    await expect(page.getByText('Output', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Copy note', { exact: true })).toBeVisible();
    if (type) {
      const sent = api.calls('/generate-soap')[0].body;
      expect(sent.type).toBe(type);
      expect(sent.transcript).toContain('TM bulging');
      expect(sent.model).toBe('litellm/a');
      expect(api.calls('/generate-hpi')).toHaveLength(0);
    } else {
      const sent = api.calls('/generate-hpi-dictation')[0].body;
      expect(sent.setting).toBe('outpatient');
      expect(sent.model).toBe('litellm/a');
    }
    await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.generated_note).length).toBeGreaterThan(0);
    const saved = api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.generated_note).at(-1).body;
    expect(saved.enc_type).toBe('dictation');
    expect(saved.partial_data.outputType).toBe(type ? `soap-${type}` : 'hpi');
    expect(saved.idempotency_key).toMatch(/^app-/);
  });
}

test('Back while recording keeps it going: the bar opens it again, and nothing is sent', async ({ page, api }) => {
  await page.goto('/scribe');
  await chooseNote(page, 'Dictation HPI');
  await page.getByLabel('Start Dictation', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.getByLabel('Back', { exact: true }).last().click();
  await expect(page.getByLabel('Open the recording')).toBeVisible();
  await page.waitForTimeout(500);
  expect(api.calls('/transcribe')).toHaveLength(0);
  await page.getByLabel('Open the recording').click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
});

// On a phone a swipe no longer loses the recording (src/lib/liveRecording.ts),
// so the card no longer warns against it, and says nothing new. The browser
// build records as it always did: nothing is noted while it records, and a
// reload — as a closed tab on the website — brings nothing back.
test('while recording the card says it keeps going and nothing about swiping; the browser keeps no note, and a reload brings nothing back', async ({ page, api }) => {
  await page.goto('/scribe');
  await chooseNote(page, 'Dictation HPI');
  await page.getByLabel('Start Dictation', { exact: true }).click();
  const card = page.getByTestId('recorder-card');
  await expect(card).toContainText('RECORDING');
  await expect(card).toContainText('Keeps recording if you leave this screen or lock the phone.');
  await expect(card).not.toContainText(/swipe/i);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => localStorage.getItem('pa:recording-live'))).toBeNull();

  await page.reload();
  await expect(page.getByTestId('recorder-card')).toBeVisible();
  await expect(page.getByTestId('recorder-card')).not.toContainText('RECORDING');
  await page.waitForTimeout(1000);
  await expect(page.getByText("Saved the earlier recording; it's being transcribed")).toHaveCount(0);
  expect(api.calls('/transcribe')).toHaveLength(0);
  expect(await page.evaluate(() => localStorage.getItem('pa:recording-live'))).toBeNull();

  // Recorded and stopped as usual: still nothing noted.
  await page.getByLabel('Start Dictation', { exact: true }).last().click();
  await expect(card).toContainText('RECORDING');
  await page.waitForTimeout(800);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByLabel(/^(Transcript|Dictation)$/)).toHaveValue(/TM bulging/);
  expect(await page.evaluate(() => localStorage.getItem('pa:recording-live'))).toBeNull();
});

test('Sick Visit: the transcript is there to review; the note needs the chief complaint and is written only when asked', async ({ page, api }) => {
  api.on('/sick-visit/note', ({ body }) => ({ success: true, note: `Sick visit for ${body.chiefComplaint}` }));
  await recordOne(page, 'Sick Visit', 'Listen In');
  // Sent under the website's module for a sick visit (recordingModules.js), as its server backup is labelled.
  expect(String(api.calls('/transcribe')[0].body)).toMatch(/name="module"\s+sick\s/);
  await expect(page.getByText('Chief Complaint (required)')).toBeVisible();
  await expect(page.getByLabel('Write the sick visit note', { exact: true })).toBeDisabled();
  await expect(page.getByText('Add the chief complaint first')).toBeVisible();
  expect(api.calls('/sick-visit/note')).toHaveLength(0);
  await page.getByLabel('Chief complaint', { exact: true }).fill('ear pain');
  await page.getByLabel('Non-binary or other', { exact: true }).click();
  await page.getByLabel('Write the sick visit note', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('Sick visit for ear pain');
  await expect(page.getByText('Sick Visit Note', { exact: true })).toBeVisible();
  const sent = api.calls('/sick-visit/note')[0].body;
  expect(sent.transcript).toContain('TM bulging');
  expect(sent.patientGender).toBe('Non-binary/Other');
  expect(sent.model).toBe('litellm/a');
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.generated_note).length).toBeGreaterThan(0);
  const saved = api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.generated_note).at(-1).body;
  expect(saved.enc_type).toBe('sickvisit');
  expect(saved.label).toMatch(/^Sick Visit · /);
});

test('SOAP Note: its sub-choice before recording, its Instructions and model sent, saved as "soap" with its type', async ({ page, api }) => {
  await page.goto('/scribe');
  // Two taps from the launcher to "SOAP Note · PICU".
  await chooseNote(page, 'SOAP Note', 'PICU Daily Progress (by system)');
  await page.getByLabel('Dictate', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.waitForTimeout(1000);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByLabel('Write the PICU note', { exact: true })).toBeVisible();
  await page.getByLabel('Instructions (optional)', { exact: true }).fill('Always include return precautions');
  await page.getByLabel('Model: Default (Model A)').click();
  await page.getByLabel('Model B', { exact: true }).click();
  await page.getByLabel('Write the PICU note', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('picu note');
  const sent = api.calls('/generate-soap')[0].body;
  expect(sent).toMatchObject({ type: 'picu', additionalInstructions: 'Always include return precautions', model: 'litellm/b' });
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.generated_note).length).toBeGreaterThan(0);
  const saved = api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.generated_note).at(-1).body;
  expect(saved.enc_type).toBe('soap');
  expect(saved.partial_data).toMatchObject({ type: 'picu', instructions: 'Always include return precautions' });
});

test('the wrong note chosen: Use transcript in another note opens it as an ED Encounter, saved as the ED tab\'s draft', async ({ page, api }) => {
  api.on('/ed-encounters/generate', { success: true, note: 'ED stage 1 note', dontMiss: [{ point: 'Intussusception' }], model: 'm' });
  await recordOne(page, 'SOAP Note', 'Dictate');
  await page.getByLabel('More', { exact: true }).click();
  await page.getByLabel('Use transcript in another note', { exact: true }).click();
  await page.getByTestId('note-type-ed').click();
  await expect(page.getByLabel('Stage 1 Recording / Dictation')).toHaveValue(/TM bulging/);
  await page.getByLabel('Chief complaint', { exact: true }).fill('abdominal pain');
  await page.getByLabel('Write the stage 1 note', { exact: true }).click();
  // ED's stages are cards of their own until Save & Done.
  await expect(page.getByLabel('Stage 1 note', { exact: true })).toHaveValue('ED stage 1 note');
  expect(api.calls('/ed-encounters/generate')[0].body).toMatchObject({ stage: 1, chiefComplaint: 'abdominal pain' });
  expect(api.calls('/generate-soap')).toHaveLength(0);
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.enc_type === 'ed' && c.body.generated_note).length).toBeGreaterThan(0);
  const saved = api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.enc_type === 'ed' && c.body.generated_note).at(-1).body;
  expect(saved).toMatchObject({ enc_type: 'ed', status: 'draft', partial_data: { finalized: false } });
  expect(saved.partial_data.stages[0].note).toBe('ED stage 1 note');
});
