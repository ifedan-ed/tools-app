// A touch on a chart reads it as the website's tooltip does: the app's
// wording is checked against the tooltip functions in the website's own
// public/js/calculators.js, taken out of the file and run here.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const charts = require('../src/lib/charts.ts');
const { nearest, readAt, readingPoints, yAt } = require('../src/lib/chartReadout.ts');

const web = fs.readFileSync(path.join(__dirname, '../../public/js/calculators.js'), 'utf8');
// Each chart's `tooltip: { callbacks: { label: function(ctx) { … } } }`, in file order: BP, growth, bilirubin.
const labels = [...web.matchAll(/tooltip:\s*\{\s*callbacks:\s*\{\s*label:\s*(function\s*\(ctx\)\s*\{[\s\S]*?\n\s*\})\s*\}/g)].map((m) => m[1]);
const webLabel = (i, scope = {}) => new Function(...Object.keys(scope), `return ${labels[i]}`)(...Object.values(scope));
const ctx = (label, x, y) => ({ dataset: { label }, parsed: { x, y } });

test('the website has the three tooltips this test reads', () => {
  assert.equal(labels.length, 3);
});

test('blood pressure: each curve and the patient, worded as the website', () => {
  const label = webLabel(0);
  const spec = charts.bpChart(5, 'male', 112.4, 125, 60);
  const r = readAt(spec, 5, (m) => m.x === 5);
  const sbp95 = spec.series.find((s) => s.legend === 'SBP 95th').points.find((p) => p.x === 5).y;
  assert.ok(r.lines.some((l) => l.text === label(ctx('SBP 95th', 5, sbp95))), r.lines.map((l) => l.text).join(' | '));
  assert.ok(r.lines.some((l) => l.text === label(ctx('Patient SBP', 5, 125))));
  assert.ok(r.lines.some((l) => l.text === label(ctx('Patient DBP', 5, 60))));
});

test('growth: a percentile curve and the patient with the unit of the axis', () => {
  const yLabel = 'Weight (kg)';
  const label = webLabel(1, { yLabel });
  const spec = charts.growthChart('wfa', 'male', { months: 12, weight: 9.6 });
  const fifty = spec.series.find((s) => s.label === '50th');
  const x = 12;
  assert.equal(spec.tip.series('50th', x, yAt(fifty.points, x)), label(ctx('50th', x, yAt(fifty.points, x))));
  assert.equal(spec.tip.mark('Patient', x, 9.6), label(ctx('Patient', x, 9.6)));
});

test('bilirubin: the AAP and Bhutani curves and the patient, worded as the website', () => {
  const label = webLabel(2);
  for (const spec of [charts.bhutaniChart(48, 15), charts.aapChart({ 24: 10.6, 48: 13.7, 72: 16.2 }, { 24: 18.1, 48: 20.2, 72: 22.0 }, 48, 15)]) {
    const r = readAt(spec, 48, (m) => m.x === 48);
    assert.ok(r.lines.some((l) => l.text === label(ctx('Patient', 48, 15))), r.lines.map((l) => l.text).join(' | '));
    const first = spec.series[0];
    assert.ok(r.lines.some((l) => l.text === label(ctx(first.legend, 48, yAt(first.points, 48)))));
  }
});

test('the finger snaps to the nearest point the curves have', () => {
  const spec = charts.bpChart(5, 'female', 110, 100, 60);
  const pts = readingPoints(spec);
  assert.deepEqual(pts, Array.from({ length: 17 }, (_, i) => i + 1));
  assert.equal(nearest(pts, 4.4), 4);
  assert.equal(nearest(pts, 4.6), 5);
  assert.equal(nearest([], 3), null);
  assert.equal(yAt([{ x: 0, y: 0 }, { x: 10, y: 20 }], 2.5), 5);
  assert.equal(yAt([{ x: 0, y: 0 }], 2), null);
});
