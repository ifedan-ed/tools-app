// The Assistant tab is the chat (navigation Option A, the owner's choice):
// ☰ or a swipe from the left edge opens the chats, ✎ starts a new one, there
// is no back arrow, and the tab bar stays. Chats save as you go; an answer
// still being written when another chat is opened finishes on its own and
// is saved into its own chat. The chat used last is reopened on a cold start
// only within 12 hours. Screenshots are written when SHOTS_DIR is set.
const { test, expect } = require('./fixtures');
const H = require('./chat-helpers');

test.use({ viewport: { width: 393, height: 852 } });

test.beforeEach(async ({ api }) => {
  H.signedInAs(api);
  api.on('/clinical-assistant/status', { success: true, chatModel: 'gpt-4.1', allowedChatModels: ['gpt-4.1'] });
  H.chatServer(api);
  api.on('/clinical-assistant/chats', ({ body }) => ({ success: true, id: body.id || 501, title: 'New chat title' }), 'POST');
  api.on('/clinical-assistant/chat/stream', H.answer('Second dose now [1].', H.SOURCES.slice(0, 1)));
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', H.CROUP);
  H.savedChat(api, 32, 'Febrile neonate workup at 21 days', [
    { role: 'user', content: 'Febrile 21-day-old, well appearing. Workup?' },
    { role: 'assistant', content: 'Full sepsis evaluation including lumbar puncture.' },
  ]);
});

test('the chat fills the tab: no back arrow, the tab bar stays, ✎ starts a new chat with the keyboard down', async ({ page }) => {
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await expect(page.getByTestId('chat-subtitle')).toHaveText('Croup: nebulized epinephrine and observation');
  await expect(page.getByLabel('Back', { exact: true })).toHaveCount(0);
  for (const tab of ['Assistant', 'Scribe', 'Tools', 'Resources', 'More']) await expect(page.getByRole('tab', { name: tab })).toBeVisible();
  await expect(page.getByLabel('Open chats')).toBeVisible();
  await page.getByLabel('New chat', { exact: true }).click();
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toHaveCount(0);
  await expect(page.getByTestId('chat-subtitle')).toHaveCount(0);
  // The greeting and the three starters, and the box waits for a tap: nothing focuses it.
  await expect(page.getByText(/^Good (morning|afternoon|evening), Maya$/)).toBeVisible();
  await expect(page.getByTestId('starter')).toHaveCount(3);
  await page.waitForTimeout(200);
  await expect(page.getByLabel('Question', { exact: true })).not.toBeFocused();
});

test('the keyboard comes up only from a tap on the box: ☰ and a chat picked, the edge swipe, ✎ in the drawer and on a focused box leave it down', async ({ page }) => {
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  const box = page.getByLabel('Question', { exact: true });
  const drawer = page.getByTestId('chats-drawer');
  // ☰ → another chat: the box is not focused again once the drawer has gone.
  await box.click();
  await expect(box).toBeFocused();
  await page.getByLabel('Open chats').click();
  await drawer.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await page.waitForTimeout(400);
  await expect(box).not.toBeFocused();
  // A swipe from the left edge: the box is not focused while the drawer is
  // open. (In the browser build any sheet takes the focus as it opens; on a
  // phone the screen puts the keyboard away first.)
  await box.click();
  await expect(box).toBeFocused();
  await H.edgeSwipe(page);
  await expect(drawer).toBeVisible();
  await expect(box).not.toBeFocused();
  // ✎ in the drawer: a new chat with its greeting and starters, the box not focused.
  await drawer.getByTestId('drawer-new-chat').click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByTestId('starter')).toHaveCount(3);
  await page.waitForTimeout(400);
  await expect(box).not.toBeFocused();
  // On a new chat already empty, ✎ with the box focused puts the keyboard
  // away too (a click event alone: a mouse press would move the focus itself).
  await box.click();
  await expect(box).toBeFocused();
  await page.getByTestId('new-chat').dispatchEvent('click');
  await expect(box).not.toBeFocused();
  await expect(page.getByTestId('starter')).toHaveCount(3);
});

test('☰ opens the chats in the website\'s groups, the open chat tinted; search keeps the groups', async ({ page }) => {
  await page.goto('/chat/31');
  await page.getByLabel('Open chats').click();
  const drawer = page.getByTestId('chats-drawer');
  await expect(drawer).toBeVisible();
  for (const group of ['Pinned', 'Today', 'Yesterday', 'Previous 3 days', 'Previous 7 days', 'Previous 30 days']) {
    await expect(drawer.getByText(group, { exact: true })).toBeVisible();
  }
  // The open chat is tinted brand-soft.
  await expect(drawer.getByTestId('chat-row-31')).toHaveCSS('background-color', 'rgb(239, 246, 255)');
  await expect(drawer.getByText('Maya Patel', { exact: true })).toBeVisible();
  await H.shot(page, '12-drawer');
  await drawer.getByLabel('Search chats').fill('croup');
  await expect(drawer.getByTestId('chat-row-31')).toBeVisible();
  await expect(drawer.getByTestId('chat-row-32')).toHaveCount(0);
  await expect(drawer.getByText('Today', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Pinned', { exact: true })).toHaveCount(0);
  await H.shot(page, '12b-drawer-search');
  await drawer.getByLabel('Search chats').fill('otitis');
  await expect(drawer.getByText('No chats match “otitis”')).toBeVisible();
  await drawer.getByLabel('Cancel search').click();
  await expect(drawer.getByTestId('chat-row-32')).toBeVisible();
  // Picking a chat swaps it in place and closes the drawer.
  await drawer.getByTestId('chat-row-32').click();
  await expect(page.getByTestId('chats-drawer')).toHaveCount(0);
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  await expect(page.getByTestId('chat-subtitle')).toHaveText('Febrile neonate workup at 21 days');
});

test('a swipe from the left edge opens the chats; the scrim closes them', async ({ page }) => {
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await H.edgeSwipe(page);
  await expect(page.getByTestId('chats-drawer')).toBeVisible();
  await page.getByTestId('drawer-scrim').click({ position: { x: 370, y: 400 } });
  await expect(page.getByTestId('chats-drawer')).toHaveCount(0);
  // Focus comes back to ☰.
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label'))).toBe('Open chats');
  // A swipe that starts away from the edge doesn't.
  await H.edgeSwipe(page, { from: 120, to: 330 });
  await page.waitForTimeout(400);
  await expect(page.getByTestId('chats-drawer')).toHaveCount(0);
});

test('a row\'s long-press: Rename, Pin, Export PDF, Delete — Rename saves, Delete asks first', async ({ page, api }) => {
  await page.goto('/');
  await page.getByLabel('Open chats').click();
  const drawer = page.getByTestId('chats-drawer');
  await H.longPress(drawer.getByTestId('chat-row-33'));
  const menu = page.getByTestId('chat-menu');
  for (const item of ['Rename', 'Pin', 'Export PDF', 'Delete']) await expect(menu.getByRole('button', { name: item, exact: true })).toBeVisible();
  await H.shot(page, '12c-row-menu');
  await menu.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByText('Rename chat', { exact: true })).toBeVisible();
  const name = page.getByLabel('Chat name');
  await expect(name).toHaveValue('Incomplete Kawasaki criteria');
  await name.fill('Kawasaki: incomplete criteria and echo');
  await H.shot(page, 'rename-dialog');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(drawer.getByText('Kawasaki: incomplete criteria and echo', { exact: true })).toBeVisible();
  await expect.poll(() => api.calls('/clinical-assistant/chats/33').filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ title: 'Kawasaki: incomplete criteria and echo' }]);

  await H.longPress(drawer.getByTestId('chat-row-33'));
  await page.getByTestId('chat-menu').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Delete chat?', { exact: true })).toBeVisible();
  await expect(page.getByText('“Kawasaki: incomplete criteria and echo” will be deleted for good.')).toBeVisible();
  await H.shot(page, 'delete-confirm');
  await page.getByTestId('confirm-cancel').click();
  await expect(drawer.getByTestId('chat-row-33')).toBeVisible();
  expect(api.calls('/clinical-assistant/chats/33').filter((c) => c.method === 'DELETE')).toHaveLength(0);
  await H.longPress(drawer.getByTestId('chat-row-33'));
  await page.getByTestId('chat-menu').getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByTestId('confirm-ok').click();
  await expect(drawer.getByTestId('chat-row-33')).toHaveCount(0);
  await expect.poll(() => api.calls('/clinical-assistant/chats/33').filter((c) => c.method === 'DELETE').length).toBe(1);
});

