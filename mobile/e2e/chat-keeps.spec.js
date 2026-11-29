// What the chat never loses or mixes up: a saved chat is never saved over
// before it has opened; an answer that ends out of sight, saved or not, is
// never lost; nothing of one person's is left for the next; and a late
// reply (a picture, a spoken question, a translation) lands only in the chat
// it was made in. The chat's look and navigation are in
// chat-redesign.spec.js.
const { test, expect } = require('./fixtures');
const H = require('./chat-helpers');

test.use({ viewport: { width: 393, height: 852 } });

test.beforeEach(async ({ api }) => {
  H.signedInAs(api);
  api.on('/clinical-assistant/status', { success: true, chatModel: 'gpt-4.1', allowedChatModels: ['gpt-4.1'] });
  H.chatServer(api);
  api.on('/clinical-assistant/chats', ({ body }) => ({ success: true, id: body.id || 501, title: 'New chat title' }), 'POST');
  api.on('/clinical-assistant/chat/stream', H.answer('Second dose now [1].', H.SOURCES.slice(0, 1)));
  H.savedChat(api, 32, 'Febrile neonate workup at 21 days', [
    { role: 'user', content: 'Febrile 21-day-old, well appearing. Workup?' },
    { role: 'assistant', content: 'Full sepsis evaluation including lumbar puncture.' },
  ]);
});

const saves = (api) => api.calls('/clinical-assistant/chats').filter((c) => c.method === 'POST');
const asked = (api) => api.calls('/clinical-assistant/chat/stream');
const box = (page) => page.getByLabel('Question', { exact: true });

test('a question sent while a saved chat is still opening waits in the box; once it is open it is asked with the whole chat', async ({ page, api }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  api.on('/clinical-assistant/chats/31', async () => {
    await gate;
    return { success: true, chat: { id: 31, title: 'Croup: nebulized epinephrine and observation', payload: { version: 2, messages: H.CROUP } } };
  }, 'GET');
  await page.goto('/');
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-31').click();
  await page.waitForTimeout(300);
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toHaveCount(0);
  await box(page).fill('And the observation time?');
  await page.getByLabel('Send').click();
  await expect(page.getByText('Wait for the chat to open')).toBeVisible();
  await expect(box(page)).toHaveValue('And the observation time?');
  // Nor by voice: the mic and Voice conversation say the same.
  await box(page).fill('');
  await page.getByLabel('Voice conversation').click();
  await expect(page.getByTestId('voice-conversation')).toHaveCount(0);
  await page.getByLabel('Speak a question').click();
  await expect(page.getByLabel('Done speaking')).toHaveCount(0);
  await box(page).fill('And the observation time?');
  expect(asked(api)).toHaveLength(0);
  expect(saves(api)).toHaveLength(0);

  release();
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await page.getByLabel('Send').click();
  await expect.poll(() => saves(api).length).toBe(1);
  const body = saves(api)[0].body;
  expect(body.id).toBe(31);
  expect(body.messages.map((m) => m.content.slice(0, 22))).toEqual([H.CROUP[0].content.slice(0, 22), H.CROUP[1].content.slice(0, 22), 'And the observation ti', 'Second dose now [1].']);
  expect(asked(api)[0].body.history).toHaveLength(2);
});

