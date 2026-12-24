// The server ends a session (a password changed, an administrator's Sign
// out): what was not sent stays on the phone for the same person's next
// sign-in, a recording goes on, and somebody else signing in sees none of it
// (src/lib/kept.ts, src/lib/handover.ts). The app's own screens.
const { test, expect } = require('./fixtures');
const { countRecorders, recording, scribeServer, shot, chooseNote } = require('./scribe-helpers');

const token = (userId, n = 1) => `h.${Buffer.from(JSON.stringify({ userId, iat: n })).toString('base64url')}.s`;
const ended = { __raw: { status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Session revoked' }) } };

test.beforeEach(async ({ context, api }) => {
  await countRecorders(context);
  // Person 1 is signed in when the phone starts; a reload keeps whatever is there then.
  await context.addInitScript((t) => {
    if (sessionStorage.getItem('started')) return;
    sessionStorage.setItem('started', '1');
    localStorage.setItem('pa:token', t);
  }, token(1));
  scribeServer(api);
  api.on('/auth/signin/config', { enabled: true, join: 'closed', methods: ['password'] }, 'GET');
  api.on('/auth/signin/start', { status: 'started', flow: 'f'.repeat(43), methods: ['password'] }, 'POST');
});

/** From now on the server knows this account's sessions no more. */
const endSession = async (page, api) => {
  api.on('/encounters/saved', ended);
  api.on('/notes', ended);
  api.on('/auth/me', ended);
};
async function signIn(page, api, userId, n = 2) {
  api.on('/encounters/saved', { success: true, encounters: [] }, 'GET');
  api.on('/encounters/saved', ({ body }) => ({ success: true, id: body.id || 900, version: 1 }), 'POST');
  api.on('/notes', { success: true, notes: [] });
  api.on('/auth/me', { user: { id: userId, email: `person${userId}@example.test`, name: `Person ${userId}`, role: 'user' } });
  api.on('/auth/signin/password', { status: 'signed_in', token: token(userId, n) }, 'POST');
  await page.getByLabel('Email', { exact: true }).fill(`person${userId}@example.test`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Password', { exact: true }).fill('made-up password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
}

test('words not saved when the session ended are there for the same person, and not for another', async ({ page, api }) => {
  await page.goto('/scribe');
  await chooseNote(page, 'SOAP Note');
  await page.getByLabel('Paste or type', { exact: true }).click();
  await endSession(page, api);
  await page.getByLabel('Input', { exact: true }).fill('Made-up visit nobody has saved');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Made-up visit')).toHaveCount(0);
  await shot(page, 'session-ended');

  await signIn(page, api, 2);
  await page.goto('/scribe');
  await expect(page.getByLabel(/^Note: .+\. Change$/)).toBeVisible();
  expect(api.calls('/encounters/saved').filter((c) => c.method === 'POST' && /Made-up visit/.test(JSON.stringify(c.body))).length).toBe(1); // the one refused
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pa:scribeDraft:')).length)).toBe(0);

  // Person 2's session ends as well; person 1 is back, and the visit is saved by itself.
  await endSession(page, api);
  await page.goto('/more');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible({ timeout: 15_000 });
  await signIn(page, api, 1, 3);
  await expect.poll(() => api.calls('/encounters/saved').filter((c) => c.method === 'POST' && /Made-up visit/.test(JSON.stringify(c.body))).length).toBe(2);
});

test('a recording goes on over the sign-in screen, with nothing said of whose it is, and is sent once the same person is back', async ({ page, api }) => {
  await page.goto('/scribe');
  await chooseNote(page, 'Dictation HPI');
  await page.getByLabel('Start Dictation', { exact: true }).click();
  await expect(page.getByTestId('recorder-card')).toContainText('RECORDING');
  await endSession(page, api);
  await page.getByLabel('Back', { exact: true }).last().click();
  await page.getByRole('tab', { name: 'More' }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible({ timeout: 15_000 });
  expect(await recording(page)).toBe(1);
  await expect(page.getByText('Recording on this phone')).toBeVisible();
  await expect(page.getByText('Dictation HPI')).toHaveCount(0);
  await shot(page, 'recording-signed-out');
  await page.waitForTimeout(600);
  await page.getByLabel('Stop and transcribe', { exact: true }).click();
  await expect.poll(() => recording(page)).toBe(0);
  await page.waitForTimeout(500);
  expect(api.calls('/transcribe')).toHaveLength(0);

  await signIn(page, api, 1);
  await expect.poll(() => api.calls('/transcribe').length).toBe(1);
});

test('Sign out everywhere tells the server so; refused, the person stays signed in and is told', async ({ page, api }) => {
  await page.goto('/more');
  api.on('/auth/logout', { __raw: { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Could not sign out everywhere. Try again.' }) } }, 'POST');
  await page.getByText('Sign out', { exact: true }).click();
  await shot(page, 'sign-out-everywhere');
  await page.getByText('Sign out everywhere', { exact: true }).click();
  await expect(page.getByText(/Not signed out everywhere/)).toBeVisible();
  expect(await page.evaluate(() => !!localStorage.getItem('pa:token'))).toBe(true);
  api.on('/auth/logout', { success: true }, 'POST');
  await page.getByText('Sign out everywhere', { exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  expect(api.calls('/auth/logout').map((c) => c.body)).toEqual([{ everywhere: true }, { everywhere: true }]);
  expect(await page.evaluate(() => localStorage.getItem('pa:owner'))).toBeNull();
});

test('a resource\'s share links are turned off from its page', async ({ page, api }) => {
  const resource = { id: 4, title: 'Made-up handout', kind: 'article', markdown: '# Made-up', owned: true, theme: 'slate', created_at: '2026-12-01T10:00:00.000Z' };
  api.on('/my-resources', { success: true, resources: [resource] });
  api.on('/my-resources/4', { success: true, resource });
  let links = 2;
  api.on('/my-resources/4/shares', () => ({ success: true, people: [], links }));
  api.on('/my-resources/4/share-link/withdraw', () => { links = 0; return { success: true }; }, 'POST');
  await page.goto('/resources/4');
  await page.getByText('Turn off the links', { exact: true }).click();
  await expect(page.getByText('The links no longer work')).toBeVisible();
  await expect(page.getByText('Turn off the links', { exact: true })).toHaveCount(0);
  expect(api.calls('/my-resources/4/share-link/withdraw')).toHaveLength(1);
});
