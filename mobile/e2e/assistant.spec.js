// The Assistant's composer: a spoken question (Chromium's fake microphone,
// /transcribe), photos (resized to a JPEG, sent as images[], saved with the
// message, kept out of the phone's cache) and the model menu (the title).
const { test, expect, sse } = require('./fixtures');

const ANSWER = sse([
  ['status', { message: 'Generating answer...' }],
  ['sources', { sources: [{ number: 1, title: 'Nelson', page: 12, excerpt: 'Scabies' }] }],
  ['token', { token: 'Looks like scabies [1].' }],
  ['done', { answer: 'Looks like scabies [1].', sources: [{ number: 1, title: 'Nelson', page: 12 }] }],
]);

// A 2400×1800 PNG, drawn by the browser.
async function bigPhoto(browser) {
  const page = await browser.newPage({ viewport: { width: 2400, height: 1800 }, deviceScaleFactor: 1 });
  await page.setContent('<body style="margin:0;background:#f0c8be"><div style="margin-top:700px;height:80px;background:repeating-linear-gradient(90deg,#c83c3c 0 80px,transparent 80px 120px)"></div></body>');
  const buffer = await page.screenshot({ type: 'png' });
  await page.close();
  return { name: 'rash.png', mimeType: 'image/png', buffer };
}

test.beforeEach(async ({ api }) => {
  api.on('/clinical-assistant/status', { success: true, chatModel: 'model-a', allowedChatModels: ['model-a'] });
  api.on('/clinical-assistant/chat/stream', ANSWER);
  api.on('/clinical-assistant/chats', { success: true, id: 501 }, 'POST');
  api.on('/transcribe', { text: 'itchy rash on the hands of a 4 year old' });
});

test('a spoken question is written into the box', async ({ page, api }) => {
  await page.goto('/');
  // One allowed model: no model menu (the title is not a button).
  await expect(page.getByRole('button', { name: /choose a model/ })).toHaveCount(0);
  await page.getByLabel('Speak a question').click();
  await expect(page.getByText('Cancel', { exact: true })).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByLabel('Done speaking').click();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('itchy rash on the hands of a 4 year old');
  expect(api.calls('/transcribe')).toHaveLength(1);
});

test('cancelling a spoken question sends nothing', async ({ page, api }) => {
  await page.goto('/');
  await page.getByLabel('Speak a question').click();
  await page.waitForTimeout(800);
  await page.getByText('Cancel', { exact: true }).click();
  await expect(page.getByLabel('Speak a question')).toBeVisible();
  expect(api.calls('/transcribe')).toHaveLength(0);
});

test('a photo goes with the question, smaller, and stays with it', async ({ page, api, browser }) => {
  const photo = await bigPhoto(browser);
  await page.goto('/');
  await page.getByLabel('Question', { exact: true }).fill('what is this rash?');
  await page.getByLabel('Add photos and more').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('plus-photos').click();
  await (await chooser).setFiles(photo);
  await expect(page.getByLabel('Remove photo 1')).toBeVisible();
  await page.getByLabel('Send', { exact: true }).click();
  await expect(page.getByText('Looks like scabies', { exact: false })).toBeVisible();

  const asked = api.calls('/clinical-assistant/chat/stream')[0].body;
  expect(asked.message).toBe('what is this rash?');
  expect(asked.images).toHaveLength(1);
  expect(asked.images[0].mimeType).toBe('image/jpeg');
  expect(asked).not.toHaveProperty('chatModel');
  const size = await page.evaluate((b64) => new Promise((done) => { const i = new Image(); i.onload = () => done([i.width, i.height]); i.src = 'data:image/jpeg;base64,' + b64; }), asked.images[0].dataBase64);
  expect(size).toEqual([1600, 1200]);

  const saved = api.calls('/clinical-assistant/chats').find((c) => c.method === 'POST').body;
  expect(saved.messages[0].attachments[0].dataBase64).toBe(asked.images[0].dataBase64);
  await expect(page.getByLabel('Photo 1')).toBeVisible();

  await page.waitForTimeout(1500); // the cache is written at most once a second
  // The saved cache: one item per query under pa:qc: (src/lib/cacheShelf.web.ts).
  const cache = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pa:qc:')).map((k) => localStorage.getItem(k)).join('\n'));
  expect(cache.length).toBeGreaterThan(0);
  expect(cache).not.toContain(asked.images[0].dataBase64.slice(0, 200));

  await page.getByLabel('Photo 1').click();
  await page.getByLabel('Close photo').click();
});

