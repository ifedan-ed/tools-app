// The QR scanner of "Approve a sign-in", with the phone's camera replaced by
// a stand-in (src/lib/qrCamera.web.ts): the test says what the person
// answers when the camera is asked for, and what it reads. Reading a real
// code takes a real phone. Pictures in e2e/results-shots/qr-scan/.
const { test, expect } = require('./fixtures');

const DIR = __dirname + '/results-shots/qr-scan/';
const REQUEST = { words: 'mint pine', browser: 'Chrome on Windows', ip: '203.0.113.7', same_network: true, created_at: '2026-12-22T10:00:00Z', expires_in: 100 };
const YES = { granted: true, canAskAgain: true };
const NOT_YET = { granted: false, canAskAgain: true };
const NEVER = { granted: false, canAskAgain: false };

const shot = (page, name) => page.screenshot({ path: `${DIR}${name}.png` });
const phone = (page) => page.evaluate(() => ({ asked: window.testCamera.asked, on: !!window.testCamera.on, torch: !!window.testCamera.torch }));
const scan = (page, text) => page.evaluate((t) => window.testCamera.scan(t), text);
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** A phone with a camera, and what the person answers when it is asked for. */
async function camera(context, answer, permission = NOT_YET) {
  await context.addInitScript(([p, a]) => { window.testCamera = { permission: p, answer: a, asked: 0 }; }, [permission, answer]);
}

/** React Native scales text by the phone's text size; the browser build does
 * not, so the test multiplies what is drawn. */
async function textSize(page, times) {
  await page.evaluate((by) => {
    // What was scaled on the screen before (the title) is not scaled again.
    const sized = [...document.querySelectorAll('div, span, input')].filter((el) => !el.dataset.scaled).map((el) => [el, getComputedStyle(el)]).map(([el, s]) => [el, parseFloat(s.fontSize), parseFloat(s.lineHeight)]);
    for (const [el, size, line] of sized) {
      const most = el.tagName === 'INPUT' ? Math.min(by, 1.6) : by;
      el.dataset.scaled = '1';
      el.style.fontSize = `${size * most}px`;
      if (line) el.style.lineHeight = `${line * most}px`;
    }
  }, times);
}

