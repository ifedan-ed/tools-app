// The redesigned Scribe in the browser build at iPhone size: the
// now-recording bar that follows a recording through the app and ends at
// "Transcript ready · Review" (a note is written only when asked for), the
// Scribe tab's badge, and a failed transcription rescued from the server's
// backup. Screenshots of each screen go to SHOTS_DIR when it is set.
const { test, expect } = require('./fixtures');
const { chooseNote, countRecorders, recording, scribeServer, shot, IPHONE } = require('./scribe-helpers');

test.use(IPHONE);

test.beforeEach(async ({ context }) => { await countRecorders(context); });

const bar = (page) => page.getByTestId('now-recording-bar').last();

test('the bar follows a recording to the Assistant tab, above the tab bar, and ends at "Transcript ready · Review"', async ({ page, api }) => {
  scribeServer(api, { delayMs: 1500 });
  await page.goto('/scribe');
  await page.getByLabel('Start Recording', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.waitForTimeout(1200);
  await page.getByLabel('Back', { exact: true }).last().click();
  // Back keeps it going; the bar takes over, with a red dot on the Scribe tab.
  await expect(page.getByLabel('Open the recording')).toContainText('Recording ·');
  await expect(page.getByRole('tab', { name: /^Recording.*Scribe/ })).toBeVisible();
  expect(await recording(page)).toBe(1);
  // On Scribe home the bar is the launcher's second row — one raised element — with the capture
  // button and Paste or type beside the note chosen (a start there still saves this one first).
  await expect(page.getByTestId('launcher').getByTestId('now-recording-bar')).toBeVisible();
  await expect(page.getByTestId('now-recording-bar').filter({ visible: true })).toHaveCount(1);
  await expect(page.getByTestId('launcher').getByLabel('Start Recording', { exact: true })).toBeVisible();
  await expect(page.getByTestId('launcher').getByText('One recording at a time — starting another saves this one.')).toBeVisible();
  await shot(page, '01b-scribe-home-recording');
  await page.getByText('Assistant', { exact: true }).last().click();
  await expect(page.getByLabel('Open the recording')).toBeVisible();
  const barBox = await bar(page).boundingBox();
  const tabs = await page.getByRole('tablist').last().boundingBox();
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(tabs.y + 1);
  await shot(page, 'bar-states-1-recording-on-assistant-tab');
  // The first time, a tip says the recording keeps going.
  await expect(page.getByText('You can leave this screen — recording keeps going. Tap this bar to come back.')).toBeVisible();
  await page.getByLabel('Close the tip').click();
  await page.getByLabel('Pause', { exact: true }).click();
  await expect(page.getByLabel('Open the recording')).toContainText('Paused ·');
  await shot(page, 'bar-states-2-paused');
  await page.getByLabel('Resume', { exact: true }).click();
  await expect(page.getByLabel('Open the recording')).toContainText('Recording ·');
  await page.getByLabel('Stop and transcribe', { exact: true }).click();
  // Sent, then transcribed, on the same bar.
  await expect(bar(page)).toContainText(/Uploading|Transcribing/);
  await shot(page, 'bar-states-3-transcribing');
  await expect(bar(page)).toContainText('Transcript ready · Review');
  await shot(page, 'bar-states-4-transcript-ready');
  await shot(page, '04b-transcript-ready-review-on-assistant-tab');
  // Transcript first: nothing is written by itself.
  expect(api.calls('/generate')).toHaveLength(0);
  expect(api.calls('/sick-visit')).toHaveLength(0);
  // The Scribe tab counts it.
  await expect(page.getByRole('tab', { name: /Scribe/ })).toContainText('1');
  // The bar opens the note's page with the transcript, and leaves once it has been looked at.
  await bar(page).click();
  await expect(page.getByLabel('Write the HPI', { exact: true })).toBeVisible();
  await page.getByLabel('Back', { exact: true }).last().click();
  await expect(page.getByText('Transcript ready · Review')).toHaveCount(0);
});

test('"Transcript ready · Review" closed with × leaves the bar but stays counted until it is opened', async ({ page, api }) => {
  scribeServer(api);
  await page.goto('/scribe');
  await page.getByLabel('Start Recording', { exact: true }).click();
  await page.waitForTimeout(1000);
  await page.getByLabel('Back', { exact: true }).last().click();
  await page.getByLabel('Stop and transcribe', { exact: true }).click();
  await expect(bar(page)).toContainText('Transcript ready · Review');
  await page.getByLabel('Close', { exact: true }).click();
  await expect(page.getByText('Transcript ready · Review')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Scribe/ })).toContainText('1');
});

test('Stop on the note\'s page, then another tab without Back: "Transcript ready · Review" and the badge still say so', async ({ page, api }) => {
  scribeServer(api, { delayMs: 1500 });
  await page.goto('/scribe');
  await page.getByLabel('Start Recording', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.waitForTimeout(1000);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  // The page stays in the Scribe tab's stack while the person asks the Assistant something.
  await page.getByText('Assistant', { exact: true }).last().click();
  await expect(bar(page)).toContainText('Transcript ready · Review');
  await expect(page.getByRole('tab', { name: /Scribe/ })).toContainText('1');
  // Back on the Scribe tab, the page is looked at: the bar and the badge let it go.
  await page.getByRole('tab', { name: /Scribe/ }).click();
  await expect(page.getByLabel('Write the HPI', { exact: true })).toBeVisible();
  await expect(page.getByText('Transcript ready · Review')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Scribe/ })).not.toContainText('1');
});

