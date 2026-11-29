// The rest of the app: notes (and their offline queue), the Scribe's saved
// encounters, More and signing out, My Resources, and the reference tools
// that were there before.
const { test, expect } = require('./fixtures');
const { shot } = require('./chat-helpers');

const NOW = '2026-10-04T08:00:00Z';
const LATER = '2026-11-03T08:00:00Z';
const text = (page) => page.evaluate(() => document.body.innerText);

test.describe('notes', () => {
  test.beforeEach(async ({ api }) => {
    api.on('/notes', { success: true, notes: [
      { id: 11, title: 'Ward round', body: '<p>Bed 4 needs a repeat gas</p>', created_at: NOW, updated_at: NOW },
      { id: 12, title: 'Formatted', body: '<h2>Plan</h2><ul><li>One</li></ul>', created_at: NOW, updated_at: NOW },
    ] }, 'GET');
    api.on('/notes/11', { success: true, note: { id: 11, title: 'Ward round', body: '<p>Bed 4 needs a repeat gas</p>', created_at: NOW, updated_at: NOW } }, 'GET');
    api.on('/notes/12', { success: true, note: { id: 12, title: 'Formatted', body: '<h2>Plan</h2><ul><li>One</li></ul>', created_at: NOW, updated_at: NOW } }, 'GET');
  });

  // The editor is the website's Tiptap in a frame (the phone's web view in the app).
  const editor = (page) => page.frameLocator('iframe[title="Note"]').last();

  test('a note opens in the website\'s editor, gets formatting, and is saved as the same HTML', async ({ page, api }) => {
    await page.goto('/notes');
    await page.getByText('Ward round', { exact: true }).click();
    const ed = editor(page);
    await expect(ed.locator('.ProseMirror')).toContainText('Bed 4 needs a repeat gas');
    await ed.locator('.ProseMirror').click();
    await page.keyboard.press('End');
    await ed.getByRole('button', { name: 'Bold' }).click();
    await page.keyboard.type(' at 6');
    await expect(ed.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Save', { exact: true }).click();
    await expect.poll(() => api.calls('/notes/11').filter((c) => c.method === 'PUT').length).toBe(1);
    const sent = api.calls('/notes/11').find((c) => c.method === 'PUT').body;
    expect(sent.title).toBe('Ward round');
    expect(sent.body).toBe('<p>Bed 4 needs a repeat gas<strong> at 6</strong></p>');
  });

  test('a formatted note is edited in place and keeps its headings and lists', async ({ page, api }) => {
    await page.goto('/note/12');
    const ed = editor(page);
    await expect(ed.locator('.ProseMirror h2')).toHaveText('Plan');
    await expect(ed.locator('.ProseMirror li')).toHaveText('One');
    await ed.locator('.ProseMirror li').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Two');
    await page.getByLabel('Save', { exact: true }).click();
    await expect.poll(() => api.calls('/notes/12').filter((c) => c.method === 'PUT').length).toBe(1);
    // Tiptap 3 keeps an empty paragraph after a closing list, as the website's editor (the same build) does.
    expect(api.calls('/notes/12').find((c) => c.method === 'PUT').body.body).toBe('<h2>Plan</h2><ul><li><p>One</p></li><li><p>Two</p></li></ul><p></p>');
  });

  test('trash: a note moved there can be restored, and the trash emptied', async ({ page, api }) => {
    api.on('/notes/trash', { success: true, notes: [{ id: 21, title: 'Old plan', body: '<p>From last week</p>', created_at: NOW, updated_at: NOW, deleted_at: NOW }] }, 'GET');
    api.on('/notes/21/restore', { success: true }, 'POST');
    api.on('/notes/trash/empty', { success: true, deleted: 1 }, 'POST');
    api.on('/notes/11', { success: true }, 'DELETE');
    await page.goto('/note/11');
    await page.getByLabel('Move to trash', { exact: true }).click();
    await page.getByText('Move to trash', { exact: true }).last().click();
    await expect.poll(() => api.calls('/notes/11').filter((c) => c.method === 'DELETE').length).toBe(1);
    await page.goto('/notes');
    await page.getByText('Trash (1)', { exact: true }).click();
    await expect(page.getByText('Old plan', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect.poll(() => api.calls('/notes/21/restore').length).toBe(1);
    await page.getByRole('button', { name: 'Empty trash' }).click();
    await expect(page.getByText('Delete 1 note for good?')).toBeVisible();
    await page.getByRole('button', { name: 'Empty trash' }).last().click();
    await expect.poll(() => api.calls('/notes/trash/empty').length).toBe(1);
  });

  test('a dictated note: the server writes the title and text from the speech', async ({ page, api }) => {
    api.on('/transcribe', { text: 'buy milk and call the lab about the gas' });
    api.on('/notes/from-voice', { success: true, title: 'Errands', body: '<ul><li><p>Buy milk</p></li><li><p>Call the lab about the gas</p></li></ul>' }, 'POST');
    await page.goto('/notes');
    await page.getByLabel('Dictate a note').click();
    await expect(page.getByText(/^Listening…/)).toBeVisible();
    await page.waitForTimeout(1200);
    await page.getByLabel('Stop dictating').click();
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Errands');
    await expect(editor(page).locator('.ProseMirror li').first()).toHaveText('Buy milk');
    expect(String(api.calls('/transcribe')[0].body)).toContain('notes');
    expect(api.calls('/notes/from-voice')[0].body).toEqual({ transcript: 'buy milk and call the lab about the gas' });
    await page.getByLabel('Save', { exact: true }).click();
    await expect.poll(() => api.calls('/notes').filter((c) => c.method === 'POST' && c.path === '/notes').length).toBe(1);
    expect(api.calls('/notes').find((c) => c.method === 'POST' && c.path === '/notes').body).toEqual({ title: 'Errands', body: '<ul><li><p>Buy milk</p></li><li><p>Call the lab about the gas</p></li></ul><p></p>' });
  });

  // On a phone My Notes' dictation now survives a swipe or a kill (src/lib/useDictation.ts `survives`; the kill
  // itself is simulated in tests/recording-survives-kill.test.cjs). The browser build records as it always did:
  // nothing is noted while it listens, and a reload — the browser's kill, as a closed tab on the website — brings
  // nothing back and sends nothing; a dictation after it goes as before, as webm.
  test('a dictated note in the browser build: nothing noted while it listens, and a reload brings nothing back', async ({ page, api }) => {
    api.on('/transcribe', { text: 'buy milk' });
    api.on('/notes/from-voice', { success: true, title: 'Errands', body: '<p>Buy milk</p>' }, 'POST');
    await page.goto('/notes');
    await page.getByLabel('Dictate a note').click();
    await expect(page.getByText(/^Listening…/)).toBeVisible();
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => localStorage.getItem('pa:recording-live'))).toBeNull();

    await page.reload();
    await expect(editor(page).locator('.ProseMirror')).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.getByText(/^Listening…/)).toHaveCount(0);
    await expect(page.getByText("Saved the earlier recording; it's being transcribed")).toHaveCount(0);
    expect(api.calls('/transcribe')).toHaveLength(0);
    expect(await page.evaluate(() => localStorage.getItem('pa:recording-live'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('pa:recordings'))).toBeNull();

    await page.getByLabel('Dictate', { exact: true }).click();
    await expect(page.getByText(/^Listening…/)).toBeVisible();
    await page.waitForTimeout(1000);
    await page.getByLabel('Stop dictating').click();
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Errands');
    expect(api.calls('/transcribe')).toHaveLength(1);
    expect(String(api.calls('/transcribe')[0].body)).toContain('filename="speech.webm"');
    expect(await page.evaluate(() => localStorage.getItem('pa:recording-live'))).toBeNull();
  });

  test('a link from outside the app opens a new note without turning the microphone on', async ({ page }) => {
    await page.goto('/note/new?dictate=1');
    await expect(editor(page).locator('.ProseMirror')).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByText(/^Listening…/)).toHaveCount(0);
    await expect(page.getByLabel('Dictate', { exact: true })).toBeVisible();
  });

  test('a refresh while a note is being written keeps what was typed', async ({ page, api, context }) => {
    let fetched = 0;
    api.on('/notes/11', () => ({ success: true, note: { id: 11, title: 'Ward round', body: '<p>Bed 4 needs a repeat gas</p>', created_at: NOW, updated_at: `2026-10-04T08:00:0${++fetched}Z` } }), 'GET');
    await page.goto('/note/11');
    const ed = editor(page);
    await expect(ed.locator('.ProseMirror')).toContainText('Bed 4 needs a repeat gas');
    await ed.locator('.ProseMirror').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' and a chest film');
    // The connection back: the app resyncs and asks the server for the open note again.
    await context.setOffline(true);
    await page.waitForTimeout(300);
    await context.setOffline(false);
    await expect.poll(() => fetched).toBeGreaterThan(1);
    await page.waitForTimeout(800);
    await expect(editor(page).locator('.ProseMirror')).toContainText('Bed 4 needs a repeat gas and a chest film');
  });

  test('a note saved again before it has synced is sent once, with the newer text', async ({ page, api, context }) => {
    await page.goto('/notes');
    await expect(page.getByText('Ward round', { exact: true })).toBeVisible();
    await context.setOffline(true);
    await page.getByLabel('New note').click();
    await page.getByLabel('Title', { exact: true }).fill('Offline note');
    await page.getByLabel('Save', { exact: true }).click();
    await page.getByText('Offline note', { exact: true }).click();
    await page.getByLabel('Title', { exact: true }).fill('Offline note, edited');
    await page.getByLabel('Save', { exact: true }).click();
    await expect(page.getByText('Offline note, edited', { exact: true })).toBeVisible();
    await expect(page.getByText('Offline note', { exact: true })).toHaveCount(0);
    await context.setOffline(false);
    await expect.poll(() => api.calls('/notes').filter((c) => c.method === 'POST').length, { timeout: 20_000 }).toBe(1);
    await page.waitForTimeout(1500);
    const posts = api.calls('/notes').filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0].body.title).toBe('Offline note, edited');
  });

  test('a note written offline waits, shows in More, and is sent when the connection is back', async ({ page, api, context }) => {
    await page.goto('/more');
    await page.getByText('Notes', { exact: true }).click();
    await expect(page.getByText('Ward round', { exact: true })).toBeVisible();
    await context.setOffline(true);
    await page.getByLabel('New note').click();
    await page.getByLabel('Title', { exact: true }).fill('Offline note');
    await editor(page).locator('.ProseMirror').click();
    await page.keyboard.type('written with no signal');
    await page.getByLabel('Save', { exact: true }).click();
    await expect(page.getByText('Offline note', { exact: true })).toBeVisible();
    await page.getByLabel('Back', { exact: true }).filter({ visible: true }).click(); // Notes is opened from More
    await expect(page).toHaveURL(/\/more$/);
    await expect(page.getByText(/New note ·/)).toBeVisible(); // More's list of changes waiting to sync
    expect(api.calls('/notes').filter((c) => c.method === 'POST')).toHaveLength(0);
    await context.setOffline(false);
    await expect.poll(() => api.calls('/notes').filter((c) => c.method === 'POST').length, { timeout: 20_000 }).toBe(1);
    expect(api.calls('/notes').find((c) => c.method === 'POST').body).toEqual({ title: 'Offline note', body: '<p>written with no signal</p>' });
    await expect(page.getByText(/New note ·/)).toHaveCount(0);
  });
});

