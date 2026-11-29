// Figures the assistant draws (draw_figure): the done event brings each as
// PNGs the server rendered; the answer shows them under its text at their
// own aspect ratio, a screen reader reads each by its title and alt text,
// a tap opens it full screen where a double tap (or a pinch) zooms. The
// saved chat is sent each figure as {spec} only, and the next question's
// history each as {type, title, alt}. A saved chat restores them from GET,
// and an older answer's picture job (imageJobs) shows as before.
//
// The figures here are tiny PNGs. With FIGURES_JSON set to a file of real
// figures as the server sends them (a JSON array of four: the croup pair,
// then the jaundice pair) and SHOTS_DIR set, the last test shows those and
// writes screenshots (tools-app-<scheme>-*.png; the scheme is the browser's,
// FIGURES_SCHEME=dark, which the app follows only in a build whose
// userInterfaceStyle is "automatic").
const fs = require('fs');
const { test, expect, sse } = require('./fixtures');
const H = require('./chat-helpers');

test.use({ viewport: { width: 393, height: 852 } });

// A 1×1 PNG, and another for the dark scheme.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_DARK = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const JOB = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

const figure = (type, title, alt, width, height) => ({
  type, title, alt, width, height, form: 'svg', svg: '<svg/>', svg_dark: '<svg/>',
  spec: { type, title, alt, spec: { drawn: type } }, png: PNG, png_dark: PNG_DARK,
});
const CHART = figure('line_chart', 'Bilirubin against the phototherapy line', 'Line chart: the baby crosses the threshold at 44 hours.', 400, 300);
const FLOW = figure('mermaid', 'Jaundice: what next', 'Flowchart: measure, plot, treat above the line.', 400, 560);
const ANSWER = 'Plot the level by age in hours [1].\n\nThe chart shows this baby crossing the line.';

test.beforeEach(async ({ api }) => {
  H.signedInAs(api);
  api.on('/clinical-assistant/status', { success: true, chatModel: 'gpt-4.1', allowedChatModels: ['gpt-4.1'] });
  H.chatServer(api);
  api.on('/clinical-assistant/chats', ({ body }) => ({ success: true, id: body.id || 501, title: 'Neonatal jaundice' }), 'POST');
});

const box = (page) => page.getByLabel('Question', { exact: true });
const saves = (api) => api.calls('/clinical-assistant/chats').filter((c) => c.method === 'POST');
const asked = (api) => api.calls('/clinical-assistant/chat/stream');

/** The answer with figures, as the server streams it when the model draws. */
const drawn = (figures, answer = ANSWER, first = 'Plot the level by age in hours [1].') => sse([
  ['status', { message: 'Sources checked; preparing answer...' }],
  ['sources', { sources: H.SOURCES.slice(0, 1) }],
  ['status', { message: 'Generating answer...' }],
  ['token', { token: first }],
  ['status', { message: 'Drawing a figure…' }],
  ['token', { token: '\n\n' }],
  ['token', { token: answer.slice(first.length + 2) }],
  ['done', { answer, sources: H.SOURCES.slice(0, 1), imageJobs: [], figures }],
]);

