// Tools: every tool is listed, and the offline calculators, Bedside and the
// schedules show the web's own numbers for known inputs (the expected values
// come from the web's modules in public/js/calculators).
const { test, expect } = require('./fixtures');

const text = (page) => page.evaluate(() => document.body.innerText);
const fill = (page, label, value) => page.getByLabel(label, { exact: true }).last().fill(value);
const tapText = (page, t) => page.getByText(t, { exact: true }).last().click();

test('Tools lists every tool, grouped', async ({ page }) => {
  await page.goto('/tools');
  for (const t of ['Emergency', 'Calculators', 'Reference', 'Contacts', 'Bedside', 'Quick calculators', 'Resus drugs', 'Equipment sizes', 'Growth',
    'BMI percentile', 'Blood pressure percentile', 'Bilirubin', 'Glasgow Coma Scale', 'Asthma assessment (GINA)', 'Weight-based dosing', 'Body surface area', 'Vital signs by age',
    'Vaccine schedule', 'Catch-up schedule', 'Exam guide', 'Milestones', 'Pagers & extensions']) {
    await expect(page.getByText(t, { exact: true })).toHaveCount(1);
  }
});

test('Bedside: age offers both estimates; the weight opens with the area and lands only in kg fields', async ({ page }) => {
  await page.goto('/tools/bedside');
  await fill(page, 'Age in years', '3');
  await expect(page.getByLabel('Use 14 kg, APLS')).toBeVisible();
  await expect(page.getByLabel('Use 16 kg, Best Guess')).toBeVisible();
  await page.getByLabel('Use 14 kg, APLS').click();
  await expect(page.getByLabel('Weight', { exact: true })).toHaveValue('14');

  await tapText(page, 'Cardiac Arrest');
  const frame = page.frameLocator('iframe[title="Bedside"]').last();
  await expect(frame.locator('#cardiac-weight')).toHaveValue('14');
  await frame.locator('[data-cardiac="general"]').click();
  await expect(frame.locator('#cardiac-result')).toContainText('PALS General Doses — 14 kg');
  await expect(frame.locator('#cardiac-result')).toContainText('0.14 mg');
  await expect(frame.locator('#cardiac-result')).toContainText('70 mg');

  await page.getByLabel('Back').last().click();
  await fill(page, 'Weight', '3.2');
  await tapText(page, 'Neonatal');
  const newborn = page.frameLocator('iframe[title="Bedside"]').last();
  await expect(newborn.locator('#nrp-weight')).toHaveValue('3.2');
  await expect(newborn.locator('#neo-weight')).toHaveValue('');
  await expect(page.locator('iframe[title="Bedside"]')).toHaveCount(1);
  await newborn.locator('summary', { hasText: 'NRP Resuscitation Pathway' }).click();
  await newborn.locator('[data-img-src="/img/nrp_pathway.png"]').click();
  await expect(page.getByText('NRP Pathway (reference)', { exact: true })).toBeVisible();
  await page.getByLabel('Zoom in').click();
  await page.getByLabel('Close').click();
});

test('Vaccine and catch-up schedules', async ({ page }) => {
  await page.goto('/tools/vaccines');
  await expect(page.getByText('Hepatitis B (HepB)').first()).toBeVisible();
  let t = await text(page);
  for (const v of ['2 Months', 'Hepatitis B (HepB)', 'Rotavirus (RV)', 'DTaP (Diphtheria, Tetanus, Pertussis)', 'AAP/ACIP 2025']) expect(t).toContain(v);
  await tapText(page, '12 Months');
  await expect(page.getByText('MMR (Measles, Mumps, Rubella)')).toBeVisible();
  await tapText(page, 'By vaccine');
  t = await text(page);
  expect(t).toMatch(/MMR \(Measles, Mumps, Rubella\)[\s\S]*12 Months[\s\S]*Dose 1/);

  await page.goto('/tools/catchup');
  await expect(page.getByText('Minimum age for dose 1: Birth', { exact: true })).toBeVisible();
  t = await text(page);
  expect(t).toContain('Minimum age for dose 1: Birth');
  expect(t).toContain('24 weeks');
  await tapText(page, 'Rotavirus (RV)');
  await expect(page.getByText('14 weeks 6 days')).toBeVisible();
});

