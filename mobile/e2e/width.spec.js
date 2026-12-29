// A window that changes width with a screen open: a folding iPhone opened,
// turned, put beside another app and closed again. What was being done stays
// as it was, and nothing is wider than the screen. The sizes are the iPhone
// Duo's own (its two displays at 3 pixels a point).
const fs = require('fs');
const { test, expect } = require('./fixtures');
const { chooseNote, scribeServer } = require('./scribe-helpers');
const { chatServer, signedInAs } = require('./chat-helpers');

const SIZES = {
  closed: { width: 466, height: 678 },
  open: { width: 951, height: 669 },
  turned: { width: 669, height: 951 },
  beside: { width: 470, height: 669 },
};

// The clock's strip down one side: closed and open on the right, beside
// another app on either side; turned, the bar is along the top.
const STRIP = 84;
const EDGES = {
  closed: { top: 0, right: STRIP, bottom: 21, left: 0 },
  open: { top: 0, right: STRIP, bottom: 21, left: 0 },
  turned: { top: 30, right: 0, bottom: 21, left: 0 },
  beside: { top: 0, right: 0, bottom: 21, left: STRIP },
};

/** The window at one of the sizes, with the edges the phone keeps for itself. */
async function pose(page, size) {
  page.edges ||= await page.context().newCDPSession(page);
  await page.setViewportSize(SIZES[size]);
  await page.edges.send('Emulation.setSafeAreaInsetsOverride', { insets: EDGES[size] });
  await page.waitForTimeout(400);
}

/** Words and buttons under the clock (as measured on the simulator: 20 to 157 points down the strip). */
const underClock = (page, size) => page.evaluate(({ edges }) => {
  const box = edges.top ? { l: 0, r: innerWidth, t: 0, b: edges.top }
    : { l: edges.left ? 0 : innerWidth - edges.right, r: edges.left || innerWidth, t: 20, b: 157 };
  const found = [];
  for (const e of document.querySelectorAll('*')) {
    const words = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!words && !e.matches('[role=button], button, input, textarea')) continue;
    const r = e.getBoundingClientRect();
    const l = Math.max(r.left, box.l), rr = Math.min(r.right, box.r), t = Math.max(r.top, box.t), b = Math.min(r.bottom, box.b);
    if (rr - l < 2 || b - t < 2) continue;
    const on = document.elementFromPoint((l + rr) / 2, (t + b) / 2);
    if (on && (e.contains(on) || on.contains(e) && on.closest('[role=button]'))) found.push((e.getAttribute('aria-label') || e.textContent).slice(0, 60));
  }
  return found;
}, { edges: EDGES[size] });
const NOW = '2026-10-04T08:00:00Z';

test.beforeAll(() => fs.mkdirSync(`${__dirname}/results-shots`, { recursive: true }));
test.use({ viewport: SIZES.closed });

/** Opens, turns, halves and closes the phone, checking each time. */
async function fold(page, name, check) {
  for (const size of ['open', 'turned', 'beside', 'closed']) {
    await pose(page, size);
    await check(size);
    expect(await underClock(page, size), `${name} ${size}: under the clock`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name} ${size}: wider than the screen`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${__dirname}/results-shots/width-${name}-${size}.png` });
  }
}

test('a half-filled calculator keeps what was typed', async ({ page }) => {
  await page.goto('/tools/calc/bp');
  const field = (label) => page.getByLabel(label, { exact: true }).last();
  await field('Age').fill('10'); await field('Height').fill('140'); await field('Systolic').fill('120');
  await fold(page, 'calculator', async () => {
    await expect(field('Age')).toHaveValue('10');
    await expect(field('Height')).toHaveValue('140');
    await expect(field('Systolic')).toHaveValue('120');
  });
});

test('a Scribe recording goes on, and comes back whole', async ({ page, api }) => {
  scribeServer(api, { transcript: '4 year old with 2 days of fever and ear pain, right TM bulging' });
  await page.goto('/scribe');
  await chooseNote(page, 'Dictation HPI');
  await page.getByLabel('Start Dictation', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await fold(page, 'recording', () => expect(page.getByTestId('recorder-card')).toContainText('RECORDING'));
  expect(api.calls('/transcribe')).toHaveLength(0);
  await page.getByLabel('Stop and transcribe', { exact: true }).last().click();
  await expect(page.getByLabel(/^(Transcript|Dictation|Input)$/)).toHaveValue(/TM bulging/);
  expect(api.calls('/transcribe')).toHaveLength(1);
});

test('a resource stays on the page being read', async ({ page, api }) => {
  const slide = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#fff"/><text x="60" y="200" font-size="60">Slide ${n}</text></svg>`;
  api.on('/my-resources/1/preview/', ({ path }) => ({ __raw: { status: 200, contentType: 'image/svg+xml', body: slide(path.split('/').pop()) } }));
  api.on('/my-resources/1/preview', { success: true, pages: 5 });
  api.on('/my-resources/1', { success: true, resource: { id: 1, title: 'Croup in children', kind: 'presentation', owned: true, created_at: NOW } }, 'GET');
  await page.goto('/resources/1');
  await expect(page.getByText('Page 1 of 5')).toBeVisible();
  const third = page.getByRole('img', { name: 'Page 3 of 5' });
  await expect(page.getByRole('img', { name: 'Page 1 of 5' })).toHaveCount(1);
  // Swiped to the third page. A browser does not tell the list that a swipe has ended, as a phone does: told here.
  await page.evaluate(() => {
    const image = document.querySelector('img[alt="Page 1 of 5"], [aria-label="Page 1 of 5"]');
    let box = image.parentElement;
    while (box && box.scrollWidth <= box.clientWidth + 10) box = box.parentElement;
    const x = 2 * window.innerWidth;
    box.scrollTo({ left: x });
    let fiber = box[Object.keys(box).find((k) => k.startsWith('__reactFiber$'))];
    while (fiber && !fiber.memoizedProps?.onMomentumScrollEnd) fiber = fiber.return;
    fiber.memoizedProps.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x, y: 0 }, contentSize: { width: box.scrollWidth, height: 1 }, layoutMeasurement: { width: window.innerWidth, height: 1 } } });
  });
  await expect(page.getByText('Page 3 of 5')).toBeVisible();
  await fold(page, 'resource', async (size) => {
    await expect(page.getByText('Page 3 of 5')).toBeVisible();
    // The page starts where the clock's strip ends.
    const { left } = EDGES[size];
    await expect.poll(async () => Math.round((await third.boundingBox())?.x ?? 9999)).toBeLessThan(left + 40);
    expect((await third.boundingBox()).x).toBeGreaterThanOrEqual(left);
  });
});

test('a question being typed to the assistant stays', async ({ page, api }) => {
  signedInAs(api); chatServer(api);
  await page.goto('/');
  const box = page.locator('textarea').last();
  await box.fill('Febrile neonate at 14 days: which');
  await fold(page, 'assistant', () => expect(page.locator('textarea').last()).toHaveValue('Febrile neonate at 14 days: which'));
});

for (const [name, path] of [['tools', '/tools'], ['scribe', '/scribe'], ['more', '/more'], ['vaccines', '/tools/vaccines'], ['bedside', '/tools/bedside'], ['growth', '/tools/calc/growth']]) {
  test(`${name} fits every size`, async ({ page, api }) => {
    signedInAs(api);
    await page.goto(path);
    await page.waitForTimeout(800);
    await fold(page, name, async () => {});
  });
}
