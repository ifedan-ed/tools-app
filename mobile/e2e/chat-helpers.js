// Helpers for the chat's browser tests (chat-redesign.spec.js and friends):
// who is signed in, a saved-chat list with dates relative to now, a stream
// the test lets go of when it wants, the left-edge swipe, and screenshots
// written only when SHOTS_DIR is set.
const fs = require('fs');
const path = require('path');
const { sse } = require('./fixtures');

const ME = { id: 7, email: 'maya.patel@clinic.example', name: 'Maya Patel', role: 'user' };
exports.ME = ME;

/** /auth/me answers with this user (Maya Patel by default). */
exports.signedInAs = (api, user = ME) => api.on('/auth/me', { user });

const DAY = 86_400_000;
// Days ago, at noon (today: a few seconds ago), so a test run just after
// midnight still finds each chat in the group it was written for.
const ago = (days, seconds = 0) => {
  if (days === 0) return new Date(Date.now() - seconds * 1000).toISOString();
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  return new Date(noon.getTime() - days * DAY).toISOString();
};
exports.ago = ago;

/** A saved-chat list, the drawer's: pinned, today, yesterday, older. */
exports.CHATS = [
  { id: 41, title: 'Sepsis bolus and vasoactive thresholds', created_at: ago(40), updated_at: ago(40), pinned: true },
  { id: 31, title: 'Croup: nebulized epinephrine and observation', created_at: ago(0, 5), updated_at: ago(0, 5), pinned: false },
  { id: 32, title: 'Febrile neonate workup at 21 days', created_at: ago(0, 10), updated_at: ago(0, 10), pinned: false },
  { id: 33, title: 'Incomplete Kawasaki criteria', created_at: ago(1), updated_at: ago(1), pinned: false },
  { id: 34, title: 'Head injury CT decision rules', created_at: ago(3), updated_at: ago(3), pinned: false },
  { id: 35, title: 'UTI imaging after a first febrile UTI', created_at: ago(6), updated_at: ago(6), pinned: false },
  { id: 36, title: 'Status epilepticus second-line options', created_at: ago(20), updated_at: ago(20), pinned: false },
];

exports.SOURCES = [
  { number: 1, title: 'Croup — Emergency Department Pathway', page: 3, doc_type: 'pathway', category: 'local_pathway', excerpt: 'Moderate croup: stridor at rest with mild to moderate retractions. Give oral dexamethasone 0.6 mg/kg and nebulized epinephrine. Observe for at least 2 hours.' },
  { number: 2, title: 'Pediatric Emergency Medicine Handbook — Upper airway obstruction', page: 212, doc_type: 'handbook', category: 'guideline', visual_kind: 'dosing_table', excerpt: 'Nebulized racemic epinephrine (2.25%) 0.05 mL/kg, maximum 0.5 mL, diluted in 3 mL normal saline, for moderate to severe croup with stridor at rest. Onset within 10 minutes; the effect lasts about 2 hours.' },
  { number: 3, title: 'Nebulized epinephrine in croup — review', page: 5, doc_type: 'review', excerpt: 'Nebulized epinephrine reduces croup scores within 30 minutes.' },
  { number: 4, title: 'PICU admission criteria — Respiratory', page: 2, doc_type: 'policy', excerpt: 'Admit after two or more doses.' },
];

exports.CROUP = [
  { role: 'user', content: '4-year-old with croup, stridor at rest 30 minutes after dexamethasone. When should I give nebulized epinephrine, and how long do we observe?' },
  { role: 'assistant', content: '**Give nebulized epinephrine now.** Stridor at rest means at least moderate croup, and dexamethasone has not had time to work [1, 2].\n\n#### Dose\n- Racemic epinephrine 2.25%: 0.05 mL/kg (max 0.5 mL) in 3 mL saline [2]\n- Or L-epinephrine 1:1000: 0.5 mL/kg (max 5 mL) [2, 3]\n\n#### Observe\n- At least 2–4 hours after the last dose; stridor can return as it wears off [1, 3]\n- Discharge only with no stridor at rest and good air entry [1]\n\n#### Escalate\n- More than 2–3 doses, or rising work of breathing: admit and discuss with PICU [4]', sources: exports.SOURCES },
];

/** The saved-chat list as the server keeps it: renames, pins and deletes
 * change what the next GET returns, as they would on the server. */
exports.chatServer = (api, chats = exports.CHATS) => {
  const list = chats.map((c) => ({ ...c }));
  api.on('/clinical-assistant/chats', () => ({ success: true, chats: list.filter((c) => !c.deleted) }), 'GET');
  api.on('/clinical-assistant/chats/', ({ path, body }) => {
    const c = list.find((x) => x.id === Number(path.split('/').pop()));
    if (c && body && body.title !== undefined) c.title = body.title;
    if (c && body && typeof body.pinned === 'boolean') c.pinned = body.pinned;
    return { success: true };
  }, 'PATCH');
  api.on('/clinical-assistant/chats/', ({ path }) => {
    const c = list.find((x) => x.id === Number(path.split('/').pop()));
    if (c) c.deleted = true;
    return { success: true };
  }, 'DELETE');
  return list;
};

