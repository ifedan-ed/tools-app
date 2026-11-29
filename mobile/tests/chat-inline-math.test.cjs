// Inline math in an answer as Unicode (lib/inlineMath.ts): the common TeX a
// clinical answer uses; anything else gives null (shown as written, in a
// code span).
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { inlineMathToUnicode: m } = require('../src/lib/inlineMath.ts');

test('powers and indices', () => {
  assert.equal(m('m^2'), 'm²');
  assert.equal(m('x^{10}'), 'x¹⁰');
  assert.equal(m('CO_2'), 'CO₂');
  assert.equal(m('H_2O'), 'H₂O');
  assert.equal(m('10^{-3}'), '10⁻³');
  assert.equal(m('SpO_2'), 'SpO₂');
});

test('the symbols named in the design', () => {
  assert.equal(m('2 \\times 3'), '2 × 3');
  assert.equal(m('x \\le 5'), 'x ≤ 5');
  assert.equal(m('x \\ge 5'), 'x ≥ 5');
  assert.equal(m('\\pm 2'), '± 2');
  assert.equal(m('\\approx 4'), '≈ 4');
  assert.equal(m('\\frac{a}{b}'), 'a⁄b');
  assert.equal(m('\\frac{1}{2}'), '1⁄2');
  assert.equal(m('\\sqrt{x}'), '√x');
  assert.equal(m('\\sqrt{2x}'), '√(2x)');
});

test('Greek letters, units and text', () => {
  assert.equal(m('\\alpha + \\beta'), 'α + β');
  assert.equal(m('\\Delta T'), 'Δ T');
  assert.equal(m('\\mu g'), 'μ g');
  assert.equal(m('15\\,\\mathrm{mg/kg}'), '15 mg/kg');
  assert.equal(m('\\text{BSA} = \\sqrt{\\frac{h \\times w}{3600}}'), 'BSA = √(h × w⁄3600)');
  assert.equal(m('37^\\circ C'), '37° C');
});

test('what it can\'t turn gives null', () => {
  assert.equal(m('\\begin{matrix} a \\end{matrix}'), null);
  assert.equal(m('\\int_{a}^{b} f'), null, 'no subscript for "b"... nor superscript');
  assert.equal(m('x^{q}'), null);
  assert.equal(m('\\frac{1}'), null);
  assert.equal(m(''), null);
});

test('the chat\'s Markdown uses it for inline math and KaTeX (RichBlock) for display math', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'components', 'Markdown.tsx'), 'utf8');
  assert.ok(src.includes('const text = inlineMathToUnicode(String(node.content ?? ""));'));
  assert.ok(src.includes('<RichBlock key={node.key} kind="math" source={String(node.content ?? "")} language="tex" />'));
});