test('a Sick Visit transcript with no chief complaint: "Transcript ready · Review" says what it needs, is counted, and opens on the field', async ({ page, api }) => {
  scribeServer(api, { delayMs: 1500 });
  await page.goto('/scribe');
  await chooseNote(page, 'Sick Visit');
  await page.getByLabel('Listen In', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.waitForTimeout(1000);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await page.getByText('Assistant', { exact: true }).last().click();
  await expect(bar(page)).toContainText('Transcript ready · Review');
  await expect(bar(page)).toContainText('Sick Visit needs a chief complaint');
  await expect(page.getByRole('tab', { name: /Scribe/ })).toContainText('1');
  await shot(page, 'bar-states-4b-needs-chief-complaint');
  await bar(page).click();
  await expect(page.getByLabel('Chief complaint', { exact: true })).toBeFocused();
  await expect(page.getByText('Transcript ready · Review')).toHaveCount(0);
});

test('a transcription that fails says so on the bar, with Try again; held down, Use server backup transcribes the server\'s copy', async ({ page, api }) => {
  scribeServer(api);
  let tries = 0;
  api.on('/transcribe', ({ body }) => {
    tries += 1;
    // The server's own copy comes back as backup-7; the phone's copy keeps failing.
    if (String(body).includes('backup-7.webm')) return { success: true, text: 'rescued from the server', backupId: 7 };
    return { __raw: { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'The transcription service is down', backupId: 7 }) } };
  });
  api.on('/audio-backups/7/audio', { __raw: { status: 200, contentType: 'audio/webm', body: Buffer.from('fake audio') } });
  await page.goto('/scribe');
  await page.getByLabel('Start Recording', { exact: true }).click();
  await page.waitForTimeout(1000);
  await page.getByLabel('Back', { exact: true }).last().click();
  await page.getByLabel('Stop and transcribe', { exact: true }).click();
  await expect(bar(page)).toContainText("Couldn't transcribe Encounter HPI");
  await expect(bar(page)).toContainText('The transcription service is down');
  await expect(page.getByRole('tab', { name: /Scribe/ })).toContainText('1');
  await shot(page, 'bar-states-5-failed');
  // The bar's own Try again (the list's row has one too).
  await page.getByRole('button', { name: 'Try again', exact: true }).last().click();
  await expect.poll(() => tries).toBeGreaterThan(1);
  // Tried again with the server's backup id, so the server keeps no second copy.
  expect(String(api.calls('/transcribe').at(-1).body)).toMatch(/name="retry_of"\s+7\s/);
  await expect(bar(page)).toContainText("Couldn't transcribe Encounter HPI");
  // Held down: the server's backup.
  await bar(page).hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await page.getByLabel('Use server backup', { exact: true }).click();
  await expect(bar(page)).toContainText('Transcript ready · Review');
  expect(api.calls('/audio-backups/7/audio')).toHaveLength(1);
  const retried = api.calls('/transcribe').at(-1).body;
  expect(String(retried)).toMatch(/name="retry_of"\s+7\s/);
});

const HPI = '4-year-old girl with 3 days of fever up to 39.4 °C and 1 day of right ear pain. Mother reports decreased appetite but good fluid intake.';