/** The server's Export PDF (POST /clinical-assistant/export/pdf, typeset by
 * tools-go): a small PDF under `name`, as its Content-Disposition names it.
 * Returns what the app sent, so a test can check the request body. */
exports.pdfServer = (api, name = 'clinical-assistant.pdf') => {
  api.on('/clinical-assistant/export/pdf', { __raw: {
    status: 200, contentType: 'application/pdf',
    headers: { 'Content-Disposition': `attachment; filename="${name}"` },
    body: '%PDF-1.4\n%%EOF\n',
  } }, 'POST');
  return () => api.calls('/clinical-assistant/export/pdf').filter((c) => c.method === 'POST');
};

/** A saved chat, opened by id. */
exports.savedChat = (api, id, title, messages, extra = {}) =>
  api.on(`/clinical-assistant/chats/${id}`, { success: true, chat: { id, title, payload: { version: 2, messages, ...extra } } }, 'GET');

/** The answer to the next question: status, sources, the text, done. */
exports.answer = (text, sources = []) => sse([
  ['status', { message: 'Sources checked; preparing answer...' }],
  ['sources', { sources }],
  ['status', { message: 'Generating answer...' }],
  ['token', { token: text }],
  ['done', { answer: text, sources }],
]);

/** A stream the test lets go of: `release()` sends `events` (or the default answer). */
exports.heldStream = (api, text = 'Second dose now, and admit [1].', sources = exports.SOURCES.slice(0, 1)) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  api.on('/clinical-assistant/chat/stream', async () => { await gate; return exports.answer(text, sources); });
  return { release: () => release() };
};

/** A stream that drops before "done", mid-answer (status, sources, some
 * text), so the app falls back to POST /chat — held until `release()`. While
 * it is held the screen shows an answer being written. */
exports.droppedStream = (api, { partial = 'Yes to both: give the second dose now', answer = 'Yes to both: give the second dose now and plan to admit [1, 4].', sources = exports.SOURCES } = {}) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  api.on('/clinical-assistant/chat/stream', sse([
    ['status', { message: 'Sources checked; preparing answer...' }],
    ['sources', { sources }],
    ['status', { message: 'Generating answer...' }],
    ['token', { token: partial }],
  ]));
  api.on('/clinical-assistant/chat', async ({ path }) => {
    if (path !== '/clinical-assistant/chat') return { success: true };
    await gate;
    return { success: true, answer, sources };
  }, 'POST');
  return { release: () => release() };
};

/** A Scribe recording going (the launcher's Start Recording, then back from
 * the note's page), the now-recording bar showing it. */
exports.startVisit = async (page) => {
  await page.goto('/scribe');
  await page.getByLabel('Start Recording', { exact: true }).click();
  await page.getByTestId('recorder-card').filter({ hasText: 'RECORDING' }).waitFor();
  await page.waitForTimeout(800);
  await page.getByLabel('Back', { exact: true }).last().click();
  await page.getByLabel('Open the recording').waitFor();
};

/** A swipe to the right that starts in the screen's left edge — real touch
 * events (the tests run as a touch phone), sent through the DevTools protocol. */
exports.edgeSwipe = async (page, { from = 6, to = 220, y = 430 } = {}) => {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', from);
  for (let i = 1; i <= 12; i++) {
    await touch('touchMove', from + ((to - from) * i) / 12);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd', to);
  await cdp.detach();
};

/** A long press: the pointer held on the element long enough for its menu
 * (the app's own delay is 350 ms). A mouse hold: react-native-web turns a
 * touch hold sent through the DevTools protocol into nothing reliable. */
exports.longPress = async (locator, ms = 600) => {
  const page = locator.page();
  // A menu sheet or dialog still sliding away would take the press.
  for (let i = 0; i < 40 && (await page.getByTestId('chat-menu').count()); i++) await page.waitForTimeout(50);
  await page.waitForTimeout(400);
  // Wait for it to stop moving (the drawer slides in): the pointer lands where it is.
  let box = await locator.boundingBox();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(60);
    const next = await locator.boundingBox();
    if (next && box && next.x === box.x && next.y === box.y) break;
    box = next;
  }
  await page.mouse.move(box.x + Math.min(box.width / 2, 120), box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
  await page.waitForTimeout(450); // the menu slides up
};

/** Counts the page's requests for the microphone (getUserMedia), from before it loads. */
exports.countMicStarts = (page) => page.addInitScript(() => {
  window.__micStarts = 0;
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) return;
  const real = md.getUserMedia.bind(md);
  md.getUserMedia = (c) => { window.__micStarts++; return real(c); };
});
/** How many times the page has asked for the microphone so far. */
exports.micStarts = (page) => page.evaluate(() => window.__micStarts);

/** A screenshot into SHOTS_DIR, when it is set (none otherwise). */
exports.shot = async (page, name) => {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(250); // fades and sheets settle
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
};