test('Scribe lists saved encounters; one opens on its note page with its note and transcript, and can be deleted', async ({ page, api }) => {
  api.on('/encounters/saved', { success: true, encounters: [
    { id: 31, label: 'Bed 4 · 4 Oct', enc_type: 'encounter', status: 'active', created_at: NOW, updated_at: NOW, expires_at: LATER, note_preview: 'Fever for 2 days' },
    { id: 32, label: 'Bed 2 · sick', enc_type: 'sickvisit', status: 'active', created_at: NOW, updated_at: NOW, expires_at: LATER },
    { id: 33, label: 'Growth review', enc_type: 'hospital', status: 'active', created_at: NOW, updated_at: NOW, expires_at: LATER },
  ] }, 'GET');
  api.on('/encounters/saved/31', { success: true, encounter: {
    id: 31, label: 'Bed 4 · 4 Oct', enc_type: 'encounter', status: 'active', created_at: NOW, updated_at: NOW, expires_at: LATER, version: 1,
    transcript: 'Mum says fever for two days.', generated_note: '**HPI:** Fever for 2 days.', partial_data: '{"age":"4 years","gender":"Female"}' } }, 'GET');
  await page.goto('/scribe');
  await expect(page.getByText('Bed 4 · 4 Oct')).toBeVisible();
  // Every type the website saves is listed: a sick visit, and a hospital course too.
  await expect(page.getByText('Bed 2 · sick')).toBeVisible();
  await expect(page.getByText('Growth review')).toBeVisible();
  await page.getByText('Bed 4 · 4 Oct').click();
  await expect(page.getByLabel('The note')).toHaveValue('**HPI:** Fever for 2 days.');
  await page.getByText('Transcript and patient details').click();
  await expect(page.getByLabel('Transcript', { exact: true })).toHaveValue('Mum says fever for two days.');
  await expect(page.getByLabel('Age')).toHaveValue('4 years');
  await page.getByLabel('More', { exact: true }).click();
  await page.getByLabel('Delete encounter', { exact: true }).click();
  await expect(page.getByText("It's deleted here and on the website.")).toBeVisible();
  await page.getByLabel('Delete for good', { exact: true }).click();
  await expect.poll(() => api.calls('/encounters/saved/31').filter((c) => c.method === 'DELETE').length).toBe(1);
});

