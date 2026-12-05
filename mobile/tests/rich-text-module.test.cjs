// The rich text module (modules/rich-text, copied unchanged from danitex),
// run by this app's own test runner: its Jest tests stay in the module as
// they came, and these pin what this app relies on.
// - nativeParagraph: every run reaches the native view with a size above 0
//   and a colour (the Bluesky view drew a run without a size at 0); a run
//   or paragraph with no size is refused, never drawn invisibly.
// - svgPicture: a drawing is read into the native ops; what it can't draw
//   throws rather than drawing a picture missing a part.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

require('./native-render.cjs'); // the react-native stand-in (processColor) and the TypeScript hook
const { nativeParagraph, copyTextOf, svgPicture } = require('../modules/rich-text/index.ts');

describe('nativeParagraph', () => {
  test('every run has a size, a weight and a colour, from the paragraph where it has none', () => {
    const p = nativeParagraph([{ text: 'Give ' }, { text: 'paracetamol', fontWeight: '700' }, { text: ' [1]', link: '0', color: '#6b7280' }],
      { fontSize: 16, lineHeight: 26, color: '#111827' }, 1);
    assert.equal(p.lineHeight, 26);
    for (const r of p.runs) assert.ok(r.size === 16 && r.color > 0);
    assert.equal(p.runs[1].weight, 700);
    assert.equal(p.runs[2].link, '0');
  });
  test('the phone\'s text size scales words and line height', () => {
    const p = nativeParagraph([{ text: 'a' }], { fontSize: 14, lineHeight: 20 }, 1.5);
    assert.equal(p.runs[0].size, 21);
    assert.equal(p.lineHeight, 30);
  });
  test('no size is refused, never drawn at 0', () => {
    assert.throws(() => nativeParagraph([{ text: 'a' }], { fontSize: 0 }, 1), /font size/);
    assert.throws(() => nativeParagraph([{ text: 'a', fontSize: 0 }], { fontSize: 14 }, 1), /font size 0/);
  });
  test('Copy\'s text is the words', () => {
    assert.equal(copyTextOf([{ text: 'So ' }, { text: '[2]', link: '1' }]), 'So [2]');
  });
});

describe('svgPicture', () => {
  test('a path is flipped and moved to the drawing\'s corner, in the run\'s colour', () => {
    const d = svgPicture('<svg viewBox="0 -100 100 100"><g fill="currentColor" transform="scale(1,-1)"><path d="M10 20 L30 40"/></g></svg>');
    assert.deepEqual([d.width, d.height], [100, 100]);
    assert.equal(d.ops, 'K . M 10 80 L 30 60 F');
  });
  test('what it can\'t draw throws', () => {
    assert.throws(() => svgPicture('<svg viewBox="0 0 10 10"><use href="#a"/></svg>'), /not drawn/);
  });
});