test('Blood pressure: 10 y boy, 140 cm, 120/80 is stage 1 (98th/97th)', async ({ page }) => {
  await page.goto('/tools/calc/bp');
  await fill(page, 'Age', '10'); await fill(page, 'Height', '140'); await tapText(page, 'Male');
  await fill(page, 'Systolic', '120'); await fill(page, 'Diastolic', '80');
  const t = await text(page);
  // AAP 2017 Table 4, boys of 10: 140 cm lies between the 25th (136.7) and 50th (141.3) height
  // columns, whose 50th percentile BP is 99/61 and 100/62; the model at 140 cm prints 100/61.
  for (const v of ['Stage 1 Hypertension', '98th %ile', '97th %ile', '43rd %ile', '100/61', '90th: 112/74 · 95th: 115/77']) expect(t).toContain(v);
});

test('Blood pressure: percentiles are said as ordinals (31st, 91st), not "31th"', async ({ page }) => {
  await page.goto('/tools/calc/bp');
  await fill(page, 'Age', '5'); await fill(page, 'Height', '110'); await tapText(page, 'Male');
  await fill(page, 'Systolic', '105'); await fill(page, 'Diastolic', '65');
  const t = await text(page);
  // AAP 2017 Table 4, boys of 5, 109.1-112.4 cm: 90th 105/65, 95th 109/68.
  for (const v of ['Elevated', '90th %ile', '91st %ile', '31st %ile', '93/53', '90th: 105/65 · 95th: 109/68']) expect(t).toContain(v);
  expect(t).not.toMatch(/\b(1|2|3|21|31|91|92|93)th\b/);
});

test('BMI: 10 y girl, 40 kg, 140 cm is overweight (87.29th)', async ({ page }) => {
  await page.goto('/tools/calc/bmi');
  await fill(page, 'Age in years', '10'); await tapText(page, 'Female'); await fill(page, 'Weight', '40'); await fill(page, 'Height', '140');
  const t = await text(page);
  for (const v of ['Overweight', '87.29th', '20.4', '89%']) expect(t).toContain(v);
});

test('Growth: WHO/CDC, length with mid-parental height, weight-for-length, Fenton, head', async ({ page }) => {
  await page.goto('/tools/calc/growth');
  await tapText(page, 'Male'); await fill(page, 'Age in years', '2'); await fill(page, 'Age in months', '6'); await fill(page, 'Weight', '13');
  let t = await text(page);
  expect(t).toContain('34.85th'); expect(t).toContain('CDC');
  await tapText(page, 'Length/Height'); await fill(page, 'Length/height', '90'); await fill(page, "Mother's height", '165'); await fill(page, "Father's height", '178');
  t = await text(page);
  expect(t).toContain('36.01th'); expect(t).toContain('178.0 cm'); expect(t).toContain('60.02th percentile · range 169.5–186.5 cm');
  // Weight-for-length is WHO's under 2 years; the age kept from above (2 y 6 mo) makes it CDC BMI for age.
  await tapText(page, 'Weight-for-length'); await fill(page, 'Weight', '9'); await fill(page, 'Length', '75');
  t = await text(page);
  expect(t).toContain('BMI-for-age'); expect(t).not.toContain('25.39th');
  await fill(page, 'Age in years', ''); await fill(page, 'Age in months', '');
  expect(await text(page)).toContain('25.39th');
  await tapText(page, 'Fenton (preterm)'); await tapText(page, 'Female'); await fill(page, 'Gestational age', '32'); await fill(page, 'Weight', '1.6');
  expect(await text(page)).toContain('41.27th'); // PediTools: 41st
  await tapText(page, 'Head'); await fill(page, 'Age in years', '0'); await fill(page, 'Age in months', '6'); await fill(page, 'Head circumference', '43');
  expect(await text(page)).toContain('72.84th');
});