test('removing a photo before sending leaves it out', async ({ page, api, browser }) => {
  const photo = await bigPhoto(browser);
  await page.goto('/');
  await page.getByLabel('Question', { exact: true }).fill('fever 3 days');
  await page.getByLabel('Add photos and more').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('plus-photos').click();
  await (await chooser).setFiles(photo);
  await page.getByLabel('Remove photo 1').click();
  await expect(page.getByLabel('Remove photo 1')).toHaveCount(0);
  await page.getByLabel('Send').click();
  await expect(page.getByText('Looks like scabies', { exact: false })).toBeVisible();
  expect(api.calls('/clinical-assistant/chat/stream')[0].body).not.toHaveProperty('images');
});

test('the model menu opens from the title with two allowed models, and its choice is sent', async ({ page, api }) => {
  api.on('/clinical-assistant/status', { success: true, chatModel: 'model-a', allowedChatModels: ['model-a', 'model-b'] });
  await page.goto('/');
  await page.getByTestId('chat-title').click();
  await expect(page.getByText('model-a · chosen by your admin')).toBeVisible();
  await page.getByText('model-b', { exact: true }).click();
  await expect(page.getByTestId('chat-title')).toContainText('model-b');
  await page.getByLabel('Question', { exact: true }).fill('second question');
  await page.getByLabel('Send').click();
  await expect(page.getByText('Looks like scabies', { exact: false })).toBeVisible();
  expect(api.calls('/clinical-assistant/chat/stream').at(-1).body.chatModel).toBe('model-b');
});

test('a question in a link from outside the app waits in the box until it is sent', async ({ page, api }) => {
  await page.goto('/chat/new?q=' + encodeURIComponent('what is this rash?'));
  // The link opens the Assistant tab's own chat: one box.
  await expect(page.getByLabel('Question', { exact: true })).toHaveCount(1);
  await expect(page.getByLabel('Question', { exact: true }).last()).toHaveValue('what is this rash?');
  await page.waitForTimeout(800);
  expect(api.calls('/clinical-assistant/chat/stream')).toHaveLength(0);
  await page.getByLabel('Send').last().click();
  await expect(page.getByText('Looks like scabies', { exact: false })).toBeVisible();
  expect(api.calls('/clinical-assistant/chat/stream')[0].body.message).toBe('what is this rash?');
});

test('Edit puts a question back in the box, and Send sends what is there and empties it', async ({ page, api }) => {
  api.on('/clinical-assistant/chats/31', { success: true, chat: { id: 31, title: 'Croup', payload: { messages: [
    { role: 'user', content: 'What is croup?' },
    { role: 'assistant', content: 'A viral upper airway infection [1].', sources: [{ number: 1, title: 'Nelson', page: 12 }] },
  ] } } }, 'GET');
  await page.goto('/chat/31');
  const box = page.getByLabel('Question', { exact: true });
  await box.fill('something else');
  // A question's long-press: Copy, Edit, Translate.
  await page.getByTestId('question').click({ delay: 600 });
  await page.getByTestId('question-menu').getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(box).toHaveValue('What is croup?');
  await box.fill('What is croup? And the dexamethasone dose');
  await page.getByLabel('Send').last().click();
  await expect(page.getByText('Looks like scabies', { exact: false })).toBeVisible();
  await expect(box).toHaveValue('');
  expect(api.calls('/clinical-assistant/chat/stream')[0].body.message).toBe('What is croup? And the dexamethasone dose');
});