test('an answer\'s figures show under it at their own shape, read by title and alt; saved as {spec}, recalled to the next question as {type, title, alt}', async ({ page, api }) => {
  api.on('/clinical-assistant/chat/stream', drawn([CHART, FLOW]));
  await page.goto('/');
  await box(page).fill('Term baby, jaundiced at 44 hours. Phototherapy?');
  await page.getByLabel('Send').click();
  await expect(page.getByText('The chart shows this baby crossing the line.')).toBeVisible();

  const figures = page.getByTestId('figure-image');
  await expect(figures).toHaveCount(2);
  await expect(figures.nth(0)).toHaveAttribute('aria-label', `${CHART.title}. ${CHART.alt}`);
  await expect(figures.nth(1)).toHaveAttribute('aria-label', `${FLOW.title}. ${FLOW.alt}`);
  // Each takes the answer's width, at its own aspect ratio; the light PNG (the app is light).
  for (const [i, f] of [[0, CHART], [1, FLOW]]) {
    const b = await figures.nth(i).boundingBox();
    expect(Math.abs(b.width / b.height - f.width / f.height)).toBeLessThan(0.03);
    expect(b.width).toBeGreaterThan(330);
    const src = await figures.nth(i).locator('img').getAttribute('src');
    expect(src).toBe(`data:image/png;base64,${PNG}`);
  }

  await expect.poll(() => saves(api).length).toBe(1);
  const saved = saves(api)[0].body.messages[1];
  expect(saved.figures).toEqual([{ spec: CHART.spec }, { spec: FLOW.spec }]);
  expect(JSON.stringify(saves(api)[0].body)).not.toContain(PNG);

  api.on('/clinical-assistant/chat/stream', H.answer('Recheck in 6 hours.'));
  await box(page).fill('And when do I recheck?');
  await page.getByLabel('Send').click();
  await expect(page.getByText('Recheck in 6 hours.')).toBeVisible();
  const history = asked(api)[1].body.history;
  expect(history).toEqual([
    { role: 'user', content: 'Term baby, jaundiced at 44 hours. Phototherapy?' },
    { role: 'assistant', content: ANSWER, figures: [
      { type: CHART.type, title: CHART.title, alt: CHART.alt },
      { type: FLOW.type, title: FLOW.title, alt: FLOW.alt },
    ] },
  ]);
  await expect(figures).toHaveCount(2);
});

test('a tap opens the figure full screen; a double tap zooms it and another fits it again; a tap at fit closes it', async ({ page, api }) => {
  api.on('/clinical-assistant/chat/stream', drawn([CHART]));
  await page.goto('/');
  await box(page).fill('Phototherapy?');
  await page.getByLabel('Send').click();
  await page.getByTestId('figure-image').click();
  const viewer = page.getByTestId('image-viewer');
  await expect(viewer).toBeVisible();
  const zoomable = page.getByTestId('zoomable-image');
  await expect(zoomable).toHaveAttribute('aria-label', `${CHART.title}. ${CHART.alt}`);
  await expect(zoomable).toHaveAttribute('aria-valuetext', 'Fit to screen');
  await expect(viewer.getByLabel('Share')).toHaveCount(0);
  await zoomable.dblclick();
  await expect(zoomable).toHaveAttribute('aria-valuetext', 'Zoomed in');
  // Zoomed, a single tap does not close it.
  await zoomable.click();
  await page.waitForTimeout(500);
  await expect(viewer).toBeVisible();
  await zoomable.dblclick();
  await expect(zoomable).toHaveAttribute('aria-valuetext', 'Fit to screen');
  await page.waitForTimeout(400);
  await zoomable.click();
  await expect(viewer).toHaveCount(0);
  // × closes it too.
  await page.getByTestId('figure-image').click();
  await page.getByLabel('Close figure').click();
  await expect(page.getByTestId('image-viewer')).toHaveCount(0);
});

test('a saved chat brings its figures back from GET; an older answer\'s picture job shows as before', async ({ page, api }) => {
  H.savedChat(api, 32, 'Febrile neonate workup at 21 days', [
    { role: 'user', content: 'Draw the jaundice chart' },
    { role: 'assistant', content: 'Here it is.', figures: [CHART] },
    { role: 'user', content: 'And a picture of a jaundiced baby' },
    { role: 'assistant', content: 'Here is the picture.', imageJobs: [{ jobId: JOB }] },
  ]);
  api.on('/clinical-assistant/image/jobs/', () => ({ success: true, jobId: JOB, status: 'done', imageUrl: `/api/generated-images/${JOB}` }), 'GET');
  api.on('/generated-images/', { __raw: { status: 200, contentType: 'image/png', body: Buffer.from(PNG, 'base64') } });
  await page.goto('/');
  await page.getByLabel('Open chats').click();
  await page.getByTestId('chat-row-32').click();
  await expect(page.getByText('Here is the picture.')).toBeVisible();
  await expect(page.getByTestId('figure-image')).toHaveCount(1);
  await expect(page.getByTestId('figure-image')).toHaveAttribute('aria-label', `${CHART.title}. ${CHART.alt}`);
  await expect(page.getByLabel('Generated image')).toHaveCount(1);
  // The old picture still opens in the viewer with Share, as before.
  await page.getByLabel('Generated image').click();
  await expect(page.getByTestId('image-viewer').getByLabel('Share')).toBeVisible();
});