test('Growth: weight-for-length needs no age in range; past 110 cm, or from 2 years, it is BMI for age', async ({ page }) => {
  await page.goto('/tools/calc/growth');
  await tapText(page, 'Weight-for-length'); await tapText(page, 'Male');
  await fill(page, 'Weight', '9'); await fill(page, 'Length', '75');
  expect(await text(page)).toContain('25.39th');
  // WHO's table runs 45-110 cm; with no age there is nothing to give (as the website).
  await fill(page, 'Weight', '21'); await fill(page, 'Length', '115');
  await expect(page.getByText('Weight-for-length covers 45–110 cm')).toBeVisible();
  await fill(page, 'Age in years', '6');
  await expect(page.getByText(/BMI-for-age \([\d.]+ mo, CDC\)/)).toBeVisible();
  await expect(page.getByText('Weight-for-length covers 45–110 cm')).toHaveCount(0);
});

test('Bilirubin: AAP 2022 thresholds and Bhutani zones', async ({ page }) => {
  await page.goto('/tools/calc/bilirubin');
  await tapText(page, '38'); await fill(page, 'Age', '48'); await fill(page, 'Total serum bilirubin', '15');
  let t = await text(page);
  for (const v of ['Below phototherapy threshold', '16.0 mg/dL', '-1.0 mg/dL', '24.0 mg/dL']) expect(t).toContain(v);
  // Past the tables' 14 days: no verdict, as the website.
  await fill(page, 'Age', '500');
  await expect(page.getByText('The AAP 2022 thresholds cover 0 to 336 hours of age.')).toBeVisible();
  await expect(page.getByText('Below phototherapy threshold')).toHaveCount(0);
  // Bhutani 1999 Figure 2 at 48 h: 95th 13.2, 75th 10.8, 40th 8.6 mg/dL.
  await tapText(page, 'Bhutani'); await fill(page, 'Age', '48'); await fill(page, 'Total serum bilirubin', '12');
  t = await text(page);
  for (const v of ['High-Intermediate Zone', '13.2', '10.8', '8.6']) expect(t).toContain(v);
  await fill(page, 'Total serum bilirubin', '10');
  await expect(page.getByText('Low-Intermediate Zone', { exact: true })).toBeVisible();
});

test('GCS, dosing, body surface area and resus drugs', async ({ page }) => {
  await page.goto('/tools/calc/gcs');
  await expect(page.getByText('GCS 15/15')).toBeVisible();
  await tapText(page, '4 — Confused'); await tapText(page, '4 — Withdraws to pain');
  await expect(page.getByText('GCS 12/15')).toBeVisible();
  await expect(page.getByText('Moderate', { exact: true })).toBeVisible();

  await page.goto('/tools/calc/dosing');
  await fill(page, 'Weight', '20'); await fill(page, 'Dose', '10'); await tapText(page, 'TID'); await fill(page, 'Max single dose', '150'); await fill(page, 'Concentration', '40');
  let t = await text(page);
  for (const v of ['150.0 mg per dose', 'Capped at max 150 mg', '450.0 mg/day', '3.8 mL']) expect(t).toContain(v);

  await page.goto('/tools/calc/bsa');
  await fill(page, 'Weight', '20'); await fill(page, 'Height', '110');
  await expect(page.getByText('BSA 0.782 m²')).toBeVisible();

  await page.goto('/tools/calc/resus');
  await fill(page, 'Weight', '20');
  t = await text(page);
  expect(t).toContain('2 mg (0.1 mg/kg)');
  expect(t).toContain('0.2 mg IV/IO (0.01 mg/kg of 0.1 mg/mL = 2 mL) q3-5 min');
});

