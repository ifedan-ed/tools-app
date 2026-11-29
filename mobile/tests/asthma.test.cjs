// The app's asthma assessment (src/lib/asthma.ts): it reads the website's
// own rules (src/shared/calculators/asthma.js, a byte copy held to the web's
// file by test/mobile-shared-data.test.js), so the phone gives the website's
// answers; and the summary it prints as a PDF page.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { asthma, emptyInput, summaryAsHtml } = require('../src/lib/asthma.ts');

const yes = (n) => ({ day: n > 0, night: n > 1, reliever: n > 2, activity: n > 3 });

test('the shared rules are the website\'s file, byte for byte', () => {
  const web = fs.readFileSync(path.join(__dirname, '..', '..', 'public/js/calculators/asthma.js'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'src/shared/calculators/asthma.js'));
  assert.ok(web.equals(app));
});

test('an empty form has no band and gives no result', () => {
  const input = emptyInput();
  assert.equal(input.band, null);
  assert.equal(asthma.assessAsthma(input), null);
  assert.equal(emptyInput('u5').band, 'u5');
});

test('every band: 0 yes well, 1–2 partly, 3–4 uncontrolled', () => {
  for (const band of ['u5', '6-11', '12+']) {
    const levels = [0, 1, 2, 3, 4].map((n) => asthma.assessAsthma({ ...emptyInput(band), reliever: 'saba', control: yes(n) }).control.level);
    assert.deepEqual(levels, ['well', 'partly', 'partly', 'uncontrolled', 'uncontrolled'], band);
  }
});

test('an 8-year-old partly controlled on daily low-dose ICS: consider Step 3, low-dose MART first', () => {
  const r = asthma.assessAsthma({ ...emptyInput('6-11'), control: yes(1), reliever: 'saba', step: 2, technique: true, adherence: true });
  assert.equal(r.action.id, 'consider-step-up');
  assert.equal(r.plan.step, 3);
  assert.equal(r.plan.options[0].dose, '1 inhalation once daily, plus 1 as needed.');
});

test('5 and under: the reliever is SABA and a 3-of-4 child on Step 2 steps up to double the dose', () => {
  const r = asthma.assessAsthma({ ...emptyInput('u5'), control: yes(3), step: 2, technique: true, adherence: true });
  assert.equal(r.reliever, 'saba');
  assert.equal(r.action.id, 'step-up');
  assert.match(r.plan.title, /double the low daily ICS dose/);
});

test('acute: one severe finding is enough', () => {
  assert.equal(asthma.assessExacerbation('u5', { rr: 'high' }).severity, 'severe');
  assert.equal(asthma.assessExacerbation('12+', { speech: 'phrases' }).severity, null);
});

test('the summary: rules-built sections, as text and as the PDF page, everything escaped', () => {
  const r = asthma.assessAsthma({ ...emptyInput('6-11'), control: yes(1), reliever: 'saba', step: 2, technique: true, adherence: true, comorbidities: ['rhinitis'] });
  const s = asthma.summarySections(r, null);
  assert.equal(s.title, 'Asthma assessment (GINA 2026), 6 to 11 years');
  assert.deepEqual(s.sections.map((x) => x.title), ['Symptom control, past 4 weeks', 'Risk factors', 'Current treatment', 'GINA suggests', 'Before stepping up', 'Referral', 'Action plan']);
  assert.match(asthma.sectionsText(s), /CURRENT TREATMENT\n- Reliever: SABA alone\n- Step: Step 2 · daily low-dose ICS/);
  const html = summaryAsHtml({ title: 'A <b>', date: '10/11/2026', sections: [{ title: 'Risk & more', lines: [{ text: 'x' }, { text: 'one', item: true }, { text: 'two', item: true }] }], footer: ['Source: y'] });
  assert.match(html, /<h1>A &lt;b&gt;<\/h1><p class="d">10\/11\/2026<\/p><h2>Risk &amp; more<\/h2><p>x<\/p><ul><li>one<\/li><li>two<\/li><\/ul><div class="f"><p>Source: y<\/p><\/div>/);
});