test('Pin from a row moves it to Pinned; Export PDF from a row has the server typeset that chat and downloads it', async ({ page, api }) => {
  const pdfs = H.pdfServer(api, 'croup.pdf');
  await page.goto('/');
  await page.getByLabel('Open chats').click();
  const drawer = page.getByTestId('chats-drawer');
  await H.longPress(drawer.getByTestId('chat-row-34'));
  await page.getByTestId('chat-menu').getByRole('button', { name: 'Pin', exact: true }).click();
  await expect.poll(() => api.calls('/clinical-assistant/chats/34').filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ pinned: true }]);
  const pinnedFirst = await drawer.locator('[data-testid^="chat-row-"]').first().getAttribute('data-testid');
  expect(['chat-row-41', 'chat-row-34']).toContain(pinnedFirst);
  await H.longPress(drawer.getByTestId('chat-row-31'));
  // Chat 31 is not open, so its messages are fetched first; the PDF is made
  // by the server on every build, the browser's included, and downloaded.
  const download = page.waitForEvent('download');
  await page.getByTestId('chat-menu').getByRole('button', { name: 'Export PDF', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('croup.pdf');
  expect(pdfs()).toHaveLength(1);
  const sent = pdfs()[0].body;
  expect(sent.title).toBe('Croup: nebulized epinephrine and observation');
  expect(sent.answers).toHaveLength(1);
  expect(sent.answers[0].question).toBe(H.CROUP[0].content);
  expect(sent.answers[0].text).toContain('Give nebulized epinephrine now.');
  // No text stand-in is offered any more: the old fallback is gone for chats.
  await expect(page.getByText('PDF isn\'t available right now. Share as text instead.')).toHaveCount(0);
});

test('switching chats mid-answer: it finishes in the background, its row spins, and it is saved into its own chat', async ({ page, api }) => {
  const held = H.heldStream(api);
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await page.getByLabel('Question', { exact: true }).fill('Stridor is back after 3 hours. Second dose?');
  await page.getByLabel('Send').click();
  await expect(page.getByText('Stridor is back after 3 hours. Second dose?')).toBeVisible();
  // Over to chat 32 while chat 31's answer is still being written.
  await page.getByLabel('Open chats').click();
  await expect(page.getByTestId('chat-row-busy-31')).toBeVisible();
  await page.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  // Back to 31 before it is done: the question, and that it is still being written.
  await page.getByLabel('Open chats').click();
  await H.shot(page, '12-drawer-spinner');
  await page.getByTestId('chat-row-31').click();
  await expect(page.getByTestId('status-text')).toHaveText('Still writing the answer…');
  await expect(page.getByText('Stridor is back after 3 hours. Second dose?')).toBeVisible();
  // Away again, and the answer lands.
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  held.release();
  await expect.poll(() => api.calls('/clinical-assistant/chats').filter((c) => c.method === 'POST').length).toBe(1);
  const saved = api.calls('/clinical-assistant/chats').find((c) => c.method === 'POST').body;
  expect(saved.id).toBe(31);
  expect(saved.messages.map((m) => m.content).slice(-2)).toEqual(['Stridor is back after 3 hours. Second dose?', 'Second dose now, and admit [1].']);
  // Chat 32 is untouched on screen.
  await expect(page.getByText('Second dose now, and admit', { exact: false })).toHaveCount(0);
  await page.getByLabel('Open chats').click();
  await expect(page.getByTestId('chat-row-busy-31')).toHaveCount(0);
  await page.getByTestId('chat-row-31').click();
  await expect(page.getByText('Second dose now, and admit', { exact: false })).toBeVisible();
});

test('a new chat\'s first answer, left for another chat, is listed with a spinner and saved as its own chat', async ({ page, api }) => {
  const held = H.heldStream(api, 'Amoxicillin 90 mg/kg/day [1].');
  await page.goto('/');
  await page.getByLabel('Question', { exact: true }).fill('Amoxicillin dose for AOM?');
  await page.getByLabel('Send').click();
  await page.getByLabel('New chat', { exact: true }).click();
  await expect(page.getByText('Amoxicillin dose for AOM?')).toHaveCount(0);
  await page.getByLabel('Open chats').click();
  await expect(page.getByLabel('Amoxicillin dose for AOM?, still being written')).toBeVisible();
  await page.getByTestId('drawer-scrim').click({ position: { x: 370, y: 400 } });
  held.release();
  await expect.poll(() => api.calls('/clinical-assistant/chats').filter((c) => c.method === 'POST').length).toBe(1);
  const saved = api.calls('/clinical-assistant/chats').find((c) => c.method === 'POST').body;
  expect(saved).not.toHaveProperty('id');
  expect(saved.messages.map((m) => m.content)).toEqual(['Amoxicillin dose for AOM?', 'Amoxicillin 90 mg/kg/day [1].']);
});