test('a saved chat that could not open takes no question until Try again has opened it', async ({ page, api }) => {
  let fail = true;
  api.on('/clinical-assistant/chats/31', () => (fail
    ? { __raw: { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Request failed' }) } }
    : { success: true, chat: { id: 31, title: 'Croup: nebulized epinephrine and observation', payload: { version: 2, messages: H.CROUP } } }), 'GET');
  await page.goto('/');
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-31').click();
  await expect(page.getByText('Couldn\'t open this chat')).toBeVisible();
  await box(page).fill('And the observation time?');
  await page.getByLabel('Send').click();
  await expect(page.getByText('This chat didn\'t open — tap Try again first')).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked(api)).toHaveLength(0);
  expect(saves(api)).toHaveLength(0);
  await expect(box(page)).toHaveValue('And the observation time?');

  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await page.getByLabel('Send').click();
  await expect.poll(() => saves(api).length).toBe(1);
  expect(saves(api)[0].body.messages).toHaveLength(4);
});

test('an answer that could not be saved while its chat was away is there when the chat is reopened, and is saved then', async ({ page, api }) => {
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', H.CROUP);
  const held = H.heldStream(api);
  let failSaves = true;
  api.on('/clinical-assistant/chats', ({ body }) => (failSaves
    ? { __raw: { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Request failed' }) } }
    : { success: true, id: body.id || 501, title: 'Croup: nebulized epinephrine and observation' }), 'POST');
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await box(page).fill('Stridor is back after 3 hours. Second dose?');
  await page.getByLabel('Send').click();
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  held.release();
  await expect.poll(() => saves(api).length).toBe(1);

  failSaves = false;
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-31').click();
  const answer = page.getByText('Second dose now, and admit', { exact: false });
  await expect(answer).toBeVisible();
  // The chat's own load comes back meanwhile; it doesn't take the turn away.
  await page.waitForTimeout(1500);
  await expect(answer).toBeVisible();
  await expect(page.getByText('Stridor is back after 3 hours. Second dose?', { exact: true })).toBeVisible();
  // One more try now that the chat is open: the whole chat, the new turn with it.
  await expect.poll(() => saves(api).length).toBe(2);
  expect(saves(api)[1].body.id).toBe(31);
  expect(saves(api)[1].body.messages).toHaveLength(4);
  await expect(page.getByTestId('chat-subtitle')).toHaveText('Croup: nebulized epinephrine and observation');
});

test('a new chat\'s answer that could not be saved while another chat was open is told, listed, and saved when opened', async ({ page, api }) => {
  const held = H.heldStream(api, 'Amoxicillin 90 mg/kg/day [1].');
  let cap = true;
  api.on('/clinical-assistant/chats', ({ body }) => (cap
    ? { __raw: { status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Maximum 100 saved chats per user' }) } }
    : { success: true, id: body.id || 502, title: 'Amoxicillin for otitis media' }), 'POST');
  await page.goto('/');
  await box(page).fill('Amoxicillin dose for AOM?');
  await page.getByLabel('Send').click();
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  held.release();
  await expect.poll(() => saves(api).length).toBe(1);
  await expect(page.getByText('“Amoxicillin dose for AOM?” wasn\'t saved — open it from your chats')).toBeVisible();

  await page.getByLabel('Open chats').click();
  const row = page.getByLabel('Amoxicillin dose for AOM?, not saved');
  await expect(row).toBeVisible();
  await expect(row).toContainText('Not saved');
  await H.shot(page, '12d-drawer-not-saved');
  cap = false;
  await row.click();
  await expect(page.getByText('Amoxicillin 90 mg/kg/day', { exact: false })).toBeVisible();
  await expect.poll(() => saves(api).length).toBe(2);
  expect(saves(api)[1].body.id).toBeUndefined();
  expect(saves(api)[1].body.messages.map((m) => m.content)).toEqual(['Amoxicillin dose for AOM?', 'Amoxicillin 90 mg/kg/day [1].']);
  await expect(page.getByTestId('chat-subtitle')).toHaveText('Amoxicillin for otitis media');
});

test('a new chat\'s answer that failed while another chat was open is listed; opening it puts the question back', async ({ page, api }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const fail = { __raw: { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'The assistant is unavailable' }) } };
  api.on('/clinical-assistant/chat/stream', async () => { await gate; return fail; });
  api.on('/clinical-assistant/chat', async () => fail, 'POST');
  await page.goto('/');
  await box(page).fill('Croup dexamethasone dose?');
  await page.getByLabel('Send').click();
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  release();
  await expect(page.getByText('“Croup dexamethasone dose?” wasn\'t answered — open it from your chats to try again')).toBeVisible();
  await page.getByLabel('Open chats').click();
  const row = page.getByLabel('Croup dexamethasone dose?, answer failed');
  await expect(row).toContainText('Answer failed');
  await row.click();
  await expect(box(page)).toHaveValue('Croup dexamethasone dose?');
  expect(saves(api)).toHaveLength(0);
  await page.getByLabel('Open chats').click();
  await expect(page.getByLabel('Croup dexamethasone dose?, answer failed')).toHaveCount(0);
});

test('an answer still being written when one person signs out is neither shown to, nor saved for, the next', async ({ page, api }) => {
  const held = H.heldStream(api, 'Amoxicillin 90 mg/kg/day [1].');
  await page.goto('/');
  await box(page).fill('Patient A: 3-year-old Jane Roe, amoxicillin dose for AOM?');
  await page.getByLabel('Send').click();
  await expect(page.getByLabel('Stop', { exact: true })).toBeVisible();
  api.on('/auth/signin/config', { enabled: true, join: 'invitation', methods: ['password', 'email_code'] }, 'GET');
  await page.getByRole('tab', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByText('Sign out of this phone').click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  // The next person signs in on Tools' own sign-in screen: email, then password.
  H.signedInAs(api, { id: 8, email: 'next.person@clinic.example', name: 'Next Person', role: 'user' });
  api.on('/auth/signin/start', { status: 'started', flow: 'flow-next' }, 'POST');
  api.on('/auth/signin/password', { status: 'signed_in', token: 'token-of-the-next-person' }, 'POST');
  await page.getByLabel('Email', { exact: true }).fill('next.person@clinic.example');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Password', { exact: true }).fill('a-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Open chats')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => localStorage.getItem('pa:token'))).toBe('token-of-the-next-person');
  expect(api.calls('/auth/signin/password')[0].body).toEqual({ flow: 'flow-next', password: 'a-password', app: true });
  await page.getByLabel('Open chats').click();
  await expect(page.getByTestId('chat-row-32')).toBeVisible();
  await expect(page.getByText('Patient A: 3-year-old Jane Roe', { exact: false })).toHaveCount(0);
  held.release();
  await page.waitForTimeout(1500);
  expect(saves(api)).toHaveLength(0);
  await expect(page.getByText('Patient A: 3-year-old Jane Roe', { exact: false })).toHaveCount(0);
});

test('a picture a chat was saved with (from before Create image was retired) stays with it when the next answer is saved', async ({ page, api }) => {
  const JOB = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', H.CROUP, { generatedImageJobs: [{ jobId: JOB }] });
  api.on('/clinical-assistant/image/jobs/', () => ({ success: true, jobId: JOB, status: 'done', imageUrl: null }), 'GET');
  const held = H.heldStream(api);
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await box(page).fill('Stridor is back after 3 hours. Second dose?');
  await page.getByLabel('Send').click();
  held.release();
  await expect.poll(() => saves(api).length).toBe(1);
  const body = saves(api)[0].body;
  expect(body.id).toBe(31);
  expect(body.messages).toHaveLength(4);
  expect(body.generatedImageJobs).toEqual([{ jobId: JOB }]);
  expect(api.calls('/clinical-assistant/image/jobs').filter((c) => c.method === 'POST'), 'nothing new is made').toHaveLength(0);
});

test('a spoken question still being written down when another chat is opened goes into the chat it was spoken in', async ({ page, api }) => {
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', H.CROUP);
  let release;
  const gate = new Promise((r) => { release = r; });
  api.on('/transcribe', async () => { await gate; return { text: 'second dose of epinephrine' }; });
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await box(page).fill('Stridor is back:');
  await page.getByLabel('Speak a question').click();
  await page.waitForTimeout(1000);
  await page.getByLabel('Done speaking').click();
  await expect.poll(() => api.calls('/transcribe').length).toBe(1);
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  release();
  await page.waitForTimeout(800);
  await expect(box(page)).toHaveValue('');
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-31').click();
  await expect(box(page)).toHaveValue('Stridor is back: second dose of epinephrine');
});

test('a translation that comes back after another chat is opened is not put on that chat\'s answer', async ({ page, api }) => {
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', H.CROUP);
  api.on('/clinical-assistant/translate/languages', { success: true, provider: 'libretranslate', languages: { libretranslate: ['es'] } });
  let release;
  const gate = new Promise((r) => { release = r; });
  api.on('/clinical-assistant/translate', async ({ path }) => {
    if (path !== '/clinical-assistant/translate') return { success: true };
    await gate;
    return { success: true, translated: 'TRADUCCION DE LA RESPUESTA DE CRUP [1]' };
  }, 'POST');
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await page.getByTestId('answer-translate').first().click();
  await page.getByTestId('translate-sheet').getByRole('button', { name: 'Español' }).first().click();
  await page.waitForTimeout(400);
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  release();
  await page.waitForTimeout(1200);
  await expect(page.getByText('TRADUCCION DE LA RESPUESTA DE CRUP', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
});