test('scanned from More: another QR is refused and the camera carries on; the right one waits for Approve', async ({ page, context, api }) => {
  await camera(context, YES);
  api.on('/auth/signin/qr/inspect', REQUEST, 'POST');
  api.on('/auth/signin/qr/answer', { status: 'approved' }, 'POST');
  await page.goto('/more');
  await expect(page.getByText('Sign a computer in with this phone')).toBeVisible();
  await shot(page, '1-more');
  await page.getByText('Approve a sign-in').click();
  await expect(button(page, 'Scan the QR code')).toBeVisible();
  await expect(page.getByTestId('approve-code')).toBeVisible();
  await shot(page, '2-approve');
  expect(await phone(page), 'the camera is asked for only when Scan is pressed').toEqual({ asked: 0, on: false, torch: false });

  await button(page, 'Scan the QR code').click();
  await expect(page.getByTestId('camera')).toBeVisible();
  expect(await phone(page)).toEqual({ asked: 1, on: true, torch: false });
  await shot(page, '3-scanning');
  await button(page, 'Turn the light on').click();
  await expect(button(page, 'Turn the light off')).toBeVisible();
  expect((await phone(page)).torch).toBe(true);

  for (const other of ['https://evil.test/login', 'https://pedshub.com/qr#XKX74N6F', 'XKX74N6F', 'pedai://qr/%zz']) await scan(page, other);
  await expect(page.getByTestId('scan-wrong')).toHaveText(/not a PedsHub Tools sign-in code/);
  await expect(page.getByTestId('camera')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/approve-signin');
  expect(api.calls('/auth/signin/qr')).toEqual([]);
  await shot(page, '4-another-code');

  // The camera reports the same code several times before the screen changes.
  await page.evaluate(() => { const { scan } = window.testCamera; scan('pedai://qr/XKX74N6F'); scan('pedai://qr/XKX74N6F'); });
  await expect(page.getByTestId('approve-words')).toHaveText('mint pine');
  await expect(page.getByTestId('camera')).toHaveCount(0);
  expect((await phone(page)).on).toBe(false);
  expect(api.calls('/auth/signin/qr').map((c) => [c.path, c.body])).toEqual([['/auth/signin/qr/inspect', { code: 'XKX74N6F' }]]);
  await shot(page, '5-check-words');
  await button(page, 'Approve').click();
  await expect(page.getByTestId('approve-done')).toHaveText(/Approved/);
  expect(api.calls('/auth/signin/qr/answer')[0].body).toEqual({ code: 'XKX74N6F', approve: true });
});

test('a code that has run out is said, and another can be scanned', async ({ page, context, api }) => {
  await camera(context, YES, YES);
  api.on('/auth/signin/qr/inspect', { __raw: { status: 410, contentType: 'application/json', body: JSON.stringify({ error: 'That code has expired or was already used.' }) } }, 'POST');
  await page.goto('/approve-signin');
  await button(page, 'Scan the QR code').click();
  await scan(page, 'pedai://qr/XKX74N6F');
  await expect(page.getByTestId('approve-error')).toHaveText(/expired/);
  await button(page, 'Scan the QR code').click();
  await expect(page.getByTestId('camera')).toBeVisible();
  expect((await phone(page)).asked).toBe(0);
});

test('the camera refused: asked once, then Settings or typing', async ({ page, context, api }) => {
  await camera(context, NOT_YET);
  api.on('/auth/signin/qr/inspect', REQUEST, 'POST');
  await page.goto('/approve-signin');
  await button(page, 'Scan the QR code').click();
  await expect(button(page, 'Allow the camera')).toBeVisible();
  expect((await phone(page)).asked).toBe(1);
  await page.evaluate((never) => { window.testCamera.answer = never; }, NEVER);
  await button(page, 'Allow the camera').click();
  await expect(button(page, 'Open Settings')).toBeVisible();
  await expect(button(page, 'Allow the camera')).toHaveCount(0);
  await shot(page, '6-refused');
  await button(page, 'Type the code instead').click();
  await page.getByTestId('approve-code').fill('xkx7-4n6f');
  await button(page, 'Continue').click();
  await expect(page.getByTestId('approve-words')).toHaveText('mint pine');
});

test('a camera that does not start is said, with typing left', async ({ page, context }) => {
  await camera(context, YES, YES);
  await page.goto('/approve-signin');
  await button(page, 'Scan the QR code').click();
  await expect(page.getByTestId('camera')).toBeVisible();
  await page.evaluate(() => window.testCamera.fail());
  await expect(page.getByText(/camera didn't start/)).toBeVisible();
  await button(page, 'Type the code instead').click();
  await expect(page.getByTestId('approve-code')).toBeVisible();
});

test('a build without the camera: the typed code, as before', async ({ page, api }) => {
  api.on('/auth/signin/qr/inspect', REQUEST, 'POST');
  await page.goto('/approve-signin');
  await expect(page.getByText('Code from the computer')).toBeVisible();
  await expect(page.getByRole('button', { name: /Scan/ })).toHaveCount(0);
  await expect(page.getByText(/Scan its QR code/)).toHaveCount(0);
  await shot(page, '7-older-build');
  await page.getByTestId('approve-code').fill('XKX7-4N6F');
  await button(page, 'Continue').click();
  await expect(page.getByTestId('approve-words')).toHaveText('mint pine');
});

test('the QR opened by the phone\'s own camera app, signed in', async ({ page, api }) => {
  api.on('/auth/signin/qr/inspect', REQUEST, 'POST');
  await page.goto('/qr/XKX74N6F');
  await expect(page.getByTestId('approve-words')).toHaveText('mint pine');
  expect(api.calls('/auth/signin/qr/answer')).toEqual([]);
});

test('the same, signed out: the request shows after signing in', async ({ page, context, api }) => {
  await context.addInitScript(() => localStorage.removeItem('pa:token'));
  api.on('/auth/signin/config', { enabled: true, join: 'invitation', methods: ['password', 'email_code'] }, 'GET');
  api.on('/auth/signin/start', { status: 'started', flow: 'f' }, 'POST');
  api.on('/auth/signin/password', { status: 'signed_in', token: 't' }, 'POST');
  api.on('/auth/signin/qr/inspect', REQUEST, 'POST');
  await page.goto('/qr/XKX74N6F');
  await page.getByTestId('signin-email').fill('doctor@example.test');
  await button(page, 'Continue').click();
  await page.getByTestId('signin-password').fill('a-password');
  await button(page, 'Sign in').click();
  await expect(page.getByTestId('approve-words')).toHaveText('mint pine');
  expect(api.calls('/auth/signin/qr').map((c) => c.path)).toEqual(['/auth/signin/qr/inspect']);
  // Back leaves the request once, to the app.
  await page.getByRole('button', { name: 'Back' }).or(page.getByLabel('Back')).first().click();
  await expect(page.getByTestId('approve-words')).toHaveCount(0);
});

for (const [name, scheme, size] of [['dark', 'dark', 1], ['largest-text', 'light', 3.1], ['largest-text-dark', 'dark', 3.1]]) {
  test(`pictures: ${name}`, async ({ page, context }) => {
    await camera(context, NEVER, YES);
    await page.emulateMedia({ colorScheme: scheme });
    // Tall enough to show what a phone would scroll to.
    if (size > 1) await page.setViewportSize({ width: 390, height: 1500 });
    await page.goto('/approve-signin');
    await expect(button(page, 'Scan the QR code')).toBeVisible();
    if (size > 1) await textSize(page, size);
    await shot(page, `${name}-approve`);
    // Nothing runs past the side of the screen.
    const wide = () => page.evaluate(() => [...document.querySelectorAll('div, input')].filter((el) => el.getBoundingClientRect().right > innerWidth + 1).length);
    expect(await wide()).toBe(0);
    await button(page, 'Scan the QR code').click();
    await expect(page.getByTestId('camera')).toBeVisible();
    await scan(page, 'https://evil.test/');
    await expect(page.getByTestId('scan-wrong')).toBeVisible();
    if (size > 1) await textSize(page, size);
    await shot(page, `${name}-scanning`);
    expect(await wide()).toBe(0);
  });
}