test('Charts: growth, BMI, blood pressure and bilirubin draw the website\'s charts with the child on them', async ({ page }) => {
  const curves = ['3rd', '10th', '25th', '50th', '75th', '90th', '97th'];
  const onChart = async (name, words) => {
    const chart = page.getByRole('img', { name });
    await expect(chart).toBeVisible();
    // The drawing is the image; its legend sits under it, beside the image, not inside.
    const withLegend = page.getByTestId('chart').filter({ has: chart });
    await expect(withLegend).toHaveCount(1);
    for (const w of words) await expect(withLegend.getByText(w, { exact: true }).first(), `${w} on ${name}`).toBeAttached();
    // Inside the screen, and the patient drawn (a circle or triangle with the patient's colour).
    const box = await chart.boundingBox();
    expect(box.x >= 0 && box.x + box.width <= 391, 'chart inside the screen').toBe(true);
    expect(await chart.locator('circle[fill="#2563eb"], polygon[fill="#7c3aed"]').count(), 'patient point').toBeGreaterThan(0);
  };
  await page.goto('/tools/calc/growth');
  await tapText(page, 'Male'); await fill(page, 'Age in months', '10'); await fill(page, 'Weight', '9');
  await onChart(/growth chart/, [...curves, 'Age (months)', 'Weight (kg)']);
  await fill(page, 'Age in years', '5');
  await onChart(/growth chart/, ['Age (years)', '97th']);
  await tapText(page, 'Length/Height'); await fill(page, 'Length/height', '115'); await fill(page, "Mother's height", '165'); await fill(page, "Father's height", '180');
  await onChart(/growth chart/, ['Length/height (cm)', '50th']);
  await tapText(page, 'Fenton (preterm)'); await fill(page, 'Gestational age', '32'); await fill(page, 'Weight', '1.6');
  await onChart(/growth chart/, ['Gestational age (weeks)', 'Weight (g)', '3rd']);

  await page.goto('/tools/calc/bmi');
  await fill(page, 'Age in years', '10'); await tapText(page, 'Male'); await fill(page, 'Weight', '35'); await fill(page, 'Height', '140');
  await onChart(/BMI-for-age chart/, [...curves, 'BMI (kg/m²)']);

  await page.goto('/tools/calc/bp');
  await fill(page, 'Age', '5'); await fill(page, 'Height', '110'); await tapText(page, 'Male');
  await fill(page, 'Systolic', '105'); await fill(page, 'Diastolic', '65');
  await onChart(/percentiles for ages 1 to 17/, ['Blood pressure (mmHg)', '17', 'SBP 95th', 'SBP 50th', 'DBP 90th', 'Patient SBP', 'Patient DBP']);

  await page.goto('/tools/calc/bilirubin');
  await tapText(page, '38'); await fill(page, 'Age', '48'); await fill(page, 'Total serum bilirubin', '15');
  await onChart(/AAP 2022 thresholds/, ['Age (hours)', 'TSB (mg/dL)', '12', '150', 'Patient', 'Phototherapy threshold', 'Exchange transfusion']);
  await tapText(page, 'Bhutani'); await fill(page, 'Age', '48'); await fill(page, 'Total serum bilirubin', '13');
  await onChart(/Bhutani nomogram/, ['Age (hours)', '95th (high risk)', '75th (high-intermediate)', '40th (low-intermediate)']);
});

test('no tool screen scrolls sideways on a phone', async ({ page }) => {
  for (const p of ['/tools', '/tools/bedside', '/tools/vaccines', '/tools/catchup', '/tools/calc/growth', '/tools/calc/bilirubin', '/tools/calc/gcs', '/tools/calc/resus', '/tools/calc/bp', '/tools/calc/bmi']) {
    await page.goto(p);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), p).toBe(true);
  }
});