// ── Screenshots of real figures (FIGURES_JSON and SHOTS_DIR) ─────────────
const REAL = process.env.FIGURES_JSON && process.env.SHOTS_DIR ? JSON.parse(fs.readFileSync(process.env.FIGURES_JSON, 'utf8')) : null;
const SCHEME = process.env.FIGURES_SCHEME === 'dark' ? 'dark' : 'light';

test.describe('screenshots', () => {
  test.skip(!REAL, 'FIGURES_JSON and SHOTS_DIR are not set');
  test.use({ colorScheme: SCHEME });

  test('two answers, each with two figures, and one enlarged', async ({ page, api }) => {
    const shot = (name) => H.shot(page, `tools-app-${SCHEME}-${name}`);
    api.on('/clinical-assistant/chats', ({ body }) => ({ success: true, id: body.id || 501, title: 'Croup and neonatal jaundice' }), 'POST');
    const croup = 'Croup is swelling of the larynx and the trachea just below the vocal cords, the subglottis [1]. That narrowing is what makes the stridor.\n\nGrade it at the bedside: stridor at rest is at least moderate croup [1].';
    const jaundice = 'Plot every level on the treatment chart by age in hours, not days [1]. This baby is above the phototherapy line at 48 hours, so start phototherapy now and recheck in 4 to 6 hours.';
    api.on('/clinical-assistant/chat/stream', drawn(REAL.slice(0, 2), croup, croup.split('\n\n')[0]));
    await page.goto('/');
    await box(page).fill('What is croup, and how do I grade it?');
    await page.getByLabel('Send').click();
    await expect(page.getByTestId('figure-image')).toHaveCount(2);
    await page.waitForTimeout(600);
    await shot('1-croup-answer');
    await page.getByTestId('figure-image').nth(1).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot('2-croup-figures');

    api.on('/clinical-assistant/chat/stream', drawn(REAL.slice(2, 4), jaundice, jaundice));
    await box(page).fill('Term baby, bilirubin 240 at 48 hours. Phototherapy?');
    await page.getByLabel('Send').click();
    await expect(page.getByTestId('figure-image')).toHaveCount(4);
    await page.waitForTimeout(600);
    await shot('3-jaundice-answer');
    await page.getByTestId('figure-image').nth(3).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot('4-jaundice-figures');

    await page.getByTestId('figure-image').nth(2).click();
    await expect(page.getByTestId('image-viewer')).toBeVisible();
    await page.waitForTimeout(500);
    await shot('5-enlarged');
    await page.getByTestId('zoomable-image').dblclick({ position: { x: 120, y: 420 } });
    await page.waitForTimeout(600);
    await shot('6-enlarged-zoomed');
  });
});