test('the model menu: Default is the admin\'s model; another is kept per account', async ({ page, api }) => {
  api.on('/clinical-assistant/status', { success: true, chatModel: 'gpt-4.1', allowedChatModels: ['gpt-4.1', 'gpt-4o', 'other-model'] });
  await page.goto('/');
  await page.getByTestId('chat-title').click();
  const menu = page.getByTestId('model-menu');
  await expect(menu.getByText('Default', { exact: true })).toBeVisible();
  await expect(menu.getByText('gpt-4.1 · chosen by your admin')).toBeVisible();
  await expect(menu.getByText('Other models', { exact: true })).toBeVisible();
  await H.shot(page, 'model-menu');
  await menu.getByText('gpt-4o', { exact: true }).click();
  await expect(page.getByTestId('model-menu')).toHaveCount(0);
  await expect(page.getByTestId('chat-title')).toContainText('gpt-4o');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pa:chatModel:7'))).toBe('gpt-4o');
  await page.getByLabel('Question', { exact: true }).fill('A question');
  await page.getByLabel('Send').click();
  await expect.poll(() => api.calls('/clinical-assistant/chat/stream').length).toBe(1);
  expect(api.calls('/clinical-assistant/chat/stream')[0].body.chatModel).toBe('gpt-4o');
});

test('a choice made before models were per account moves to this account', async ({ page, context, api }) => {
  api.on('/clinical-assistant/status', { success: true, chatModel: 'gpt-4.1', allowedChatModels: ['gpt-4.1', 'gpt-4o'] });
  await context.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pa:chatModel', 'gpt-4o'); sessionStorage.setItem('seeded', '1'); } });
  await page.goto('/');
  await expect(page.getByTestId('chat-title')).toContainText('gpt-4o');
  expect(await page.evaluate(() => [localStorage.getItem('pa:chatModel'), localStorage.getItem('pa:chatModel:7')])).toEqual([null, 'gpt-4o']);
});

test('a question in a /chat/new link waits in the box', async ({ page, api }) => {
  await page.goto('/chat/new?q=' + encodeURIComponent('Bilious vomiting in a neonate?'));
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Bilious vomiting in a neonate?');
  await expect(page.getByLabel('Question', { exact: true })).toHaveCount(1);
  await page.waitForTimeout(600);
  expect(api.calls('/clinical-assistant/chat/stream')).toHaveLength(0);
});

// ── Reopening the chat used last ──────────────────────────────────────────
const HOUR = 3_600_000;
/** The phone remembers chat 31, used `hoursAgo` hours before "now" — Date.now is moved on to mock the time passing. */
async function remembered(context, hoursAgo) {
  await context.addInitScript(({ shift }) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('pa:openChat:7', JSON.stringify({ id: 31, at: Date.now() }));
      sessionStorage.setItem('seeded', '1');
    }
    const real = Date.now.bind(Date);
    Date.now = () => real() + shift;
  }, { shift: hoursAgo * HOUR });
}

