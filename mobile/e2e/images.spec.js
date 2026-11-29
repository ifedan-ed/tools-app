// A picture made before Create image was retired, in the chat it was made in
// (the Images list is retired too), opens full-screen with Share — on a phone
// the share sheet (Save Image), in this browser build a download.
const { test, expect } = require('./fixtures');

/** The chat's first picture, opened full-screen. */
async function openFirstImage(page) {
  await page.getByLabel('Generated image', { exact: true }).first().click();
}

const JOB = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const NOW = new Date().toISOString();

const MESSAGES = [
  { role: 'user', content: 'What is croup?' },
  { role: 'assistant', content: 'Croup is a viral infection of the upper airway.', imageJobs: [{ jobId: JOB }] },
];

test.beforeEach(async ({ api }) => {
  api.on('/clinical-assistant/status', { success: true, chatModel: 'model-a', allowedChatModels: ['model-a'] });
  api.on('/clinical-assistant/chats/901', { success: true, chat: { id: 901, title: 'Croup', payload: { messages: MESSAGES } } }, 'GET');
  api.on('/generated-images/', { __raw: { status: 200, contentType: 'image/png', body: PNG } });
});

/** The server's side of the pictures made before: read back as they are now. */
function imageServer(api) {
  const jobs = {};
  const view = (id) => ({ success: true, jobId: id, status: jobs[id], createdAt: NOW,
    imageUrl: jobs[id] === 'done' ? `/api/generated-images/${id}` : null });
  const started = [];
  // The list is retired: it answers 410, and nothing here asks for it.
  api.on('/clinical-assistant/image/jobs', { __raw: { status: 410, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'The Images list is retired. Pictures made earlier stay in the chats they were made in.', code: 'IMAGES_RETIRED' }) } }, 'GET');
  api.on('/clinical-assistant/image/jobs/', ({ path }) => view(path.split('/').pop()), 'GET');
  return { jobs, started };
}

test('Share on a generated picture downloads it from its job with the session, as a PNG', async ({ page, api }) => {
  const server = imageServer(api);
  server.jobs[JOB] = 'done';
  api.on(`/clinical-assistant/image/jobs/${JOB}/download`, { __raw: {
    status: 200, contentType: 'image/png', body: PNG, headers: { 'Content-Disposition': 'attachment; filename="generated-image.png"' },
  } });
  await page.goto('/chat/901');
  await openFirstImage(page);

  const share = page.getByRole('button', { name: 'Share' });
  await expect(share).toBeVisible();
  const asked = page.waitForRequest((r) => r.url().endsWith(`/api/clinical-assistant/image/jobs/${JOB}/download`));
  const download = page.waitForEvent('download');
  await share.click();
  expect((await asked).headers().authorization).toBe('Bearer test-token');
  expect((await download).suggestedFilename()).toBe('generated-image.png');
  await expect(share).toBeEnabled();

  await page.getByLabel('Close image').click();
  await expect(share).toHaveCount(0);
});

test('Share that fails says why over the picture; a photo has no Share', async ({ page, api }) => {
  const server = imageServer(api);
  server.jobs[JOB] = 'done';
  api.on(`/clinical-assistant/image/jobs/${JOB}/download`, { __raw: { status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Image not found' }) } });
  api.on('/clinical-assistant/chats/902', { success: true, chat: { id: 902, title: 'Rash', payload: { messages: [
    { role: 'user', content: 'What is this rash?', attachments: [{ dataBase64: PNG.toString('base64'), mimeType: 'image/png', name: 'rash.png' }] },
    { role: 'assistant', content: 'Looks like eczema.' },
  ] } } }, 'GET');

  await page.goto('/chat/901');
  await openFirstImage(page);
  const share = page.getByRole('button', { name: 'Share' });
  await share.click();
  const toast = page.getByText('That image is gone');
  await expect(toast).toBeVisible();
  // Drawn inside the viewer, not under it with the app's own toasts.
  expect(await toast.evaluate((el) => !!el.closest('[aria-modal="true"]'))).toBe(true);
  await expect(share).toBeEnabled();

  await page.goto('/chat/902');
  await page.getByLabel('Photo 1').click();
  await expect(page.getByLabel('Close image')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);
});