// ── The stage: + in the viewer opens the picture edge to edge, to 8x ─────
test('+ opens the figure on the stage, which zooms (double tap, wheel) and ignores a stray tap; its × goes back to the viewer', async ({ page, api }) => {
  api.on('/clinical-assistant/chat/stream', drawn([CHART]));
  await page.goto('/');
  await box(page).fill('Phototherapy?');
  await page.getByLabel('Send').click();
  await page.getByTestId('figure-image').click();
  const viewer = page.getByTestId('image-viewer');
  await viewer.getByLabel('Zoom in').click();
  const stage = page.getByTestId('stage-image');
  await expect(stage).toBeVisible();
  await expect(stage).toHaveAttribute('aria-label', `${CHART.title}. ${CHART.alt}`);
  await expect(stage).toHaveAttribute('aria-valuetext', 'Fit to screen');
  // A single tap at fit does not close the stage (it would in the viewer).
  await stage.click();
  await page.waitForTimeout(500);
  await expect(stage).toBeVisible();
  await stage.dblclick();
  await expect(stage).toHaveAttribute('aria-valuetext', 'Zoomed in');
  await stage.dblclick();
  await expect(stage).toHaveAttribute('aria-valuetext', 'Fit to screen');
  // A wheel turned up zooms in, and down again fits.
  const b = await stage.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.wheel(0, -400);
  await expect(stage).toHaveAttribute('aria-valuetext', 'Zoomed in');
  await page.mouse.wheel(0, 2000);
  await expect(stage).toHaveAttribute('aria-valuetext', 'Fit to screen');
  // × on the stage is "Close", and goes back to the viewer, not the chat.
  await page.getByTestId('image-stage').getByLabel('Close', { exact: true }).click();
  await expect(page.getByTestId('image-stage')).toHaveCount(0);
  await expect(viewer).toBeVisible();
  // Closed from the viewer and opened again, it opens as the viewer, not the stage.
  await page.getByLabel('Close figure').click();
  await page.getByTestId('figure-image').click();
  await expect(page.getByTestId('image-viewer')).toBeVisible();
  await expect(page.getByTestId('image-stage')).toHaveCount(0);
});

test('a picture in an answer\'s text opens in the viewer, with + for the stage', async ({ page, api }) => {
  const text = `The rash looks like this:\n\n![Target lesions on the palm](data:image/png;base64,${PNG})\n\nIt fades in a week.`;
  api.on('/clinical-assistant/chat/stream', H.answer(text));
  await page.goto('/');
  await box(page).fill('Erythema multiforme?');
  await page.getByLabel('Send').click();
  await page.getByRole('img', { name: 'Target lesions on the palm' }).click();
  await expect(page.getByTestId('image-viewer')).toBeVisible();
  await page.getByLabel('Zoom in').click();
  await expect(page.getByTestId('stage-image')).toHaveAttribute('aria-label', 'Target lesions on the palm');
});

// Screenshots of the viewer and the stage (STAGE_PNG, a file of a base64
// PNG of a real-sized figure, and SHOTS_DIR), at phone and desktop width.
const STAGE_PNG = process.env.STAGE_PNG && process.env.SHOTS_DIR ? fs.readFileSync(process.env.STAGE_PNG, 'utf8').trim() : null;
test.describe('stage screenshots', () => {
  test.skip(!STAGE_PNG, 'STAGE_PNG and SHOTS_DIR are not set');
  for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
    test(`the viewer with + and the stage zoomed, ${name}`, async ({ page, api }) => {
      await page.setViewportSize({ width, height });
      const big = { ...CHART, width: 1200, height: 800, png: STAGE_PNG, png_dark: STAGE_PNG };
      api.on('/clinical-assistant/chat/stream', drawn([big]));
      await page.goto('/');
      await box(page).fill('Term baby, jaundiced at 44 hours. Phototherapy?');
      await page.getByLabel('Send').click();
      await page.getByTestId('figure-image').click();
      await page.waitForTimeout(500);
      await H.shot(page, `stage-${name}-1-viewer`);
      await page.getByLabel('Zoom in').click();
      await page.waitForTimeout(400);
      await H.shot(page, `stage-${name}-2-stage`);
      const b = await page.getByTestId('stage-image').boundingBox();
      await page.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.42);
      for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -250);
      await page.waitForTimeout(400);
      await H.shot(page, `stage-${name}-3-zoomed`);
    });
  }
});