// ── Asthma assessment (GINA 2026): the website's rules, so the same answers.
// GINA_SHOTS_DIR=<folder> saves the screenshots.
const GINA_SHOTS = process.env.GINA_SHOTS_DIR || '';
async function ginaShot(page, name) {
  if (!GINA_SHOTS) return;
  require('fs').mkdirSync(GINA_SHOTS, { recursive: true });
  await page.waitForTimeout(250);
  // The whole scroll, not just the screen: the scroll view is made as tall as its content.
  await page.addStyleTag({ content: '[data-testid="asthma-scroll"]{overflow:visible!important;height:auto!important;flex:none!important}' });
  await page.screenshot({ path: require('path').join(GINA_SHOTS, name + '.png'), fullPage: true });
}
const label = (page, l) => page.getByLabel(l, { exact: true }).last().click();

test('Asthma: the empty form, then an 8-year-old partly controlled on daily low-dose ICS', async ({ page, pageErrors }) => {
  await page.goto('/tools/calc/asthma');
  await expect(page.getByText('Choose the age band to begin')).toBeVisible();
  await ginaShot(page, 'app-1-empty');
  await page.reload();
  await label(page, '6 to 11 years');
  await label(page, 'Daytime symptoms more than twice a week? Yes');
  await label(page, 'Any night waking due to asthma? No');
  await label(page, 'SABA reliever needed more than twice a week? No');
  await label(page, 'Any activity limitation due to asthma? No');
  await label(page, 'Exposure to allergens (if sensitized), smoking, vaping or air pollution');
  await label(page, 'SABA alone');
  await label(page, 'Step 2 · daily low-dose ICS');
  await label(page, 'Inhaler technique checked Correct');
  await label(page, 'Adherence checked Good');
  const result = page.getByTestId('asthma-result');
  await expect(result).toContainText('Partly controlled');
  await expect(result).toContainText('Consider stepping up → Step 3');
  await expect(result).toContainText('1 inhalation once daily, plus 1 as needed.');
  await expect(result).toContainText('This supports, not replaces, clinical judgement.');
  await expect(result).toContainText('Source: GINA 2026 Summary Guide');
  await expect(page.getByLabel('Result: Partly controlled')).toBeVisible();
  await ginaShot(page, 'app-2-eight-year-old');
  expect(pageErrors).toEqual([]);
});

test('Asthma: 5 and under, uncontrolled on daily low-dose ICS, steps up to double the dose', async ({ page, pageErrors }) => {
  await page.goto('/tools/calc/asthma');
  await label(page, '5 years and under');
  await expect(page.getByText('Any night waking or night coughing due to asthma?')).toBeVisible();
  await label(page, 'Daytime asthma symptoms more than twice a week? Yes');
  await label(page, 'Any night waking or night coughing due to asthma? Yes');
  await label(page, 'SABA reliever needed more than twice a week? Yes');
  await label(page, 'Any activity limitation due to asthma? No');
  await label(page, 'One or more severe episodes in the past year (ED visit, admission or a course of OCS)');
  await label(page, 'Step 2 · daily low-dose ICS');
  await label(page, 'Inhaler technique checked Correct');
  await label(page, 'Adherence checked Good');
  const result = page.getByTestId('asthma-result');
  await expect(result).toContainText('Uncontrolled');
  await expect(result).toContainText('Step up → Step 3 · double the low ICS dose');
  await expect(result).toContainText('Report Box 11-3, p.208');
  await ginaShot(page, 'app-3-under-five');
  expect(pageErrors).toEqual([]);
});

test('Asthma: acute mode, one severe finding shows at once; copy gives the summary', async ({ page, context, pageErrors }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/tools/calc/asthma');
  await tapText(page, 'Acute exacerbation');
  await label(page, '12 years and over');
  await label(page, 'Under 92%');
  const result = page.getByTestId('asthma-result');
  await expect(result).toContainText('Severe');
  await expect(result).toContainText('Salbutamol 6–10 puffs');
  await expect(result).toContainText('40–50 mg/day');
  await label(page, 'Copy');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Acute asthma exacerbation \(GINA 2026\), 12 years and over\n.+\n\nFINDINGS\n[\s\S]*- SpO₂ on room air: Under 92%[\s\S]*SEVERITY\nSevere/);
  await ginaShot(page, 'app-4-acute');
  expect(pageErrors).toEqual([]);
});