test('Notes opens from More with a back arrow, and back returns to More', async ({ page, api }) => {
  api.on('/auth/me', { success: true, user: { id: 27, email: 'screenshots@pedshub.test', name: 'Screenshot Account', role: 'user' } });
  api.on('/notes', { success: true, notes: [{ id: 11, title: 'Ward round', body: '<p>Bed 4 needs a repeat gas</p>', created_at: NOW, updated_at: NOW }] }, 'GET');
  await page.goto('/more');
  await expect(page.getByRole('tab', { name: 'Notes' })).toHaveCount(0);
  await expect(page.getByText('My Resources', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Screenshot Account')).toBeVisible();
  await shot(page, 'more-with-notes-row');
  await page.getByText('Notes', { exact: true }).click();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByText('Ward round', { exact: true })).toBeVisible();
  await shot(page, 'notes-from-more');
  await expect(page.getByLabel('New note')).toBeVisible();
  await expect(page.getByLabel('Dictate a note')).toBeVisible();
  await page.getByLabel('Back', { exact: true }).click();
  await expect(page).toHaveURL(/\/more$/);
  await expect(page.getByText('Screenshot Account')).toBeVisible();
});

test('More shows the account; signing out asks once, tells the server and returns to sign-in', async ({ page, api }) => {
  api.on('/auth/me', { success: true, user: { id: 27, email: 'screenshots@pedshub.test', name: 'Screenshot Account', role: 'user' } });
  await page.goto('/more');
  await expect(page.getByText('Screenshot Account')).toBeVisible();
  await expect(page.getByText('screenshots@pedshub.test')).toBeVisible();
  await expect(page.getByText('Admin and editing')).toHaveCount(0);
  api.on('/auth/signin/config', { enabled: true, join: 'invitation', methods: ['password', 'email_code'] }, 'GET');
  await page.getByText('Sign out', { exact: true }).click();
  await page.getByText('Sign out of this phone', { exact: true }).click();
  await expect.poll(() => api.calls('/auth/logout').length).toBe(1);
  // Tools' own sign-in screen: the email first.
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pa:token'))).toBeNull();
});

test('My Resources: the library, a resource\'s pages, a download and the owner\'s share link', async ({ page, api, context }) => {
  await context.addInitScript(() => { navigator.share = async (data) => { window.__shared = data; }; });
  const slide = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#fff"/><text x="60" y="200" font-size="60">Slide ${n}</text></svg>`;
  api.on('/my-resources', { success: true, resources: [
    { id: 1, title: 'Croup in children', kind: 'presentation', topic: 'croup', grounded_count: 12, created_at: NOW, updated_at: NOW, owned: true },
    { id: 3, title: 'Bronchiolitis', kind: 'presentation', topic: 'bronchiolitis', grounded_count: 3, created_at: NOW, owned: false, shared_by_name: 'A colleague' },
  ] }, 'GET');
  api.on('/my-resources/1/preview/', ({ path }) => ({ __raw: { status: 200, contentType: 'image/svg+xml', body: slide(path.split('/').pop()) } }));
  api.on('/my-resources/1/preview', { success: true, pages: 3 });
  api.on('/my-resources/1/export', { __raw: { status: 200, contentType: 'application/octet-stream', body: 'deck' } });
  api.on('/my-resources/1/share-link', { success: true, url: 'https://app.pedshub.com/#share=sample', days: 30 });
  api.on('/my-resources/1', { success: true, resource: { id: 1, title: 'Croup in children', kind: 'presentation', owned: true, created_at: NOW } }, 'GET');
  api.on('/my-resources/3', { success: true, resource: { id: 3, title: 'Bronchiolitis', kind: 'presentation', owned: false, created_at: NOW } }, 'GET');
  api.on('/my-resources/3/preview', { success: true, pages: 1 });

  await page.goto('/more');
  await page.getByRole('tab', { name: 'Resources' }).click();
  await expect(page).toHaveURL(/\/resources$/);
  await expect(page.getByText('My Resources', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Back', { exact: true })).toHaveCount(0); // a tab's home
  await expect(page.getByText('Croup in children')).toBeVisible();
  await shot(page, 'resources-tab');
  await page.getByText('Croup in children').click();
  await expect(page.getByText('Page 1 of 3')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Resources' })).toBeVisible(); // pushed inside the tab: the bar stays
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PPTX' }).click();
  await download;
  expect(api.calls('/my-resources/1/export')[0].path).toContain('/my-resources/1/export');
  await page.getByRole('button', { name: 'Share link' }).click();
  await expect.poll(() => page.evaluate(() => window.__shared && (window.__shared.url || window.__shared.text || window.__shared.message))).toContain('#share=sample');
  expect(api.calls('/my-resources/1/share-link')[0].body).toEqual({ days: 30 });

  // A link straight to a resource: its page, with the list behind it to go back to.
  await page.goto('/resources/3');
  await expect(page.getByText('Bronchiolitis').filter({ visible: true }).first()).toBeVisible();
  await page.getByLabel('Back', { exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/resources(\?|$)/); // the web keeps the link's ?id on the list it opens under
  await expect(page.getByText('Croup in children')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share link' })).toHaveCount(0);
});

test('My Resources: made with the website\'s choices, followed as a job, modified, sent to Nextcloud, deleted', async ({ page, api }) => {
  const OPTIONS = { success: true, models: ['ds-deepseek-v4.1-flash'], defaultModel: 'ds-deepseek-v4.1-flash', imagesAvailable: true, nextcloudConnected: true,
    themes: [{ id: 'clinical-blue', name: 'Clinical Blue', description: 'The default.' },
      { id: 'teaching-amber', name: 'Teaching Amber', description: 'Warmer and less clinical.' }],
    formats: [{ id: 'journal-club', name: 'Journal Club', audience: 'residents presenting one paper', description: 'Why this paper, the PICO question.' }],
    webSearchAvailable: false, pubmedAvailable: true };
  let jobs = [];
  api.on('/my-resources/options', OPTIONS, 'GET');
  api.on('/my-resources/jobs', () => ({ success: true, jobs }), 'GET');
  api.on('/my-resources', { success: true, resources: [{ id: 1, title: 'Croup in children', kind: 'presentation', topic: 'croup', created_at: NOW, owned: true }] }, 'GET');
  api.on('/my-resources/generate', () => {
    jobs = [{ id: 7, topic: 'febrile seizures', kind: 'presentation', status: 'running', created_at: NOW, started_at: NOW }];
    return { success: true, job: jobs[0] };
  }, 'POST');

  await page.goto('/resources');
  await page.getByLabel('New resource').first().click();
  await page.getByLabel('Topic', { exact: true }).fill('febrile seizures');
  await page.getByText('Article', { exact: true }).click();
  await expect(page.getByLabel('Words', { exact: true })).toBeVisible();
  await expect(page.getByLabel(/^Theme:/)).toHaveCount(0); // an article has no slides to theme
  await page.getByText('Presentation', { exact: true }).click();
  await page.getByLabel('Slides', { exact: true }).fill('12');
  await expect(page.getByText('Model', { exact: true })).toHaveCount(0); // one approved model: nothing to choose
  await page.getByLabel('Theme: Clinical Blue').click();
  await expect(page.getByText('Warmer and less clinical.')).toBeVisible();
  await page.getByLabel('Teaching Amber', { exact: true }).click();
  await page.getByLabel('Session type: Free — let the model choose').click();
  await page.getByLabel('Journal Club', { exact: true }).click();
  await expect(page.getByLabel('The web', { exact: true })).toHaveCount(0); // not enabled
  await page.getByLabel('PubMed', { exact: true }).click();
  await page.getByLabel('Instructions', { exact: true }).fill('case-based');
  await page.getByRole('button', { name: 'Generate' }).click();
  await expect.poll(() => api.calls('/my-resources/generate').length).toBe(1);
  expect(api.calls('/my-resources/generate')[0].body).toMatchObject({
    topic: 'febrile seizures', kind: 'presentation', slideCount: '12', theme: 'teaching-amber', format: 'journal-club', model: 'ds-deepseek-v4.1-flash',
    useCorpus: 'true', withPubmed: 'true', withWebSearch: 'false', withImages: 'false', refinement: 'case-based',
  });
  // Back on the list, the job is followed until it lands.
  await expect(page.getByText(/^Writing… /)).toBeVisible();
  jobs = [{ ...jobs[0], status: 'done', resource_id: 2 }];
  await expect(page.getByText('Done', { exact: true })).toBeVisible({ timeout: 12_000 });
  await page.getByLabel('Dismiss febrile seizures').click();
  await expect.poll(() => api.calls('/my-resources/jobs/7').length).toBe(1);

  // The AI-designed theme is retired: not offered, and a deck made with it
  // is kept as it was made (downloads, no Modify).
  await page.getByLabel('New resource').first().click();
  await page.getByLabel('Theme: Clinical Blue').click();
  await expect(page.getByLabel('AI-designed', { exact: true })).toHaveCount(0);
  await page.getByLabel('Teaching Amber', { exact: true }).click();
  await expect(page.getByLabel(/^Session type:/)).toBeVisible();
  api.on('/my-resources/9', { success: true, resource: { id: 9, title: 'Electrolytes', kind: 'presentation', owned: true, theme: 'ai-designed', created_at: NOW } }, 'GET');
  api.on('/my-resources/9/preview', { success: true, pages: 0 });
  await page.goto('/resources/9');
  await expect(page.getByText(/retired AI-designed look and kept as it was made/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'PPTX' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Modify' })).toHaveCount(0);

  // A saved one: modify, Nextcloud, delete.
  api.on('/my-resources/1/preview', { success: true, pages: 0 });
  api.on('/my-resources/1/refine', { success: true, job: { id: 8, topic: 'croup', kind: 'refine', status: 'queued', created_at: NOW } }, 'POST');
  api.on('/my-resources/1/to-nextcloud', { success: true, path: 'PedsHub/Croup in children.pptx' }, 'POST');
  api.on('/my-resources/1', { success: true }, 'DELETE');
  api.on('/my-resources/1/shares', { success: true, people: [{ id: 41, name: 'A colleague', email: 'colleague@example.org' }] }, 'GET');
  api.on('/my-resources/1/shares/41', { success: true }, 'DELETE');
  await page.goto('/resources/1');
  await expect(page.getByText('Shared with', { exact: true })).toBeVisible();
  await expect(page.getByText('A colleague', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect.poll(() => api.calls('/my-resources/1/shares/41').filter((c) => c.method === 'DELETE').length).toBe(1);
  await page.getByRole('button', { name: 'Modify' }).click();
  await page.getByLabel('What to change', { exact: true }).fill('add a slide on steroids');
  await page.getByLabel('Add figures', { exact: true }).click();
  await page.getByRole('button', { name: 'Apply changes' }).click();
  await expect.poll(() => api.calls('/my-resources/1/refine').length).toBe(1);
  expect(api.calls('/my-resources/1/refine')[0].body).toMatchObject({ instructions: 'add a slide on steroids', withImages: 'true', useCorpus: 'true', withPubmed: 'false' });
  await page.getByRole('button', { name: 'Nextcloud' }).click();
  await expect(page.getByText('Sent to Nextcloud: PedsHub/Croup in children.pptx')).toBeVisible();
  expect(api.calls('/my-resources/1/to-nextcloud')[0].body).toEqual({ format: 'pptx' });
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Delete “Croup in children” for good?')).toBeVisible();
  await page.getByRole('button', { name: 'Delete' }).last().click();
  await expect.poll(() => api.calls('/my-resources/1').filter((c) => c.method === 'DELETE' && c.path === '/my-resources/1').length).toBe(1);
});

test('Modify on the phone: a slide picked from the deck\'s list with no pages drawn, the title slide fixed, the copy opened', async ({ page, api }) => {
  // The pages could not be drawn: the list of slides still comes from the deck.
  api.on('/my-resources', { success: true, resources: [{ id: 1, title: 'Croup in children', kind: 'presentation', has_deck: true, created_at: NOW, owned: true }] }, 'GET');
  api.on('/my-resources/1', { success: true, resource: { id: 1, title: 'Croup in children', kind: 'presentation', has_deck: true, owned: true, created_at: NOW } }, 'GET');
  api.on('/my-resources/1/preview', { __raw: { status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Could not render a preview. Download the file instead.' }) } });
  api.on('/my-resources/1/shares', { success: true, people: [] }, 'GET');
  api.on('/my-resources/options', { success: true, models: ['m'], defaultModel: 'm', themes: [], formats: [] }, 'GET');
  api.on('/my-resources/1/edits', { success: true, copy: false, source: null, versions: 0, changed: [], slides: [
    { slide: -1, heading: 'Croup in children: assessment and treatment in the emergency department' },
    { slide: 0, heading: 'Definition' }, { slide: 1, heading: 'Severity' }, { slide: 2, heading: 'Treatment' }],
    flags: [{ slide: -1, kind: 'overflow', says: 'Text runs past its box' }] }, 'GET');
  let jobs = [];
  api.on('/my-resources/jobs', () => ({ success: true, jobs }), 'GET');
  api.on('/my-resources/1/refine', ({ body }) => {
    jobs = [{ id: 8, topic: 'croup', kind: 'refine', status: 'running', resource_id: 1, created_at: NOW }];
    return { success: true, job: { ...jobs[0], status: 'queued' }, sent: body };
  }, 'POST');
  // The copy the fix made, once its job is done.
  api.on('/my-resources/70', { success: true, resource: { id: 70, title: 'Croup in children (edited)', kind: 'presentation', has_deck: true, owned: true, created_at: NOW } }, 'GET');
  api.on('/my-resources/70/preview', { success: true, pages: 0 });
  api.on('/my-resources/70/shares', { success: true, people: [] }, 'GET');

  await page.goto('/resources/1');
  await page.getByRole('button', { name: 'Modify' }).click();
  await page.getByRole('button', { name: 'Slide', exact: true }).click();
  // Opens on the first slide after the title.
  await expect(page.getByRole('radio', { name: '2 · Definition' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: /^1 · Croup in children/ }).click();
  await expect(page.getByText('Slide 1: Text runs past its box')).toBeVisible();
  await shot(page, 'resources-modify-slide-picker');
  await page.getByRole('button', { name: 'Fix it' }).click();
  await expect.poll(() => api.calls('/my-resources/1/refine').length).toBe(1);
  expect(api.calls('/my-resources/1/refine')[0].body).toEqual({ fix: -1, model: '' });
  // Followed until done: the screen moves to the copy, the original untouched.
  jobs = [{ ...jobs[0], status: 'done', result: { resource: { id: 70, title: 'Croup in children (edited)' }, copiedFrom: 1, changed: [-1] } }];
  await expect(page).toHaveURL(/\/resources\/70$/, { timeout: 15_000 });
  await expect(page.getByText('Saved as “Croup in children (edited)”')).toBeVisible();
  await shot(page, 'resources-modify-copy-opened');

  // A slide's change sends that slide.
  api.on('/my-resources/70/edits', { success: true, copy: true, source: 1, versions: 0, changed: [-1], flags: [], slides: [
    { slide: -1, heading: 'Croup in children' }, { slide: 0, heading: 'Definition' }] }, 'GET');
  api.on('/my-resources/70/refine', { success: true, job: { id: 9, topic: 'croup', kind: 'refine', status: 'queued', created_at: NOW } }, 'POST');
  await page.getByRole('button', { name: 'Modify' }).click();
  await page.getByRole('button', { name: 'Slide', exact: true }).click();
  await expect(page.getByRole('radio', { name: '1 · Croup in children, changed' })).toBeVisible();
  await page.getByLabel('What to change', { exact: true }).fill('make it a table');
  await page.getByRole('button', { name: 'Apply changes' }).click();
  await expect.poll(() => api.calls('/my-resources/70/refine').length).toBe(1);
  expect(api.calls('/my-resources/70/refine')[0].body).toMatchObject({ instructions: 'make it a table', slide: 0 });
});

test('My files: uploaded one request a file, followed while read, refused files said, deleted, and chosen when making a resource', async ({ page, api }) => {
  const usage = { files: 1, bytes: 2_500_000, maxFiles: 50, maxBytes: 314572800, maxFileBytes: 20971520, unlimited: false };
  const READY = { id: 'u1', name: 'Bronchiolitis guideline.pdf', kind: 'pdf', bytes: 2_500_000, status: 'ready', error: null, notice: 'Only the first 500 of 812 pages were read.', pages: 500, chunks: 900, pictures: 3, created_at: NOW, updated_at: NOW };
  let uploads = [READY];
  let posts = 0;
  api.on('/my-resources/uploads', () => ({ uploads, usage: { ...usage, files: uploads.length }, accept: ['.pdf', '.docx', '.pptx', '.txt'] }), 'GET');
  api.on('/my-resources/uploads', () => {
    posts++;
    if (posts === 2) return { __raw: { status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'You have 50 files, the most kept. Delete one first.', code: 'UPLOAD_QUOTA' }) } };
    const u = { ...READY, id: 'u2', name: 'Croup slides.pptx', kind: 'pptx', status: 'processing', notice: null, pages: null, chunks: null, pictures: null };
    uploads = [u, ...uploads];
    return { success: true, uploads: [u] };
  }, 'POST');
  api.on('/my-resources/uploads/u1', { success: true }, 'DELETE');
  api.on('/my-resources', { success: true, resources: [] }, 'GET');
  api.on('/my-resources/jobs', { success: true, jobs: [] }, 'GET');

  await page.goto('/resources');
  await expect(page.getByText('1 ready')).toBeVisible();
  await page.getByText('My files', { exact: true }).click();
  await expect(page.getByText('Bronchiolitis guideline.pdf')).toBeVisible();
  await expect(page.getByText('Ready · 500 pages · 3 pictures')).toBeVisible();
  await expect(page.getByText('Only the first 500 of 812 pages were read.')).toBeVisible();
  await expect(page.getByText('1 of 50 files · 2.4 MB of 300 MB')).toBeVisible();

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload files' }).click();
  await (await chooser).setFiles([
    { name: 'Croup slides.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: Buffer.from('PK slides') },
    { name: 'Second.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') },
    { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('jpg') },
  ]);
  // The picture is refused before sending; the other two go one request each; the server refuses one.
  await expect(page.getByText('"photo.jpg" is not a PDF, Word (.docx), PowerPoint (.pptx) or text (.txt) file.')).toBeVisible();
  await expect(page.getByText('You have 50 files, the most kept. Delete one first.')).toBeVisible();
  expect(api.calls('/my-resources/uploads').filter((c) => c.method === 'POST').length).toBe(2);
  await expect(page.getByText('Reading…')).toBeVisible();
  await page.screenshot({ path: __dirname + '/results/my-files.png' });
  // Followed while it is read.
  uploads = uploads.map((u) => (u.id === 'u2' ? { ...u, status: 'ready', pages: 14, chunks: 30, pictures: 0 } : u));
  await expect(page.getByText('Ready · 14 pages')).toBeVisible({ timeout: 10_000 });

  await page.getByLabel('Delete Bronchiolitis guideline.pdf').click();
  await expect(page.getByText('Delete "Bronchiolitis guideline.pdf"?')).toBeVisible();
  await page.getByRole('button', { name: 'Delete' }).last().click();
  await expect.poll(() => api.calls('/my-resources/uploads/u1').filter((c) => c.method === 'DELETE').length).toBe(1);

  // Chosen when making a resource, sent as `uploads`; its job says what it drew on.
  uploads = [{ ...uploads[0] }, { ...READY, id: 'u3', name: 'Still reading.docx', kind: 'docx', status: 'processing', pages: null, pictures: null }];
  let jobs = [];
  api.on('/my-resources/options', { success: true, models: ['m'], defaultModel: 'm', imagesAvailable: false, nextcloudConnected: false, themes: [], formats: [], webSearchAvailable: false, pubmedAvailable: false }, 'GET');
  api.on('/my-resources/jobs', () => ({ success: true, jobs }), 'GET');
  api.on('/my-resources/generate', () => {
    jobs = [{ id: 9, topic: 'croup', kind: 'presentation', status: 'done', resource_id: 4, created_at: NOW, result: { searches: [], deckNotices: [], uploads: { used: true, files: 1, passages: 6, pictures: 1 } } }];
    return { success: true, job: jobs[0] };
  }, 'POST');
  await page.goto('/resources');
  await page.getByLabel('New resource').first().click();
  await page.getByLabel('Topic', { exact: true }).fill('croup');
  await expect(page.getByText('Reading…')).toBeVisible();
  await page.getByLabel('Croup slides.pptx', { exact: true }).click();
  await page.screenshot({ path: __dirname + '/results/new-with-my-files.png' });
  await page.getByRole('button', { name: 'Generate' }).click();
  await expect.poll(() => api.calls('/my-resources/generate').length).toBe(1);
  expect(api.calls('/my-resources/generate')[0].body).toMatchObject({ topic: 'croup', uploads: ['u2'] });
  // Back on the list (the job list is asked again), the finished job says what it drew on.
  await expect(page.getByText('Drew on 6 passages from your 1 file; 1 picture placed on slides.')).toBeVisible();
});

test('the website\'s eight note types, in its groups: each with its own capture button', async ({ page, api }) => {
  api.on('/encounters/saved', { success: true, encounters: [] }, 'GET');
  await page.goto('/scribe');
  await page.getByLabel('Note: Encounter HPI. Change').click();
  for (const t of ['encounter', 'dictation', 'ed', 'hospital', 'chart', 'soap', 'wellvisit', 'sickvisit']) await expect(page.getByTestId(`note-type-${t}`)).toBeVisible();
  await page.getByTestId('note-type-ed').click();
  await expect(page.getByLabel('Note: ED Encounter. Change')).toBeVisible();
  await expect(page.getByLabel('Listen In', { exact: true })).toBeVisible();
  await page.getByLabel('Note: ED Encounter. Change').click();
  await page.getByTestId('note-type-hospital').click();
  await page.getByLabel('New Hospital Course', { exact: true }).click();
  // Its note page, with its documents (the phone shows the native page itself, not a website page).
  await expect(page.getByText('H&P (Admission Note)', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Write the hospital course', { exact: true })).toBeVisible();
});

test('More no longer offers Diagrams, Docs or Settings and templates — those stay on the desktop', async ({ page, api }) => {
  api.on('/auth/me', { success: true, user: { id: 9, email: 'doc@example.org', name: 'Doc', role: 'admin' } }, 'GET');
  await page.goto('/more');
  await expect(page.getByText('Diagrams', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Docs', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Settings and templates', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Open on the web', { exact: true })).toHaveCount(0);
});

test.describe('reference tools that ship with the app', () => {
  test('quick calculators: 3 years gives the web\'s weight, tube and doses', async ({ page }) => {
    await page.goto('/tools/calculators');
    await page.getByLabel('Age', { exact: true }).fill('3');
    const t = await text(page);
    for (const v of ['14 kg', 'APLS', 'Estimated weight: 14 kg']) expect(t).toContain(v);
    // The website's Bedside Airway numbers for a 3-year-old: real half tube sizes.
    for (const v of ['5 mm', '4.5 mm', '15 cm']) expect(t).toContain(v);
    expect(t).toContain('21 mg'); // ketamine 1.5 mg/kg of the estimated 14 kg
    await page.getByLabel('Weight', { exact: true }).fill('20');
    await page.getByLabel('Burned area', { exact: true }).fill('10');
    const u = await text(page);
    expect(u).toContain('800 mL'); // Parkland 4 × 20 × 10
  });

  test('vital signs, equipment, exam guide and milestones open with their tables', async ({ page }) => {
    await page.goto('/tools/vitals');
    await expect(page.getByText('Heart rate, awake')).toBeVisible();
    await page.goto('/tools/equipment');
    await expect(page.getByText('Equipment sizes')).toBeVisible();
    await page.goto('/tools/exam');
    await expect(page.getByText('Exam guide')).toBeVisible();
    await page.goto('/tools/milestones');
    await expect(page.getByText('Milestones', { exact: true })).toBeVisible();
    expect((await text(page)).length).toBeGreaterThan(200);
  });

  test('pagers & extensions: grouped by place, searchable, a tap calls', async ({ page, api }) => {
    api.on('/extensions', { success: true, items: [
      { id: 1, location: 'NICU', name: 'Charge nurse', number: '4410', type: 'phone', notes: null },
      { id: 2, location: 'ED', name: 'Resus bay', number: '2210', type: 'phone', notes: 'Paeds side' },
    ] });
    await page.goto('/tools/extensions');
    await expect(page.getByText('NICU', { exact: true })).toBeVisible();
    await expect(page.getByText('ED', { exact: true })).toBeVisible();
    await page.getByPlaceholder('Search names, places, numbers').fill('resus');
    await expect(page.getByText('NICU', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Call Resus bay 2210')).toBeVisible();
  });
});
