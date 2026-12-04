// Selectable reading text (the owner, 2026-12-04: he "can't copy well" in the
// apps): part of an answer's paragraph, or of a tool's result, can be chosen
// by dragging across it, and an answer's Copy gives its words, not its
// Markdown. The browser build draws React Native's Text (the iPhone's
// UITextView is checked on a device); this proves the words are real,
// selectable text in the reading places, and saves screenshots of a
// selection when SHOTS_DIR is set.
const { test, expect } = require('./fixtures');
const H = require('./chat-helpers');

/** Drags across `locator`'s first line, from `from` to `to` of its width; returns what the page has selected. */
async function dragAcross(page, locator, from = 0.05, to = 0.6) {
  const box = await locator.boundingBox();
  const y = box.y + 10;
  await page.mouse.move(box.x + box.width * from, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to, y, { steps: 8 });
  await page.mouse.up();
  return page.evaluate(() => String(window.getSelection()));
}

test('an answer: part of a paragraph selects; Copy gives the words and names the sources', async ({ page, api, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  H.savedChat(api, 31, 'Croup: nebulized epinephrine and observation', H.CROUP);
  await page.goto('/chat/31');
  const paragraph = page.getByTestId('answer').getByText(/Stridor at rest means at least moderate croup/).first();
  await expect(paragraph).toBeVisible();
  const chosen = await dragAcross(page, paragraph);
  expect(chosen.length).toBeGreaterThan(5);
  expect('Give nebulized epinephrine now. Stridor at rest means at least moderate croup').toContain(chosen.trim().slice(0, 20));
  await H.shot(page, 'selection-answer');

  await page.getByTestId('answer').getByLabel('Copy answer').click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.startsWith('Give nebulized epinephrine now. Stridor at rest means at least moderate croup, and dexamethasone has not had time to work [1][2].')).toBe(true);
  expect(copied).toContain('\n\nDose\n\n- Racemic epinephrine 2.25%: 0.05 mL/kg (max 0.5 mL) in 3 mL saline [2]\n');
  expect(copied).not.toMatch(/\*\*|####/);
  expect(copied).toMatch(/\n\nSources\n\[1\] Croup — Emergency Department Pathway, page 3\n\[2\] Pediatric Emergency Medicine Handbook/);
});

test('a tool\'s reference text and a calculator\'s result select in part', async ({ page }) => {
  await page.goto('/tools/exam');
  const overview = page.getByText(/^Infant respiratory disease centers on bronchiolitis/).last();
  await expect(overview).toBeVisible();
  expect('Infant respiratory disease centers on bronchiolitis').toContain((await dragAcross(page, overview)).trim().slice(0, 12));
  await H.shot(page, 'selection-exam');

  await page.goto('/tools/calc/bmi');
  await page.getByLabel('Age in years', { exact: true }).last().fill('10');
  await page.getByText('Female', { exact: true }).last().click();
  await page.getByLabel('Weight', { exact: true }).last().fill('40');
  await page.getByLabel('Height', { exact: true }).last().fill('140');
  const value = page.getByText('87.29th', { exact: false }).last();
  await expect(value).toBeVisible();
  expect(await dragAcross(page, value, 0.02, 0.98)).toContain('87.29');
  await H.shot(page, 'selection-bmi');
});
