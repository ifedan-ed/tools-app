// Shared by the Scribe browser tests: Chromium's fake microphone counted
// recorder by recorder, the server's answers a Scribe page needs, a slow
// transcription (to see Uploading and Transcribing), and screenshots of each
// screen at iPhone size when SHOTS_DIR is set (the design review's folder).
const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');

/** Counts the app's MediaRecorders, so "never two at once" can be checked. */
async function countRecorders(context) {
  await context.addInitScript(() => {
    const Real = window.MediaRecorder;
    const made = [];
    window.MediaRecorder = class extends Real { constructor(...args) { super(...args); made.push(this); } };
    window.__recording = () => made.filter((r) => r.state === 'recording').length;
  });
}

const recording = (page) => page.evaluate(() => (window.__recording ? window.__recording() : 0));

/** The answers every Scribe screen asks for. */
function scribeServer(api, { transcript = 'Mum says fever for two days and pulling at the right ear.', delayMs = 0, models = true } = {}) {
  api.on('/transcribe', async () => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    return { success: true, text: transcript, backupId: 7 };
  });
  api.on('/encounters/saved', { success: true, encounters: [] }, 'GET');
  api.on('/encounters/saved', ({ body }) => ({ success: true, id: body.id || 900, version: body.id ? (body.expected_version || 1) + 1 : undefined }), 'POST');
  api.on('/memories/context', { success: true, context: '' });
  api.on('/user/features', { features: { read_aloud: true, nextcloud: true, memories: true } });
  if (models) api.on('/models', { models: [{ id: 'litellm/a', name: 'Model A' }, { id: 'litellm/b', name: 'Model B' }], defaultModel: 'litellm/a' });
  api.on('/suggest-codes', { success: true, icd10: [{ code: 'H66.91', name: 'Otitis media, right' }], cpt: [{ code: '99213', desc: 'Office visit' }], emLevel: { level: '99213', complexity: 'Low', diagnosisCount: 2, rosCount: 6, peCount: 7 } });
  api.on('/dont-miss', { success: true, points: [{ point: 'Mastoid tenderness', why: 'Consider mastoiditis' }] });
  api.on('/audio-backups', { success: true, backups: [] }, 'GET');
}

/** A screenshot of the screen as it is, at iPhone size, when SHOTS_DIR is set. */
async function shot(page, name) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

const NAMES = {
  encounter: 'Encounter HPI', dictation: 'Dictation HPI', ed: 'ED Encounter', hospital: 'Hospital Course',
  chart: 'Chart Review', soap: 'SOAP Note', wellvisit: 'Well Visit', sickvisit: 'Sick Visit',
};
const ID = Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [v, k]));

/** The sheet has closed. Until it has, the browser build's Modal (react-native-web) holds the focus and then
 * gives it back to the button that opened it, out of a field typed in meanwhile; the phones have no such code. */
const sheetGone = (page) => expect(page.getByLabel('Close Choose a note', { exact: true })).toHaveCount(0);

/** Scribe's launcher: "Choose a note", then the type (by id or name) — or one of its sub-choices ("PICU Daily Progress (by system)"). */
async function chooseNote(page, type, sub) {
  const id = ID[type] || type;
  await page.getByLabel(/^Note: .+\. Change$/).click();
  if (sub) await page.getByLabel(`${NAMES[id]}, ${sub}`, { exact: true }).click();
  else await page.getByTestId(`note-type-${id}`).click();
  await sheetGone(page);
}

/** The iPhone size the design was drawn at. */
const IPHONE = { viewport: { width: 393, height: 852 } };

module.exports = { sheetGone, countRecorders, recording, scribeServer, shot, chooseNote, NAMES, IPHONE };