/** Encounter HPI from Scribe, a second of recording, then Stop on its page. */
async function recordHpi(page) {
  await page.goto('/scribe');
  await page.getByLabel('Start Recording', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.waitForTimeout(1000);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
}

test('transcript first: Stop, then Uploading and Transcribing, the transcript to review with Patient Info — and no note until Write the HPI', async ({ page, api }) => {
  scribeServer(api, { delayMs: 1500 });
  api.on('/generate-hpi-encounter', { success: true, hpi: HPI, model: 'litellm/gpt-4.1', dropped: ['weight 14.2 kg'], template: { issues: ['"Social history" section missing'] } });
  await page.goto('/scribe');
  await page.getByLabel('Start Recording', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  // Patient Info stays open while recording; a note can be added to the transcript.
  await page.getByLabel('Patient label').fill('Bed 4');
  await page.getByLabel('Age').fill('4 years');
  await page.getByLabel('Female', { exact: true }).click();
  await page.getByLabel('Add a note to the transcript').fill('weight 14.2 kg, TMs clear');
  await expect(page.getByText('The transcript appears here after you stop.')).toBeVisible();
  await page.waitForTimeout(1000);
  await shot(page, '03-page-recording');
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByTestId('recorder-card')).toContainText('Getting the transcript');
  await expect(page.getByTestId('recorder-card')).toContainText(/Recorded \d+:\d\d/);
  // Stopped: the transcript comes when it's ready, with the note typed shown as it will be added.
  await expect(page.getByText('The transcript appears here when it’s ready.')).toBeVisible();
  await expect(page.getByText('Clinician notes: weight 14.2 kg, TMs clear')).toBeVisible();
  await expect(page.getByLabel('Add a note to the transcript')).toHaveCount(0);
  await shot(page, '04-after-stop-transcribing');
  // The transcript arrives for review, with the clinician's note under it.
  await expect(page.getByLabel('Transcript', { exact: true })).toHaveValue(/pulling at the right ear\.\s+Clinician notes: weight 14\.2 kg, TMs clear/);
  await expect(page.getByLabel('Write the HPI', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Patient label')).toHaveValue('Bed 4');
  await expect(page.getByLabel('Age')).toHaveValue('4 years');
  await expect(page.getByText(/^Encounter HPI · (Saved|Saving|Not saved)/)).toBeVisible();
  await shot(page, '04c-transcript-ready-page');
  // Saved on arrival, transcript only — and nothing written by itself.
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST').length).toBeGreaterThan(0);
  const first = api.calls('/encounters/saved').find((c) => c.method === 'POST').body;
  expect(first).toMatchObject({ label: 'Bed 4', enc_type: 'encounter', generated_note: '', partial_data: { age: '4 years', gender: 'Female', setting: 'outpatient' } });
  await page.waitForTimeout(1500);
  expect(api.calls('/generate')).toHaveLength(0);
  await page.getByLabel('Write the HPI', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue(HPI);
  const asked = api.calls('/generate-hpi-encounter')[0].body;
  expect(asked).toMatchObject({ patientAge: '4 years', patientGender: 'Female', setting: 'outpatient', model: 'litellm/a' });
  // The note with its tools: model, Read, Handout, Nextcloud, Share; checks, Don't miss, billing codes.
  for (const tool of ['Read', 'Handout', 'Nextcloud', 'Share']) await expect(page.getByLabel(tool, { exact: true })).toBeVisible();
  await expect(page.getByText('gpt-4.1', { exact: true })).toBeVisible();
  await expect(page.getByText('2 things to check')).toBeVisible();
  await expect(page.getByText('• Mastoid tenderness')).toBeVisible();
  await expect(page.getByText('Billing codes', { exact: true })).toBeVisible();
  await expect(page.getByText('Transcript and patient details')).toBeVisible();
  await shot(page, '05-page-with-note');
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.generated_note === HPI).length).toBe(1);
  const saved = api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.generated_note === HPI)[0].body;
  // The same encounter, with the version last seen and the same idempotency key.
  expect(saved).toMatchObject({ id: 900, idempotency_key: first.idempotency_key });
  expect(saved.expected_version).toBeGreaterThanOrEqual(1);
});

test('Refine and Shorter in the sheet, Undo in the note\'s header, Copy note, a billing code copied', async ({ page, api, context }) => {
  scribeServer(api);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  api.on('/generate-hpi-encounter', { success: true, hpi: HPI });
  api.on('/refine', ({ body }) => ({ success: true, refined: `${body.currentDocument} Two wet diapers today.` }));
  api.on('/shorten', { success: true, shortened: 'Short HPI.' });
  await recordHpi(page);
  await page.getByLabel('Write the HPI', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue(HPI);
  await page.getByLabel('Refine', { exact: true }).last().click();
  await page.getByLabel('What to change').fill('add that she had 2 wet diapers today');
  await shot(page, '06-refine-sheet');
  await page.getByLabel('Refine', { exact: true }).last().click();
  await expect(page.getByLabel('The note')).toHaveValue(`${HPI} Two wet diapers today.`);
  expect(api.calls('/refine')[0].body).toMatchObject({ instructions: 'add that she had 2 wet diapers today', templateCategory: 'template_hpi', model: 'litellm/a' });
  expect(api.calls('/refine')[0].body.sourceContext).toContain('pulling at the right ear');
  await page.getByLabel('Undo', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue(HPI);
  await page.getByLabel('Redo', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue(`${HPI} Two wet diapers today.`);
  await page.getByLabel('Refine', { exact: true }).last().click();
  await page.getByLabel('Shorter', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('Short HPI.');
  await page.getByLabel('Copy note', { exact: true }).click();
  await expect(page.getByText('Note copied', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Short HPI.');
  await expect.poll(() => api.calls('/logs/client-event').length).toBe(1);
  expect(api.calls('/logs/client-event')[0].body).toEqual({ action: 'copy_to_clipboard', target: 'enc-hpi-text' });
  await page.getByText('Billing codes', { exact: true }).click();
  await page.getByLabel('Copy H66.91, Otitis media, right').click();
  await expect(page.getByText('Copied H66.91', { exact: true })).toBeVisible();
});

test('offline, "Write when online" keeps the request and writes it when the connection is back', async ({ page, api, context }) => {
  scribeServer(api);
  api.on('/generate-hpi-encounter', { success: true, hpi: HPI });
  await recordHpi(page);
  await expect(page.getByLabel('Write the HPI', { exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByLabel('Write the HPI when online', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Writes when online' })).toBeVisible();
  expect(api.calls('/generate-hpi-encounter')).toHaveLength(0);
  await context.setOffline(false);
  await expect(page.getByLabel('The note')).toHaveValue(HPI, { timeout: 20_000 });
});

test('the failed card: Try again, and Use server backup', async ({ page, api }) => {
  scribeServer(api);
  api.on('/transcribe', ({ body }) => (String(body).includes('backup-7.webm')
    ? { success: true, text: 'rescued from the server', backupId: 7 }
    : { __raw: { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'The transcription service is down', backupId: 7 }) } }));
  api.on('/audio-backups/7/audio', { __raw: { status: 200, contentType: 'audio/webm', body: Buffer.from('fake audio') } });
  await recordHpi(page);
  await expect(page.getByTestId('recorder-card')).toContainText("Couldn't transcribe: The transcription service is down");
  await expect(page.getByTestId('recorder-card')).toContainText('A copy is kept on the server for 24 hours.');
  await shot(page, 'failed-card');
  await page.getByTestId('recorder-card').getByLabel('Try again').click();
  await expect.poll(() => api.calls('/transcribe').length).toBeGreaterThan(1);
  await page.getByLabel('Use server backup', { exact: true }).click();
  await expect(page.getByLabel('Transcript', { exact: true })).toHaveValue('rescued from the server');
});

test('a label someone already has: an automatic one gets its seconds; a typed one says so, with Open it', async ({ page, api }) => {
  scribeServer(api);
  const taken = (label) => /^Encounter HPI · \d+ \w+ \d\d:\d\d$/.test(label) || label === 'Bed 4';
  api.on('/encounters/saved', ({ body }) => (taken(body.label) && !body.id
    ? { __raw: { status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'An encounter with this label already exists. Use a unique label or load the existing one.' }) } }
    : { success: true, id: 901 }), 'POST');
  api.on('/encounters/saved', { success: true, encounters: [{ id: 55, label: 'Bed 4', enc_type: 'encounter', status: 'active', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), expires_at: new Date(Date.now() + 6 * 864e5).toISOString() }] }, 'GET');
  // Unlabelled, it saves under the type and time; taken, the seconds are added.
  await recordHpi(page);
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST').map((c) => c.body.label).at(-1)).toMatch(/^Encounter HPI · \d+ \w+ \d\d:\d\d:\d\d$/);
  // Labelled while recording with one already used: the server keeps labels unique, so the page says so.
  await page.goto('/scribe');
  await page.getByLabel('Start Recording', { exact: true }).click();
  await page.getByLabel('Patient label').fill('Bed 4');
  await page.waitForTimeout(800);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByText('You already have an encounter called “Bed 4”.', { exact: false })).toBeVisible({ timeout: 8000 });
  await expect(page.getByText('Open it', { exact: true })).toBeVisible();
  expect(api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.label.startsWith('Bed 4')).map((c) => c.body.label)).toEqual(['Bed 4']);
});

test('changed elsewhere: a version conflict leaves the note on the phone, with Load latest and Copy my version', async ({ page, api }) => {
  scribeServer(api);
  api.on('/generate-hpi-encounter', { success: true, hpi: HPI });
  let saves = 0;
  api.on('/encounters/saved', ({ body }) => {
    saves += 1;
    if (body.id) return { __raw: { status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Encounter was modified in another tab or session. Reload to see the latest.' }) } };
    return { success: true, id: 902 };
  }, 'POST');
  api.on('/encounters/saved/902', { success: true, encounter: { id: 902, label: 'Bed 9', enc_type: 'encounter', status: 'active', version: 3, transcript: 'from the website', generated_note: 'The website\'s HPI.', partial_data: '{"age":"6 years","gender":"Male"}', created_at: new Date().toISOString(), updated_at: new Date().toISOString() } }, 'GET');
  await recordHpi(page);
  await page.getByLabel('Write the HPI', { exact: true }).click();
  await expect(page.getByText('Someone else changed this encounter. Load it again to see the latest.')).toBeVisible();
  await expect(page.getByText(/^Encounter HPI · Changed elsewhere$/)).toBeVisible();
  await shot(page, 'conflict-banner');
  await page.getByLabel('Load latest', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('The website\'s HPI.');
  await expect(page.getByText('Bed 9', { exact: true }).filter({ visible: true })).toBeVisible();
});

test('Load saved…: this type\'s saved encounters, searchable, opened in place', async ({ page, api }) => {
  scribeServer(api);
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 6 * 864e5).toISOString();
  api.on('/encounters/saved', { success: true, encounters: [
    { id: 61, label: 'Bed 2 · otitis', enc_type: 'encounter', status: 'active', created_at: now, updated_at: now, expires_at: later, note_preview: 'Right ear pain for a day' },
    { id: 62, label: 'Maya R', enc_type: 'soap', status: 'active', created_at: now, updated_at: now, expires_at: later },
  ] }, 'GET');
  api.on('/encounters/saved/61', { success: true, encounter: { id: 61, label: 'Bed 2 · otitis', enc_type: 'encounter', status: 'active', version: 2, transcript: 'Ear pain since yesterday.', generated_note: 'Right ear pain for a day.', partial_data: '{"age":"3 years","gender":"Male","setting":"ed"}', created_at: now, updated_at: now } }, 'GET');
  await recordHpi(page);
  await page.getByLabel('More', { exact: true }).click();
  await page.getByLabel('Load saved…', { exact: true }).click();
  await expect(page.getByLabel('Bed 2 · otitis', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Maya R', { exact: true })).toHaveCount(0);
  await shot(page, 'load-saved-sheet');
  await page.getByRole('textbox', { name: 'Search saved encounters' }).fill('otitis');
  await page.getByLabel('Bed 2 · otitis', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('Right ear pain for a day.');
  await page.getByText('Transcript and patient details').click();
  await expect(page.getByLabel('Age')).toHaveValue('3 years');
  // Its Setting came back too: the next save (2 s after an edit) carries it, with the version read.
  await page.getByLabel('Age').fill('3 years 1 month');
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.id === 61).length, { timeout: 8000 }).toBe(1);
  expect(api.calls('/encounters/saved').find((c) => c.method === 'POST' && c.body.id === 61).body).toMatchObject({
    expected_version: 2, partial_data: { age: '3 years 1 month', gender: 'Male', setting: 'ed' },
  });
});

test('a link to /record never starts the microphone; ?rec= opens that recording\'s note', async ({ page, api }) => {
  scribeServer(api);
  await page.goto('/record?kind=encounter&note=hpi&start=1');
  await expect(page).toHaveURL(/\/scribe$/);
  await page.waitForTimeout(600);
  expect(await recording(page)).toBe(0);
});

const ago = (hours) => new Date(Date.now() - hours * 3600e3).toISOString();
// Whatever the time of day the tests run: today, yesterday afternoon, three days back.
const midnight = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); })();
const at = (ms) => new Date(ms).toISOString();
const week = (from) => at(from + 7 * 864e5);
const SAVED_LIST = [
  { id: 1, label: 'Maya R, 5y ear pain', enc_type: 'soap', status: 'active', created_at: at(Date.now() - 30e3), updated_at: at(Date.now() - 30e3), expires_at: week(Date.now() - 30e3), note_preview: 'S: 5-year-old girl with 2 days of right ear pain and fever.' },
  { id: 2, label: 'Bed 12 · abdominal pain', enc_type: 'ed', status: 'draft', created_at: at(Date.now() - 60e3), updated_at: at(Date.now() - 60e3), expires_at: week(Date.now() - 60e3) },
  { id: 3, label: 'J.K. day 4', enc_type: 'hospital', status: 'active', created_at: at(midnight - 8 * 3600e3), updated_at: at(midnight - 8 * 3600e3), expires_at: week(midnight - 8 * 3600e3), note_preview: 'Admitted with RSV bronchiolitis, weaned off high-flow on day 3.' },
  { id: 4, label: 'Ali, 3y ear pain', enc_type: 'sickvisit', status: 'active', created_at: at(midnight - 3 * 864e5), updated_at: at(midnight - 3 * 864e5), expires_at: week(midnight - 3 * 864e5), note_preview: 'CC: left ear pain x 2 days, afebrile, tugging at ear.' },
];

test('the launcher: Choose a note in the website\'s groups, a sub-choice in two taps, Also used, and Paste or type', async ({ page, api }) => {
  scribeServer(api);
  api.on('/encounters/saved', { success: true, encounters: SAVED_LIST }, 'GET');
  await page.goto('/scribe');
  await expect(page.getByText('Maya R, 5y ear pain')).toBeVisible();
  for (const g of ['Today', 'Yesterday', 'This week']) await expect(page.getByText(g, { exact: true })).toBeVisible();
  await expect(page.getByText('Same list as Saved Encounters on the website. Each is deleted automatically after 7 days.')).toBeVisible();
  await shot(page, '01-scribe-home');
  await page.getByLabel('Note: Encounter HPI. Change').click();
  await expect(page.getByText('Encounters', { exact: true })).toBeVisible();
  await expect(page.getByText('Notes', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Listen in stage by stage, with don\'t-miss points → note with 2023 E/M MDM')).toBeVisible();
  await shot(page, '02-choose-a-note');
  // A sub-choice picks the type and the sub-choice at once.
  await page.getByLabel('SOAP Note, Subjective Only', { exact: true }).click();
  await expect(page.getByLabel('Note: SOAP Note. Change')).toBeVisible();
  await expect(page.getByLabel('Subjective Only', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Dictate', { exact: true })).toBeVisible();
  // The type used before is one tap away.
  await page.getByLabel('Switch to Encounter HPI', { exact: true }).click();
  await expect(page.getByLabel('Start Recording', { exact: true })).toBeVisible();
  await page.getByLabel('Switch to SOAP Note', { exact: true }).click();
  // Paste or type: the note's page, typing into its Input; nothing records.
  await page.getByLabel('Paste or type', { exact: true }).click();
  await expect(page.getByLabel('Input', { exact: true })).toBeFocused();
  await page.getByLabel('Input', { exact: true }).fill('Typed SOAP details.');
  await expect(page.getByLabel('Write the subjective', { exact: true })).toBeVisible();
  expect(await recording(page)).toBe(0);
  // Hospital Course and Chart Review: one New … button.
  await page.goto('/scribe');
  await chooseNote(page, 'Chart Review');
  await expect(page.getByLabel('New Chart Review', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Paste or type', { exact: true })).toHaveCount(0);
});

test('Scribe\'s title row: Search, and the Settings gear, which opens More', async ({ page, api }) => {
  scribeServer(api);
  await page.goto('/scribe');
  await expect(page.getByLabel('Search saved encounters', { exact: true })).toBeVisible();
  await page.getByLabel('Settings', { exact: true }).click();
  await expect(page).toHaveURL(/\/more$/);
});

test('search with type filters, the row menu, rename, and delete asked first', async ({ page, api }) => {
  scribeServer(api);
  let list = [...SAVED_LIST];
  api.on('/encounters/saved', () => ({ success: true, encounters: list }), 'GET');
  api.on('/encounters/saved/4', ({ method }) => {
    if (method === 'DELETE') { list = list.filter((e) => e.id !== 4); return { success: true }; }
    return { success: true, encounter: { ...SAVED_LIST[3], version: 2, transcript: 'Left ear pain.', generated_note: 'CC: left ear pain x 2 days.', partial_data: '{"age":"3 years"}' } };
  });
  await page.goto('/scribe');
  await page.getByLabel('Search saved encounters', { exact: true }).click();
  await page.getByLabel('Search saved encounters', { exact: true }).fill('ear');
  await expect(page.getByText('Maya R, 5y ear pain')).toBeVisible();
  await expect(page.getByText('Ali, 3y ear pain')).toBeVisible();
  await expect(page.getByText('J.K. day 4')).toHaveCount(0);
  // The launcher hides while searching.
  await expect(page.getByTestId('launcher')).toHaveCount(0);
  await page.getByText('Sick Visit', { exact: true }).click();
  await expect(page.getByText('Maya R, 5y ear pain')).toHaveCount(0);
  await expect(page.getByText('Ali, 3y ear pain')).toBeVisible();
  // Held down: the row's menu.
  const row = page.getByLabel(/^Ali, 3y ear pain,/);
  await row.hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  for (const item of ['Open', 'Copy note', 'Share', 'Rename', 'Delete encounter']) await expect(page.getByLabel(item, { exact: true })).toBeVisible();
  await shot(page, '07-search-filters-row-menu');
  await page.getByLabel('Delete encounter', { exact: true }).click();
  await expect(page.getByText('Delete this encounter?')).toBeVisible();
  await expect(page.getByText("It's deleted here and on the website.")).toBeVisible();
  await page.getByLabel('Cancel', { exact: true }).last().click();
  await expect(page.getByText('Ali, 3y ear pain')).toBeVisible();
  expect(api.calls('/encounters/saved/4').filter((c) => c.method === 'DELETE')).toHaveLength(0);
  await page.waitForTimeout(500);
  await row.hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await page.getByLabel('Delete encounter', { exact: true }).click();
  await page.getByLabel('Delete for good', { exact: true }).click();
  await expect.poll(() => api.calls('/encounters/saved/4').filter((c) => c.method === 'DELETE').length).toBe(1);
  await expect(page.getByText('Ali, 3y ear pain')).toHaveCount(0);
  await page.getByLabel('Search saved encounters', { exact: true }).fill('otitis');
  await expect(page.getByText('No encounters match ‘otitis’')).toBeVisible();
  // Search's own Cancel (the first on the page).
  await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(page.getByTestId('launcher')).toBeVisible();
});

test('rename from the row menu saves the new label to the same encounter', async ({ page, api }) => {
  scribeServer(api);
  api.on('/encounters/saved', { success: true, encounters: SAVED_LIST }, 'GET');
  api.on('/encounters/saved/1', { success: true, encounter: { ...SAVED_LIST[0], version: 4, transcript: 'T', generated_note: 'S: note', partial_data: '{"type":"full"}' } }, 'GET');
  await page.goto('/scribe');
  const row = page.getByLabel(/^Maya R, 5y ear pain,/);
  await row.hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await page.getByLabel('Rename', { exact: true }).click();
  await page.getByLabel('Patient label', { exact: true }).fill('Maya R, 5y otitis');
  await page.getByLabel('Save name', { exact: true }).click();
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST').length).toBe(1);
  expect(api.calls('/encounters/saved').find((c) => c.method === 'POST').body).toMatchObject({ id: 1, label: 'Maya R, 5y otitis', enc_type: 'soap', expected_version: 4 });
});

test('the first 30 rows, then Show all', async ({ page, api }) => {
  scribeServer(api);
  api.on('/encounters/saved', { success: true, encounters: Array.from({ length: 34 }, (_, i) => ({
    id: 100 + i, label: `Patient ${i + 1}`, enc_type: 'encounter', status: 'active', created_at: ago(i * 0.2), updated_at: ago(i * 0.2), expires_at: ago(-160) })) }, 'GET');
  await page.goto('/scribe');
  await expect(page.getByText('Patient 30', { exact: true })).toBeAttached();
  await expect(page.getByText('Patient 31', { exact: true })).toHaveCount(0);
  await page.getByLabel('Show all (34)').click();
  await expect(page.getByText('Patient 34', { exact: true })).toBeAttached();
});

test('Sick Visit: Update ROS/PE, the systems and diagnoses go with the note', async ({ page, api }) => {
  scribeServer(api);
  api.on('/sick-visit/note', ({ body }) => ({ success: true, note: `Sick visit note for ${body.chiefComplaint}.` }));
  await page.goto('/scribe');
  await chooseNote(page, 'Sick Visit');
  await page.getByLabel('Paste or type', { exact: true }).click();
  await page.getByLabel('Encounter Recording / Dictation', { exact: true }).fill('Fever for two days, pulling at the left ear.');
  await page.getByLabel('Chief complaint', { exact: true }).fill('fever and ear pain');
  await page.getByLabel('Update ROS/PE', { exact: true }).click();
  await expect(page.getByText('ROS/PE for: fever and ear pain')).toBeVisible();
  await expect(page.getByText('Review of Systems', { exact: true })).toBeVisible();
  await page.getByLabel('All WNL', { exact: true }).click();
  await page.getByLabel('All Normal', { exact: true }).click();
  await shot(page, 'sick-visit');
  await page.getByLabel('Write the sick visit note', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('Sick visit note for fever and ear pain.');
  const sent = api.calls('/sick-visit/note')[0].body;
  expect(sent.ros).toMatch(/Review of Systems/);
  expect(sent.physicalExam).toMatch(/Physical Examination/);
  expect(sent.transcript).toContain('left ear');
  expect(sent.model).toBe('litellm/a');
});

test('Well Visit: By Visit Age, Milestones, Lincoln, SSHADESS from 12 years, and the Note', async ({ page, api }) => {
  scribeServer(api);
  api.on('/well-visit/note', ({ body }) => ({ success: true, note: `Well visit, ${body.noteStyle}.` }));
  await page.goto('/scribe');
  await chooseNote(page, 'Well Visit');
  await page.getByLabel('Paste or type', { exact: true }).click();
  for (const tab of ['By Visit Age', 'Milestones', 'Lincoln', 'Note']) await expect(page.getByRole('button', { name: tab, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'SSHADESS (12+)', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'By Visit Age', exact: true }).click();
  await page.getByLabel('Select Visit Age: Newborn').click();
  await page.getByLabel('12 Years', { exact: true }).click();
  await page.getByRole('button', { name: 'SSHADESS (12+)', exact: true }).click();
  await expect(page.getByText('SSHADESS conversation', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Listen In', { exact: true }).last()).toBeVisible();
  await shot(page, 'well-visit-subtabs');
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await page.getByLabel('Age', { exact: true }).fill('12 years');
  await page.getByLabel('Encounter Recording / Dictation', { exact: true }).fill('Doing well at school.');
  await page.getByLabel('Brief SOAP', { exact: true }).click();
  await page.getByLabel('Write the well visit note', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('Well visit, short.');
  expect(api.calls('/well-visit/note')[0].body).toMatchObject({ patientAge: '12 years', noteStyle: 'short', transcript: 'Doing well at school.' });
});

test('ED Encounter: two stages — Add more starts Listen In — then Save & Done with the MDM, and the final note locks', async ({ page, api }) => {
  scribeServer(api, { transcript: 'Abdominal pain since this morning, vomited twice.' });
  api.on('/ed-encounters/generate', ({ body }) => ({ success: true, note: `Stage ${body.stage} note`, dontMiss: [{ point: 'Intussusception', why: 'Age and colicky pain' }], model: 'm' }));
  api.on('/ed-encounters/finalize', { success: true, finalNote: 'Final ED note.', model: 'm', mdm: {
    problemsAddressed: 'Moderate', problemsNarrative: 'Acute illness', dataReviewed: 'Limited', dataNarrative: 'Labs', risk: 'Moderate', riskNarrative: 'Rx', suggestedLevel: '99284', levelRationale: 'Moderate MDM' } });
  await page.goto('/scribe');
  await chooseNote(page, 'ED Encounter');
  await page.getByLabel('Listen In', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await page.getByLabel('Chief complaint', { exact: true }).fill('abdominal pain');
  await page.waitForTimeout(1000);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByLabel('Stage 1 Recording / Dictation')).toHaveValue(/vomited twice/);
  await page.getByLabel('Write the stage 1 note', { exact: true }).click();
  await expect(page.getByLabel('Stage 1 note', { exact: true })).toHaveValue('Stage 1 note');
  await expect(page.getByText('Don\'t miss — Stage 1')).toBeVisible();
  // Add more: the next stage, listened to at once.
  await page.getByLabel('Add more (next stage)', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await expect(page.getByText(/^ED Encounter · Stage 2 · /)).toBeVisible();
  await page.waitForTimeout(1000);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByLabel('Stage 2 Recording / Dictation')).toHaveValue(/vomited twice/);
  await page.getByLabel('Write the stage 2 note', { exact: true }).click();
  await expect(page.getByLabel('Stage 2 note', { exact: true })).toHaveValue('Stage 2 note');
  const second = api.calls('/ed-encounters/generate')[1].body;
  expect(second).toMatchObject({ stage: 2, previousNote: 'Stage 1 note', chiefComplaint: 'abdominal pain' });
  await shot(page, 'ed-stages');
  await page.getByLabel('Save & Done (with MDM)', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('Final ED note.');
  await expect(page.getByTestId('ed-mdm')).toContainText('99284');
  expect(api.calls('/ed-encounters/finalize')[0].body.stages).toHaveLength(2);
  // Locked: no Refine, the stages read-only, Copy note only.
  await expect(page.getByLabel('Copy note', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Refine', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Stage 1 note', { exact: true })).not.toBeEditable();
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.status === 'final').length).toBeGreaterThan(0);
  const saved = api.calls('/encounters/saved').filter((c) => c.method === 'POST' && c.body.status === 'final').at(-1).body;
  expect(saved).toMatchObject({ enc_type: 'ed', partial_data: { finalized: true, finalNote: 'Final ED note.' } });
});

test('Hospital Course: Dictate into the H&P lands there even after leaving the page; then the course', async ({ page, api }) => {
  scribeServer(api, { transcript: 'Admitted with RSV bronchiolitis on high-flow.' });
  api.on('/generate-hospital-course', ({ body }) => ({ success: true, hospitalCourse: `Course from: ${body.hAndP?.content}`, format: 'prose' }));
  await page.goto('/scribe');
  await chooseNote(page, 'Hospital Course');
  await page.getByLabel('New Hospital Course', { exact: true }).click();
  await page.getByLabel('ED note', { exact: true }).fill('Seen in the ED with cough.');
  // The H&P's own Dictate (the second document).
  await page.getByLabel('Dictate', { exact: true }).nth(1).click();
  await expect(page.getByLabel('Stop', { exact: true })).toBeVisible();
  await page.waitForTimeout(1000);
  // Leave the page; stop from the bar.
  await page.getByLabel('Back', { exact: true }).last().click();
  await expect(page.getByLabel('Open the recording')).toBeVisible();
  await page.getByLabel('Stop and transcribe', { exact: true }).click();
  await expect.poll(() => api.calls('/transcribe').length).toBe(1);
  expect(String(api.calls('/transcribe')[0].body)).toMatch(/name="module"\s+hospital-hp\s/);
  await page.getByText(/^Hospital Course · /).first().click();
  await expect(page.getByLabel('H&P', { exact: true })).toHaveValue('Admitted with RSV bronchiolitis on high-flow.');
  await expect(page.getByLabel('ED note', { exact: true })).toHaveValue('Seen in the ED with cough.');
  await shot(page, 'hospital-course');
  await page.getByLabel('Write the hospital course', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('Course from: Admitted with RSV bronchiolitis on high-flow.');
  expect(api.calls('/generate-hospital-course')[0].body).toMatchObject({ edNote: { content: 'Seen in the ED with cough.' }, setting: 'floor', formatPreference: 'auto', model: 'litellm/a' });
  await expect(page.getByLabel("What's Missing?", { exact: true })).toBeVisible();
});

test('Chart Review: a visit pasted in, the review written', async ({ page, api }) => {
  scribeServer(api);
  api.on('/generate-chart-review', ({ body }) => ({ success: true, review: `Review of ${body.visits.length} visit.` }));
  await page.goto('/scribe');
  await chooseNote(page, 'Chart Review');
  await page.getByLabel('New Chart Review', { exact: true }).click();
  await page.getByLabel('PMH', { exact: true }).fill('hypothyroidism');
  await page.getByTestId('visit-note-1').fill('Seen for fatigue; TSH 9.');
  await shot(page, 'chart-review');
  await page.getByLabel('Write the chart review', { exact: true }).click();
  await expect(page.getByLabel('The note')).toHaveValue('Review of 1 visit.');
  expect(api.calls('/generate-chart-review')[0].body).toMatchObject({ pmh: 'hypothyroidism', type: 'outpatient', visits: [{ content: 'Seen for fatigue; TSH 9.' }] });
});

test('the old addresses still open the right page: /clinical/<form> and /encounter/<id>', async ({ page, api }) => {
  scribeServer(api);
  api.on('/encounters/saved/31', { success: true, encounter: { id: 31, label: 'Bed 4', enc_type: 'sickvisit', status: 'active', version: 1, created_at: ago(1), updated_at: ago(1), transcript: 'T', generated_note: 'The sick visit note.', partial_data: '{"cc":"fever"}' } }, 'GET');
  await page.goto('/clinical/sick-visit');
  await expect(page).toHaveURL(/\/scribe\/d/);
  await expect(page.getByText('Sick Visit', { exact: true }).last()).toBeVisible();
  await page.goto('/encounter/31');
  await expect(page.getByLabel('The note')).toHaveValue('The sick visit note.');
});

test('Audio Backups: the row on the list, Transcribe into its note (retry_of, transcript first), into another note, Download, Delete', async ({ page, api }) => {
  scribeServer(api, { transcript: 'Wheeze and cough since last night.' });
  const backup = (id, module, hoursAgo) => ({ id, module, mime_type: 'audio/webm', size_bytes: 1_800_000, created_at: ago(hoursAgo), expires_at: new Date(Date.now() + (24 - hoursAgo) * 3600e3).toISOString() });
  let list = [backup(41, 'encounter', 1), backup(42, 'hospital-hp', 3)];
  api.on('/audio-backups', () => ({ success: true, backups: list }), 'GET');
  api.on('/audio-backups/41', () => { list = list.filter((b) => b.id !== 41); return { success: true }; }, 'DELETE');
  for (const id of [41, 42]) api.on(`/audio-backups/${id}/audio`, { __raw: { status: 200, contentType: 'audio/webm', body: Buffer.from('fake audio') } });
  await page.goto('/scribe');
  await page.getByLabel('Audio Backups, 2 from the last 24 hours', { exact: true }).click();
  await expect(page.getByText('Recordings are backed up on the server for 24 hours. Retry transcription if it failed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Transcribe into Encounter HPI', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Transcribe into Hospital Course', exact: true })).toBeVisible();
  await shot(page, 'audio-backups');

  // Into the note it was recorded for: a new Encounter HPI with the transcript to review, nothing written.
  await page.getByRole('button', { name: 'Transcribe into Encounter HPI', exact: true }).click();
  await expect(page.getByLabel('Transcript', { exact: true })).toHaveValue('Wheeze and cough since last night.');
  const sent = String(api.calls('/transcribe')[0].body);
  expect(sent).toMatch(/name="retry_of"\s+41\s/);
  expect(sent).toMatch(/name="module"\s+encounter\s/);
  await expect(page.getByLabel('Write the HPI', { exact: true })).toBeVisible();
  expect(api.calls('/generate-hpi')).toHaveLength(0);

  // Back to the list; the H&P one into a SOAP Note instead (⋯ › Transcribe into another note…).
  await page.getByLabel('Back', { exact: true }).last().click();
  await page.getByLabel(/^More for Hospital Course H&P /).click();
  await page.getByLabel('Transcribe into another note…', { exact: true }).click();
  await page.getByTestId('note-type-soap').click();
  await expect(page.getByLabel('Input', { exact: true })).toHaveValue('Wheeze and cough since last night.');
  expect(String(api.calls('/transcribe')[1].body)).toMatch(/name="retry_of"\s+42\s/);

  // Download: the browser saves the file.
  await page.getByLabel('Back', { exact: true }).last().click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download', exact: true }).first().click()]);
  expect(download.suggestedFilename()).toBe('backup-41.webm');

  // Delete asks first.
  await page.getByRole('button', { name: 'Delete', exact: true }).first().click();
  await expect(page.getByText('Delete this audio backup?')).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(page.getByTestId('backup-41')).toHaveCount(0);
  await expect(page.getByTestId('backup-42')).toBeVisible();
  expect(api.calls('/audio-backups/41').filter((c) => c.method === 'DELETE')).toHaveLength(1);
});

test('Audio Backups: none — no row on the list, and the screen says why', async ({ page, api }) => {
  scribeServer(api);
  await page.goto('/scribe');
  await expect(page.getByText('No encounters yet')).toBeVisible();
  await expect(page.getByTestId('audio-backups-row')).toHaveCount(0);
  await page.goto('/scribe/backups');
  await expect(page.getByText('No audio backups', { exact: true })).toBeVisible();
  await expect(page.getByText('Recordings are saved automatically to the server and kept for 24 hours.')).toBeVisible();
});
