// The ask-back (the server's ask_back; lib/askBack.ts): when a question is
// genuinely ambiguous, the answer is one short question and two to four
// options under "I can take it from any of these:". The chat shows the
// question and the options as buttons; a tap asks the option as the next
// question, the box left alone. Once anything follows, the options stay,
// inert, and the one sent says so. A saved chat shows them the same way.
const { test, expect } = require('./fixtures');
const H = require('./chat-helpers');

test.use({ viewport: { width: 393, height: 852 } });

const ASK = 'Which MAS do you mean?\n\nI can take it from any of these:\n- Macrophage activation syndrome\n- Meconium aspiration syndrome';
const box = (page) => page.getByLabel('Question', { exact: true });
const asked = (api) => api.calls('/clinical-assistant/chat/stream');

test.beforeEach(async ({ api }) => {
  H.signedInAs(api);
  api.on('/clinical-assistant/status', { success: true, chatModel: 'gpt-4.1', allowedChatModels: ['gpt-4.1'] });
  H.chatServer(api);
  api.on('/clinical-assistant/chats', ({ body }) => ({ success: true, id: body.id || 601, title: 'MAS' }), 'POST');
});

test('an ask-back shows its options as buttons; a tap asks it, and then they are inert with the one sent marked', async ({ page, api }) => {
  api.on('/clinical-assistant/chat/stream', H.answer(ASK));
  await page.goto('/');
  await box(page).fill('MAS');
  await page.getByLabel('Send').click();
  await expect(page.getByText('Which MAS do you mean?')).toBeVisible();
  await expect(page.getByText('I can take it from any of these:')).toHaveCount(0);
  const options = page.getByTestId('askback-option');
  await expect(options).toHaveCount(2);
  await expect(options.nth(0)).toHaveText('Macrophage activation syndrome');
  await expect(options.nth(1)).toHaveText('Meconium aspiration syndrome');

  await box(page).fill('a draft');
  api.on('/clinical-assistant/chat/stream', H.answer('Macrophage activation syndrome is a hyperinflammatory state [1].', H.SOURCES.slice(0, 1)));
  await options.nth(0).click();
  await expect(page.getByText('Macrophage activation syndrome is a hyperinflammatory state')).toBeVisible();
  expect(asked(api)).toHaveLength(2);
  expect(asked(api)[1].body.message).toBe('Macrophage activation syndrome');
  expect(asked(api)[1].body.history.map((h) => h.content)).toEqual(['MAS', ASK]);
  await expect(box(page)).toHaveValue('a draft');
  await expect(options.nth(0)).toBeDisabled();
  await expect(options.nth(1)).toBeDisabled();
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
});

test('a saved chat ending in an ask-back can still be answered from its buttons', async ({ page, api }) => {
  H.savedChat(api, 77, 'MAS', [{ role: 'user', content: 'MAS' }, { role: 'assistant', content: ASK }]);
  await page.goto('/chat/77');
  const options = page.getByTestId('askback-option');
  await expect(options).toHaveCount(2);
  await expect(options.nth(1)).toBeEnabled();
});