test('a cold start reopens the chat used within the last 12 hours', async ({ page, context }) => {
  await remembered(context, 11);
  await page.goto('/');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await expect(page.getByTestId('chat-subtitle')).toHaveText('Croup: nebulized epinephrine and observation');
  // Reopening isn't using it: the time kept is still the one from 11 hours ago.
  await page.waitForTimeout(300);
  const kept = await page.evaluate(() => ({ at: JSON.parse(localStorage.getItem('pa:openChat:7')).at, now: Date.now() }));
  expect(kept.now - kept.at).toBeGreaterThan(10 * HOUR);
  // ✎ New chat forgets it.
  await page.getByLabel('New chat', { exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pa:openChat:7'))).toBeNull();
});

test('a chat used more than 12 hours ago is not reopened', async ({ page, context }) => {
  await remembered(context, 13);
  await page.goto('/');
  await page.waitForTimeout(1000);
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toHaveCount(0);
  await expect(page.getByTestId('chat-subtitle')).toHaveCount(0);
});

test('a chat deleted elsewhere is skipped quietly', async ({ page, context, api }) => {
  await remembered(context, 1);
  api.on('/clinical-assistant/chats/31', { __raw: { status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Saved chat not found' }) } }, 'GET');
  await page.goto('/');
  await page.waitForTimeout(1200);
  await expect(page.getByText('Couldn\'t open this chat')).toHaveCount(0);
  await expect(page.getByTestId('chat-subtitle')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('pa:openChat:7'))).toBeNull();
});

test('the drawer\'s account row goes to More', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open chats').click();
  await page.getByTestId('drawer-account').click();
  await expect(page).toHaveURL(/\/more$/);
});

// ── The conversation and the box (A2) ──────────────────────────────────────
const EXAMPLES = [
  { label: 'Status asthma escalation', prompt: 'When should status asthmaticus be escalated to the PICU?', sourceTitle: 'Asthma pathway', page: 2 },
  { label: 'Bilious vomiting', prompt: 'What are the red flags for bilious vomiting in neonates?' },
  { label: 'Bronchiolitis vs asthma', prompt: 'How do I tell bronchiolitis from a first asthma attack?' },
];

for (const width of [375, 393]) {
  test(`the placeholder is the website's words in full at ${width} pt`, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    await page.goto('/');
    const ph = page.getByTestId('question-placeholder');
    await expect(ph).toHaveText('Ask a focused clinical question…');
    const fit = await ph.evaluate((el) => ({ shown: el.clientWidth, needs: el.scrollWidth }));
    expect(fit.needs, 'not cut short').toBeLessThanOrEqual(fit.shown);
    for (const id of ['composer-plus', 'composer-mic']) expect((await page.getByTestId(id).boundingBox()).width).toBeGreaterThanOrEqual(36);
    expect((await page.getByLabel('Voice conversation').boundingBox()).width).toBe(36);
  });
}

test('text that wraps stacks the box: the question full width, growing, with +, the mic and Send on a row beneath; emptied, one line again', async ({ page }) => {
  await page.goto('/');
  const q = page.getByLabel('Question', { exact: true });
  const plus = page.getByTestId('composer-plus');
  const one = await q.boundingBox();
  await q.fill('Would a second dose of dexamethasone help if her stridor comes back tonight, and how long should we watch her before she goes home?');
  await expect.poll(async () => ((await plus.boundingBox())?.y ?? 0) - ((await q.boundingBox())?.y ?? 0)).toBeGreaterThan(40);
  const box = await q.boundingBox();
  expect(box.height, 'three lines tall at least').toBeGreaterThanOrEqual(3 * 22);
  expect(box.width, 'full width').toBeGreaterThan(one.width + 60);
  // The first line is still in view.
  expect(await q.evaluate((el) => el.scrollTop)).toBe(0);
  await H.shot(page, '08c-composer-stacked');
  await q.fill('');
  await expect.poll(async () => Math.abs((await plus.boundingBox()).y - (await q.boundingBox()).y)).toBeLessThan(2);
});

test('another chat put on screen empties the box to one line; the long draft comes back stacked', async ({ page }) => {
  await page.goto('/');
  const q = page.getByLabel('Question', { exact: true });
  const plus = page.getByTestId('composer-plus');
  const rowGap = async () => ((await plus.boundingBox())?.y ?? 0) - ((await q.boundingBox())?.y ?? 0);
  const long = 'Would a second dose of dexamethasone help if her stridor comes back tonight, and how long should we watch her before she goes home?';
  await q.fill(long);
  await expect.poll(rowGap).toBeGreaterThan(40);
  await page.waitForTimeout(700); // the draft is written 500 ms after the last keystroke
  // ☰ → a saved chat: its box is empty, and one line (it once stayed stacked).
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chats-drawer').getByTestId('chat-row-31').click();
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await expect(q).toHaveValue('');
  await expect.poll(async () => Math.abs(await rowGap())).toBeLessThan(2);
  // ✎: the new chat's draft is back, stacked again.
  await page.getByTestId('new-chat').click();
  await expect(q).toHaveValue(long);
  await expect.poll(rowGap).toBeGreaterThan(40);
});

test('a new chat: the icon, a greeting with the first name, three starter pills that stay whatever the box holds', async ({ page, api }) => {
  api.on('/clinical-assistant/examples', { success: true, examples: EXAMPLES });
  await page.goto('/');
  await expect(page.getByText(/^Good (morning|afternoon|evening), Maya$/)).toBeVisible();
  await expect(page.getByTestId('starter')).toHaveCount(3);
  await expect(page.getByLabel('Status asthma escalation')).toBeVisible();
  await expect(page.getByTestId('question-placeholder')).toHaveText('Ask a focused clinical question…');
  await H.shot(page, '08-empty');
  // Text in the box (the owner's "you removed the sample questions"): the
  // pills stay, whole and tappable, as on the website and in AI Mode.
  const box = page.getByLabel('Question', { exact: true });
  await box.fill('Any utility in replacing EVD CSF output?');
  await expect(page.getByLabel('Send')).toBeEnabled();
  await page.waitForTimeout(300);
  for (const pill of await page.getByTestId('starter').all()) {
    await expect(pill).toBeVisible();
    expect(await pill.evaluate((el) => {
      let opacity = 1;
      for (let n = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
      return { opacity, events: getComputedStyle(el).pointerEvents };
    })).toEqual({ opacity: 1, events: 'auto' });
  }
  await H.shot(page, '08b-composer-states');
  // A pill asks its full question at once, on its own; what is typed stays in the box, unsent.
  await page.getByLabel('Bilious vomiting').click();
  await expect.poll(() => api.calls('/clinical-assistant/chat/stream').length).toBe(1);
  expect(api.calls('/clinical-assistant/chat/stream')[0].body.message).toBe('What are the red flags for bilious vomiting in neonates?');
  await expect(page.getByTestId('question').first()).toHaveText('What are the red flags for bilious vomiting in neonates?');
  await expect(box).toHaveValue('Any utility in replacing EVD CSF output?');
  // Sent from the box, it is emptied as before.
  await expect(page.getByTestId('answer')).toHaveCount(1);
  await page.getByLabel('Send').click();
  await expect.poll(() => api.calls('/clinical-assistant/chat/stream').length).toBe(2);
  expect(api.calls('/clinical-assistant/chat/stream')[1].body.message).toBe('Any utility in replacing EVD CSF output?');
  await expect(box).toHaveValue('');
});

test('a draft kept from before leaves the starters in place', async ({ page, api }) => {
  api.on('/clinical-assistant/examples', { success: true, examples: EXAMPLES });
  await page.goto('/');
  const box = page.getByLabel('Question', { exact: true });
  await box.fill('Kept from yesterday');
  await page.waitForTimeout(800); // written 500 ms after the last keystroke (DRAFT_DEBOUNCE_MS)
  await page.reload();
  await expect(box).toHaveValue('Kept from yesterday');
  await expect(page.getByTestId('starter')).toHaveCount(3);
  await expect(page.getByLabel('Status asthma escalation')).toBeVisible();
});

// A long saved chat: a dozen turns, far taller than the screen.
const LONG = Array.from({ length: 12 }, (_, i) => [
  { role: 'user', content: `Question ${i + 1} about croup at night?` },
  { role: 'assistant', content: `Answer ${i + 1}. ${'Keep the child calm on a carer\'s lap and watch for stridor at rest. '.repeat(4)}` },
]).flat();
const atEnd = (page) => page.getByTestId('messages').evaluate((el) => {
  const box = el.scrollHeight > el.clientHeight ? el : el.firstElementChild && el.firstElementChild.scrollHeight > el.clientHeight ? el.firstElementChild : el;
  return Math.round(box.scrollHeight - box.clientHeight - box.scrollTop);
});

test('a saved chat opens at its end, with no ↓ over the text; one opened after it from ☰ does too', async ({ page, api }) => {
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', LONG);
  H.savedChat(api, 32, 'Febrile neonate workup at 21 days', LONG.map((m) => ({ ...m, content: m.content.replace('croup at night', 'fever') })));
  await page.goto('/chat/31');
  await expect(page.getByText('Answer 12.', { exact: false })).toBeVisible();
  await expect.poll(() => atEnd(page)).toBeLessThan(4);
  await expect(page.getByTestId('jump-to-bottom')).toHaveCount(0);
  await expect(page.getByText('Answer 12.', { exact: false })).toBeInViewport();
  // Scrolled up, then another chat from ☰: it opens at its own end, not where this one was left.
  await page.getByTestId('messages').evaluate((el) => {
    const box = el.scrollHeight > el.clientHeight ? el : el.firstElementChild;
    box.scrollTop = 0;
  });
  await expect(page.getByTestId('jump-to-bottom')).toHaveCount(1);
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chats-drawer').getByTestId('chat-row-32').click();
  await expect(page.getByText('Question 12 about fever?', { exact: true })).toBeVisible();
  await expect.poll(() => atEnd(page)).toBeLessThan(4);
  await expect(page.getByTestId('jump-to-bottom')).toHaveCount(0);
  await H.shot(page, '08d-saved-chat-at-end');
});

test('without a name the greeting asks "What can I help with?"', async ({ page, api }) => {
  H.signedInAs(api, { id: 8, email: 'x@clinic.example', name: null, role: 'user' });
  await page.goto('/');
  await expect(page.getByText('What can I help with?', { exact: true })).toBeVisible();
});

test('an answer being written: the status line and its steps, the sources pill at once; done, the action row', async ({ page, api }) => {
  const held = H.droppedStream(api);
  await page.goto('/chat/31');
  await page.getByLabel('Question', { exact: true }).fill('Stridor at rest is back 3 hours after the first dose. Second dose, and admit?');
  await page.getByLabel('Send').click();
  // On Send the question scrolls to the top of the view.
  const top = () => page.getByTestId('question').last().evaluate((el) => el.getBoundingClientRect().top);
  await expect.poll(top).toBeLessThan(140);
  const status = page.getByTestId('status-line');
  await expect(status).toContainText('Connection dropped — finishing the answer…');
  // The shimmer never fades the words: the muted grey stays whole, a darker one breathes over it.
  for (let i = 0; i < 6; i++) {
    expect(await page.getByTestId('status-text').evaluate((el) => {
      let o = 1;
      for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
      return o;
    })).toBe(1);
    await page.waitForTimeout(300);
  }
  await expect(page.getByText('Yes to both: give the second dose now')).toBeVisible();
  await expect(page.getByTestId('streaming-answer').getByTestId('sources-pill')).toHaveText('4 sources');
  await status.click();
  const steps = page.getByTestId('status-steps');
  await expect(steps.getByText('Analyzing the question')).toBeVisible();
  await expect(steps.getByText('Searching the clinical library · Found 4 sources')).toBeVisible();
  await expect(steps.getByText('Writing the answer')).toBeVisible();
  // The box stays editable; + waits; the trailing button is Stop.
  await page.getByLabel('Question', { exact: true }).fill('Should I repeat the dexa');
  await expect(page.getByLabel('Add photos and more')).toBeDisabled();
  await expect(page.getByLabel('Stop', { exact: true })).toBeVisible();
  await H.shot(page, '10-streaming-steps');
  held.release();
  await expect(page.getByTestId('status-line')).toHaveCount(0);
  const last = page.getByTestId('answer').last();
  await expect(last.getByLabel('Copy answer')).toBeVisible();
  await expect(last.getByLabel('Translate')).toBeVisible();
  await expect(last.getByLabel('Regenerate')).toBeVisible();
  await expect(last.getByTestId('sources-pill')).toHaveText('4 sources');
  // Only the latest answer regenerates.
  await expect(page.getByTestId('answer').first().getByLabel('Regenerate')).toHaveCount(0);
  // What was typed meanwhile is still there.
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Should I repeat the dexa');
});

test('a citation pill opens the Sources sheet at that source; badges and meta in plain words, no scores for a clinician', async ({ page, api }) => {
  const sources = H.SOURCES.map((s) => ({ ...s, score: 0.8123, source_priority: 'local', source_boost: 1.25 }));
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', [H.CROUP[0], { ...H.CROUP[1], sources }]);
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await H.shot(page, '09-conversation-cited');
  await page.getByLabel('Source 2').first().click();
  const sheet = page.getByTestId('sources-sheet');
  await expect(sheet.getByText('Cited in the answer to “4-year-old with croup', { exact: false })).toBeVisible();
  const focused = sheet.getByTestId('source-focused');
  await expect(focused).toContainText('Pediatric Emergency Medicine Handbook — Upper airway obstruction');
  await expect(focused).toContainText('Page 212 · Handbook');
  await expect(focused.getByText('Guideline', { exact: true })).toBeVisible();
  await expect(focused.getByText('Dosing Table', { exact: true })).toBeVisible();
  await expect(sheet.getByText(/score 0\.812/)).toHaveCount(0);
  await H.shot(page, '11-sources-focused');
  await sheet.getByLabel('Close').click();
  await expect(page.getByTestId('sources-sheet')).toHaveCount(0);
});

test('an admin sees each source\'s priority, boost and score', async ({ page, api }) => {
  H.signedInAs(api, { ...H.ME, role: 'admin' });
  const sources = H.SOURCES.map((s) => ({ ...s, score: 0.8123, source_priority: 'local', source_boost: 1.25 }));
  H.savedChat(api, 31, 'Croup', [H.CROUP[0], { ...H.CROUP[1], sources }]);
  await page.goto('/chat/31');
  await page.getByTestId('answer').getByTestId('sources-pill').click();
  await expect(page.getByTestId('sources-sheet').getByText('Page 3 · Pathway · Local · 1.25x · score 0.812')).toBeVisible();
});

test('a wide table scrolls sideways with its hint; a code block has a Copy bar', async ({ page, api }) => {
  H.savedChat(api, 37, 'Croup at a glance', [
    { role: 'user', content: 'Croup at a glance, and text for the note' },
    { role: 'assistant', content: [
      '#### At a glance',
      '| Severity | Signs | Plan | Disposition | Follow-up |',
      '|---|---|---|---|---|',
      '| Mild | Barky cough, no stridor at rest | Dexamethasone 0.6 mg/kg, home | Discharge | Primary care in 2 days |',
      '| Moderate | Stridor at rest, mild retractions | Dexamethasone and epinephrine, observe [1] | Observe 2–4 h | Return if stridor recurs |',
      '',
      'Text you can paste into the note:',
      '',
      '```text',
      'Croup, moderate (stridor at rest).',
      'Dexamethasone 0.6 mg/kg PO at 13:20.',
      '```',
    ].join('\n'), sources: H.SOURCES.slice(0, 1) },
  ]);
  await page.goto('/chat/37');
  await expect(page.getByText('Swipe table →')).toBeVisible();
  await expect(page.getByText('text', { exact: true })).toBeVisible();
  await page.getByTestId('code-copy').click();
  await expect(page.getByTestId('code-copy')).toHaveAttribute('aria-label', 'Copied');
  await H.shot(page, '09b-table-code');
});

test('Stop puts the question and its photos back ahead of anything typed since, and saves nothing', async ({ page, api }) => {
  H.heldStream(api);
  await page.goto('/chat/31');
  await page.getByLabel('Question', { exact: true }).fill('Second dose?');
  await page.getByLabel('Send').click();
  await expect(page.getByText('Second dose?', { exact: true })).toBeVisible();
  await page.getByLabel('Question', { exact: true }).fill('and the observation time');
  await page.getByLabel('Stop', { exact: true }).click();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Second dose?\n\nand the observation time');
  await expect(page.getByTestId('question')).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(api.calls('/clinical-assistant/chats').filter((c) => c.method === 'POST')).toHaveLength(0);
});

test('a question\'s long-press: Copy, Edit, Translate; the one-time tip', async ({ page, api, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByLabel('Question', { exact: true }).fill('Croup: when to admit?');
  await page.getByLabel('Send').click();
  await expect(page.getByTestId('question-tip')).toHaveText('Long-press a question to copy or edit it');
  await H.longPress(page.getByTestId('question'));
  await expect(page.getByTestId('question-tip')).toHaveCount(0);
  const menu = page.getByTestId('question-menu');
  for (const item of ['Copy', 'Edit', 'Translate']) await expect(menu.getByRole('button', { name: item, exact: true })).toBeVisible();
  await menu.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Croup: when to admit?');
  // Once dismissed, not again.
  await page.reload();
  expect(await page.evaluate(() => localStorage.getItem('pa:tip:questionLongPress'))).toBe('1');
});

test('Translate: the answer in Español with Show original, citations still pills, a lost one boxed; Recent remembered', async ({ page, api }) => {
  api.on('/clinical-assistant/translate/languages', { success: true, provider: 'libretranslate', languages: { libretranslate: ['es', 'fr', 'zh', 'ar'] } });
  api.on('/clinical-assistant/translate', { success: true, translated: '**Administre epinefrina nebulizada ahora:** el estridor en reposo indica crup al menos moderado [1, 2].' }, 'POST');
  // The next turn drew a picture.
  const JOB = 'cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  api.on('/generated-images/', { __raw: { status: 200, contentType: 'image/png', body: PNG } });
  api.on('/clinical-assistant/image/jobs/', { success: true, jobId: JOB, status: 'done', imageUrl: `/api/generated-images/${JOB}` }, 'GET');
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', [...H.CROUP,
    { role: 'user', content: 'Draw a simple picture of the narrowed airway in croup that I can show the parents.' },
    { role: 'assistant', content: 'Here is a simple picture of the swollen airway just below the vocal cords.', imageJobs: [{ jobId: JOB }] }]);
  await page.goto('/chat/31');
  await expect(page.getByLabel('Generated image')).toBeVisible();
  await page.getByTestId('answer').first().getByLabel('Translate').click();
  const sheet = page.getByTestId('translate-sheet');
  await expect(sheet.getByText('Translate to', { exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Español', exact: true }).click();
  await expect(page.getByText('Translated to Español')).toBeVisible();
  await expect(page.getByText('Administre epinefrina nebulizada ahora:', { exact: false })).toBeVisible();
  await expect(page.getByText('Sources not carried into the translation', { exact: false })).toBeVisible();
  await expect(page.getByTestId('answer').first().getByLabel('Source 3')).toBeVisible();
  await page.getByText('Translated to Español').scrollIntoViewIfNeeded();
  await H.shot(page, '14-translated-and-image');
  await page.getByLabel('Show original').click();
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await page.getByTestId('answer').first().getByLabel('Translate').click();
  await expect(page.getByTestId('translate-sheet').getByText('Recent', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pa:recentLanguages'))).toBe('["es"]');
});

test('the + menu: photos, Export PDF, the Return key switch; transcript for admins only; no Create image or take home', async ({ page, api }) => {
  await page.goto('/chat/31');
  await page.getByLabel('Add photos and more').click();
  const menu = page.getByTestId('plus-menu');
  for (const item of ['Photos', 'Export PDF', 'Return key sends']) await expect(menu.getByLabel(item, { exact: true })).toBeVisible();
  // Patient take home is on each answer's own row.
  await expect(menu.getByLabel('Patient take home')).toHaveCount(0);
  await expect(menu.getByLabel('Create image')).toHaveCount(0);
  await expect(menu.getByLabel('Download transcript')).toHaveCount(0);
  await H.shot(page, '13-plus-menu');
  // Return key sends: off by default; on, Return sends.
  await menu.getByTestId('plus-returnSends').click();
  expect(await page.evaluate(() => localStorage.getItem('pa:returnSends'))).toBe('1');
  await page.getByLabel('Close the menu').first().click();
  await page.waitForTimeout(400);
  await page.getByLabel('Question', { exact: true }).fill('Sent with Return');
  await page.getByLabel('Question', { exact: true }).press('Enter');
  await expect.poll(() => api.calls('/clinical-assistant/chat/stream').length).toBe(1);
  expect(api.calls('/clinical-assistant/chat/stream')[0].body.message).toBe('Sent with Return');
});

test('the ⋯ chat menu holds only Rename, Pin and Delete', async ({ page }) => {
  await page.goto('/chat/31');
  await page.getByLabel('Chat options').click();
  const menu = page.getByTestId('chat-menu');
  for (const item of ['Rename', 'Pin', 'Delete']) await expect(menu.getByRole('button', { name: item, exact: true })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Export PDF' })).toHaveCount(0);
  await H.shot(page, '13b-chat-menu');
});

test('an admin\'s + menu has Download transcript, which saves the website\'s clinical-chat.json', async ({ page, api }) => {
  H.signedInAs(api, { ...H.ME, role: 'admin' });
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await page.getByLabel('Add photos and more').click();
  const download = page.waitForEvent('download');
  await page.getByTestId('plus-menu').getByLabel('Download transcript').click();
  expect((await download).suggestedFilename()).toBe('clinical-chat.json');
});

test('Export PDF from +: a PDF the server refuses says the server\'s own sentence, and nothing is downloaded', async ({ page, api }) => {
  const refusal = 'This chat cannot be exported: an answer has more sources than a PDF can list.';
  api.on('/clinical-assistant/export/pdf', { __raw: { status: 400, contentType: 'application/json',
    body: JSON.stringify({ success: false, error: refusal, code: 'EXPORT_TOO_LARGE' }) } }, 'POST');
  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  await page.goto('/chat/31');
  await expect(page.getByText('Give nebulized epinephrine now.', { exact: false })).toBeVisible();
  await page.getByLabel('Add photos and more').click();
  await page.getByTestId('plus-menu').getByLabel('Export PDF').click();
  await expect(page.getByText(refusal, { exact: true })).toBeVisible();
  expect(api.calls('/clinical-assistant/export/pdf')).toHaveLength(1);
  await expect(page.getByText('PDF isn\'t available right now. Share as text instead.')).toHaveCount(0);
  expect(downloads).toBe(0);
});

test('the budget warning, in the website\'s words: clamped with More at 90%, Send blocked over the limit', async ({ page, api }) => {
  api.on('/clinical-assistant/status', { success: true, chatModel: 'gpt-4.1', allowedChatModels: ['gpt-4.1'], conversationChars: 1000 });
  H.savedChat(api, 38, 'Long chat', [{ role: 'user', content: 'q'.repeat(450) }, { role: 'assistant', content: 'a'.repeat(450) }]);
  await page.goto('/chat/38');
  await expect(page.getByText('Long chat', { exact: true })).toBeVisible();
  const warning = page.getByTestId('budget-warning');
  await page.getByLabel('Question', { exact: true }).fill('x'.repeat(10));
  await expect(warning).toContainText('Approaching the conversation limit (90% or more used). Nothing is truncated or automatically summarized. Save or download this chat, then choose New chat.');
  await expect(warning.getByLabel('More')).toBeVisible();
  await H.shot(page, 'budget-warning');
  await page.getByLabel('Question', { exact: true }).fill('x'.repeat(100));
  await expect(warning).toContainText('At the conversation limit. Any additional input will exceed it.');
  await page.getByLabel('Question', { exact: true }).fill('x'.repeat(101));
  await expect(warning).toContainText('Conversation limit exceeded. Sending is blocked.');
  await expect(page.getByLabel('Send')).toBeDisabled();
});

test('no image model goes with a question: figures are drawn by the server', async ({ page, api }) => {
  api.on('/clinical-assistant/status', { success: true, chatModel: 'gpt-4.1', allowedChatModels: ['gpt-4.1'], imageModel: 'img-a', allowedImageModels: ['img-a', 'img-b'] });
  await page.addInitScript(() => localStorage.setItem('pa:imageModel', 'img-b'));
  await page.goto('/');
  await page.getByLabel('Question', { exact: true }).fill('Draw the airway');
  await page.getByLabel('Send').click();
  await expect.poll(() => api.calls('/clinical-assistant/chat/stream').length).toBe(1);
  expect('imageModel' in api.calls('/clinical-assistant/chat/stream')[0].body).toBe(false);
});

test('while a Scribe recording is live: the red pill with the keyboard up, the mic greyed and refused; paused, it works', async ({ page }) => {
  await H.countMicStarts(page);
  await H.startVisit(page);
  await page.getByRole('tab', { name: 'Assistant' }).click();
  await page.getByLabel('Question', { exact: true }).click();
  await expect(page.getByTestId('recording-pill')).toBeVisible();
  await page.getByLabel('Question', { exact: true }).fill('Would a second dose of dexamethasone help if her stridor comes back tonight');
  // Once it wraps, the box stacks: the whole question in view, the buttons beneath.
  await expect.poll(async () => ((await page.getByTestId('composer-plus').boundingBox())?.y ?? 0) - ((await page.getByLabel('Question', { exact: true }).boundingBox())?.y ?? 0)).toBeGreaterThan(40);
  await H.shot(page, '15-typing-while-recording');
  const before = await H.micStarts(page);
  expect(before, 'the visit asked for the microphone').toBeGreaterThan(0);
  await page.getByLabel('Speak a question').click();
  await expect(page.getByText('Finish or pause the recording first', { exact: true }).last()).toBeVisible();
  await expect(page.getByLabel('Done speaking')).toHaveCount(0);
  expect(await H.micStarts(page), 'no microphone asked for while the visit records').toBe(before);
  await page.getByLabel('Pause', { exact: true }).click();
  await expect(page.getByLabel('Open the recording')).toContainText('Paused');
  await page.getByLabel('Speak a question').click();
  await expect(page.getByLabel('Done speaking')).toBeVisible();
  await page.getByText('Cancel', { exact: true }).click();
});

test('the Images screen is retired: no Images in the drawer, and the list is never asked for', async ({ page, api }) => {
  api.on('/clinical-assistant/image/jobs', { __raw: { status: 410, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'The Images list is retired. Pictures made earlier stay in the chats they were made in.', code: 'IMAGES_RETIRED' }) } }, 'GET');
  await page.goto('/chat/31');
  await page.getByLabel('Open chats').click();
  await expect(page.getByTestId('drawer-new-chat')).toBeVisible();
  await expect(page.getByTestId('drawer-images')).toHaveCount(0);
  await expect(page.getByLabel('Images', { exact: true })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(api.calls('/clinical-assistant/image/jobs').filter((c) => c.method === 'GET' && !/\/image\/jobs\/./.test(c.path || c.url || '')), 'the list').toHaveLength(0);
  expect(api.calls('/generated-images').filter((c) => !/\/generated-images\/./.test(c.path || c.url || '')), 'the gallery').toHaveLength(0);
});

test('Patient take home, from an earlier answer\'s row: that answer; Copy, Export PDF (Share as text in the browser), Share, translate, email', async ({ page, api }) => {
  api.on('/clinical-assistant/patient-takehome', { success: true, text: 'Your child has **croup**. Keep them calm and come back if the noisy breathing returns at rest.' }, 'POST');
  api.on('/clinical-assistant/translate/languages', { success: true, provider: 'libretranslate', languages: { libretranslate: ['es'] } });
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', [...H.CROUP,
    { role: 'user', content: 'And when can she go home?' },
    { role: 'assistant', content: 'Second answer: home after 4 hours with no stridor at rest [1].', sources: H.SOURCES }]);
  await page.goto('/chat/31');
  const first = page.getByTestId('answer').first();
  await expect(page.getByTestId('answer')).toHaveCount(2);
  await first.getByTestId('answer-takehome').scrollIntoViewIfNeeded();
  await H.shot(page, 'answer-actions-row');
  await first.getByTestId('answer-takehome').click();
  const sheet = page.getByTestId('takehome-sheet');
  await expect.poll(() => api.calls('/clinical-assistant/patient-takehome').length).toBe(1);
  expect(api.calls('/clinical-assistant/patient-takehome')[0].body.answer).toBe(H.CROUP[1].content);
  await expect(sheet.getByText('Keep them calm', { exact: false })).toBeVisible();
  for (const b of ['Copy', 'Export PDF', 'Share']) await expect(sheet.getByRole('button', { name: b, exact: true })).toBeVisible();
  await expect(sheet.getByLabel('Email address')).toBeVisible();
  await H.shot(page, 'take-home');
  await sheet.getByRole('button', { name: 'Export PDF', exact: true }).click();
  await expect(page.getByText('PDF isn\'t available right now. Share as text instead.')).toBeVisible();
  await page.getByTestId('confirm-cancel').click();
  // Email sends the sheet exactly as the server wrote it (the server mails
  // only its own sheets); shown translated, the original and the language.
  const SHEET = 'Your child has **croup**. Keep them calm and come back if the noisy breathing returns at rest.';
  api.on('/clinical-assistant/patient-takehome/email', { success: true }, 'POST');
  api.on('/clinical-assistant/translate', { success: true, translated: 'Su hijo tiene **crup**. Manténgalo tranquilo.' }, 'POST');
  const mails = () => api.calls('/clinical-assistant/patient-takehome/email');
  await sheet.getByLabel('Email address').fill('parent@example.org');
  await sheet.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => mails().length).toBe(1);
  expect(mails()[0].body).toEqual({ to: 'parent@example.org', text: SHEET });
  await sheet.getByLabel('Translate: Original').click();
  await page.getByLabel('Español', { exact: true }).click();
  await expect(sheet.getByText('Manténgalo tranquilo', { exact: false })).toBeVisible();
  await sheet.getByLabel('Email address').fill('parent@example.org');
  await sheet.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => mails().length).toBe(2);
  expect(mails()[1].body).toEqual({ to: 'parent@example.org', text: SHEET, lang: 'es' });
});

test('Export PDF on an answer\'s row: that answer and its question only', async ({ page, api }) => {
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', [...H.CROUP,
    { role: 'user', content: 'And when can she go home?' },
    { role: 'assistant', content: 'Second answer: home after 4 hours with no stridor at rest [1].', sources: H.SOURCES }]);
  await page.goto('/chat/31');
  await expect(page.getByTestId('answer')).toHaveCount(2);
  const pdfs = H.pdfServer(api);
  const download = page.waitForEvent('download');
  await page.getByTestId('answer').first().getByTestId('answer-export').click();
  // The server typesets what is sent: the first answer and its own question,
  // nothing of the second.
  expect((await download).suggestedFilename()).toBe('clinical-assistant.pdf');
  expect(pdfs()).toHaveLength(1);
  const { answers } = pdfs()[0].body;
  expect(answers).toHaveLength(1);
  expect(answers[0].question).toBe(H.CROUP[0].content);
  expect(answers[0].text).toContain('Give nebulized epinephrine now.');
  expect(JSON.stringify(answers)).not.toContain('Second answer');
  expect(JSON.stringify(answers)).not.toContain('when can she go home');
});

// ── Additions (A3) ─────────────────────────────────────────────────────────
test('Voice conversation: tap to speak, listening, writing it down, asking; the answer is saved in the chat, and a 403 says spoken answers are off', async ({ page, api }) => {
  api.on('/transcribe', { text: 'Second dose of epinephrine?' });
  api.on('/text-to-speech', { __raw: { status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Read aloud is off' }) } });
  const held = H.heldStream(api, 'Yes, **give a second dose** now [1].');
  await page.goto('/chat/31');
  await page.getByLabel('Voice conversation').click();
  const view = page.getByTestId('voice-conversation');
  await expect(view.getByTestId('voice-state')).toHaveText('Tap to speak');
  await expect(view.getByText('Each turn is saved in this chat.')).toBeVisible();
  await view.getByTestId('voice-circle').click();
  await expect(view.getByTestId('voice-state')).toHaveText('Listening…');
  await expect(view.getByTestId('voice-sub')).toHaveText('Tap the circle when you\'re done');
  await H.shot(page, '16-voice-conversation');
  await page.waitForTimeout(900);
  await view.getByTestId('voice-circle').click();
  await expect(view.getByTestId('voice-state')).toHaveText('Asking…');
  await expect(view.getByText('Last question: “Second dose of epinephrine?”')).toBeVisible();
  expect(api.calls('/clinical-assistant/chat/stream')[0].body.message).toBe('Second dose of epinephrine?');
  held.release();
  await expect(view.getByTestId('voice-sub')).toHaveText('Spoken answers are off for this account — answers appear in the chat.');
  await expect(view.getByTestId('voice-state')).toHaveText('Tap to speak');
  expect(api.calls('/text-to-speech')[0].body.text).toBe('Yes, give a second dose now.');
  await expect.poll(() => api.calls('/clinical-assistant/chats').filter((c) => c.method === 'POST').length).toBe(1);
  await view.getByLabel('End').click();
  await expect(page.getByTestId('voice-conversation')).toHaveCount(0);
  await expect(page.getByText('give a second dose', { exact: false })).toBeVisible();
});

test('Voice conversation waits while a Scribe recording is live', async ({ page }) => {
  await H.countMicStarts(page);
  await H.startVisit(page);
  await page.getByRole('tab', { name: 'Assistant' }).click();
  const before = await H.micStarts(page);
  expect(before, 'the visit asked for the microphone').toBeGreaterThan(0);
  await page.getByLabel('Voice conversation').click();
  await expect(page.getByText('Finish or pause the recording first', { exact: true }).last()).toBeVisible();
  await expect(page.getByTestId('voice-conversation')).toHaveCount(0);
  expect(await H.micStarts(page)).toBe(before);
});

test('display math, diagrams and charts show as code in the browser build; inline math becomes text', async ({ page, api }) => {
  H.savedChat(api, 39, 'Equations', [
    { role: 'user', content: 'Show the formulas' },
    { role: 'assistant', content: 'Normal end-tidal $CO_2$ is 35–45 mmHg; give $10\\,\\mathrm{mL/kg}$, and $x \\le 5$.\n\n$$\\text{BSA} = \\sqrt{\\frac{h \\times w}{3600}}$$\n\n```mermaid\ngraph TD; A[Stridor at rest] --> B[Epinephrine]\n```' },
  ]);
  await page.goto('/chat/39');
  await expect(page.getByText('Normal end-tidal CO₂ is 35–45 mmHg; give 10 mL/kg, and x ≤ 5.', { exact: false })).toBeVisible();
  await expect(page.getByText('mermaid', { exact: true })).toBeVisible();
  await expect(page.getByText('graph TD; A[Stridor at rest] --> B[Epinephrine]')).toBeVisible();
  await expect(page.getByText('tex', { exact: true })).toBeVisible();
});

test('a window at least 768 pt wide keeps the chats as a sidebar; ☰ hides and shows it', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/chat/31');
  const sidebar = page.getByTestId('chats-sidebar');
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByTestId('chat-row-32')).toBeVisible();
  await H.shot(page, 'ipad-sidebar');
  await sidebar.getByTestId('chat-row-32').click();
  await expect(page.getByText('Full sepsis evaluation', { exact: false })).toBeVisible();
  await expect(sidebar).toBeVisible();
  await page.getByLabel('Open chats').click();
  await expect(page.getByTestId('chats-sidebar')).toHaveCount(0);
  await page.getByLabel('Open chats').click();
  await expect(page.getByTestId('chats-sidebar')).toBeVisible();
});
