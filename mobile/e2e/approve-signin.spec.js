// "Approve a sign-in" in the app's browser build at phone size, against a
// running tools-go (not stubbed: these call the real sign-in routes). The
// website's side is played by its API calls (a code and its poll secret);
// the app is signed in with a PedsHub Tools app (phone) session's token.
//
//   QR_SITE=<tools-go, its CORS_ORIGINS holding this server> QR_APP_TOKEN=<phone session> \
//     npx playwright test -c e2e approve-signin.spec.js
//
// Without QR_SITE these are skipped (npm run e2e stubs the server instead).
// Pictures in e2e/results/approve-signin/.
const { test, expect } = require('@playwright/test');

const SITE = (process.env.QR_SITE || '').replace(/\/+$/, '');
const TOKEN = process.env.QR_APP_TOKEN || '';
const DIR = __dirname + '/results/approve-signin/';

test.skip(!SITE || !TOKEN, 'QR_SITE and QR_APP_TOKEN not set');

// The website: a code, and later its poll.
async function website(path, body = {}) {
  const res = await fetch(`${SITE}/api/auth/signin/qr${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36' }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') || '' };
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(([server, token]) => {
    localStorage.setItem('pa:server', server);
    localStorage.setItem('pa:token', token);
  }, [SITE, TOKEN]);
});

test('typed in, read, approved: the website is signed in', async ({ page }) => {
  const { data: q } = await website('');
  await page.goto('/more');
  await expect(page.getByText('Approve a sign-in')).toBeVisible();
  await page.screenshot({ path: DIR + '0-more.png' });
  await page.getByText('Approve a sign-in').click();
  await expect(page.getByTestId('approve-code')).toBeVisible();
  await page.screenshot({ path: DIR + '1-enter-code.png' });
  await page.getByTestId('approve-code').fill(q.code.toLowerCase());
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('approve-words')).toHaveText(q.words);
  await expect(page.getByText(/Chrome on Windows/)).toBeVisible();
  await page.screenshot({ path: DIR + '2-check-words.png' });
  expect((await website('/poll', { poll: q.poll })).data.status).toBe('scanned');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByTestId('approve-done')).toHaveText(/Approved/);
  await page.screenshot({ path: DIR + '3-approved.png' });
  const done = await website('/poll', { poll: q.poll });
  expect(done.data.status).toBe('signed_in');
  expect(done.cookie).toMatch(/ped_auth=/);
});

test('opened from the QR\'s link: read at once, denied with a tap', async ({ page }) => {
  const { data: q } = await website('');
  await page.goto('/qr/' + q.code.replace('-', ''));
  await expect(page.getByTestId('approve-words')).toHaveText(q.words);
  await page.getByRole('button', { name: 'Deny' }).click();
  await expect(page.getByTestId('approve-done')).toHaveText(/Denied/);
  await page.screenshot({ path: DIR + '4-denied.png' });
  expect((await website('/poll', { poll: q.poll })).data.status).toBe('denied');
});

test('a code that is not one, and one that has gone, are said', async ({ page }) => {
  await page.goto('/approve-signin');
  await page.getByTestId('approve-code').fill('nope');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('approve-error')).toHaveText("That isn't a sign-in code.");
  await page.getByTestId('approve-code').fill('ABCD-2345');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('approve-error')).toContainText('expired or was already used');
  await page.screenshot({ path: DIR + '5-expired.png' });
});
