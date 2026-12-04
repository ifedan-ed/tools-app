// Selectable reading text as it is really drawn (tests/native-render.cjs:
// the app's components, the markdown library and the iPhone text view's own
// JavaScript, with only the native views stood in for). Review findings of
// 2026-12-04 on the first version:
//
// 1. Every run of text inside an iPhone text view has a font size and a
//    colour (and, in an answer, its line height). The native run's default
//    size is 0: a run left without one (a line break, inline maths) was
//    there but invisible.
// 2. With VoiceOver on, nothing is a text view: links keep their link role,
//    citations are pills again with "Source n", both can be activated.
// 3. No selectable text sits inside something tapped (a long press to
//    select would fire the tap when the finger lifts).
// 4. The Sources sheet: a cut passage is not selectable (Android can drop
//    the "…" of a selectable cut Text); a whole one is.
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const h = require('./native-render.cjs');
const { React, render, styleOf, platform, setScreenReader } = h;
const { Markdown } = require('../src/components/Markdown.tsx');
const { ReadingText } = require('../src/components/ReadingText.tsx');
const { SourcesSheet } = require('../src/components/SourcesSheet.tsx');
const { Verdict, Row, Source } = require('../src/components/calc.tsx');

const el = React.createElement;

// An answer with every kind of run the library draws inside a paragraph.
const ANSWER = [
  '## Fever in a **child** [1]',
  '',
  'Give **paracetamol** [1] and *fluids* [2],',
  'a soft break, inline maths $x^2$, `code` and ~~struck~~  ',
  'a hard break, then [the guide](https://example.org) [1, 2].',
  '',
  '- a bullet with **bold** [2]',
  '- a second',
  '  1. nested, numbered',
  '',
  '> a quote [1]',
  '',
  'A picture left as words: ![not allowed](https://elsewhere.example/x.png) and on.',
].join('\n');
const SOURCES = [{ number: 1, title: 'Nelson' }, { number: 2, title: 'Red Book' }];

// The screens with reading text, drawn as they open.
const SCREENS = ['catchup', 'exam', 'vitals', 'milestones', 'vaccines', 'equipment', 'calculators'].map((name) => `app/(app)/tools/${name}.tsx`);
const screen = (file) => el(require(path.join(h.SRC, file)).default);

const LONG = 'A passage the search found, long enough to be cut to six lines in the sheet. '.repeat(6);
const sheet = (focus = null) => el(SourcesSheet, {
  focus, onClose: () => {},
  sources: [
    { number: 1, sourceNumber: 1, title: 'Nelson', excerpt: LONG },
    { number: 2, sourceNumber: 2, title: 'Red Book', excerpt: 'A short passage.' },
    { number: 3, sourceNumber: 3, source_type: 'pubmed', title: 'A trial', authors: ['Smith J'], journal: 'Lancet', year: 2020, pmid: '123' },
  ],
});

// Everything above, as one list of things to draw.
const DRAWN = () => [
  ['an answer in the chat', el(Markdown, { variant: 'chat', sources: SOURCES, onCite: () => {}, onImage: () => {} }, ANSWER)],
  ['a Scribe note (the default look)', el(Markdown, { sources: SOURCES, onCite: () => {} }, ANSWER)],
  ['the Sources sheet', sheet()],
  ['the Sources sheet, opened at a passage', sheet('1')],
  ['a calculator result', el('rn-view', null, el(Verdict, { text: 'Normal', sub: 'Below the 85th centile', color: '#065f46', bg: '#ecfdf5' }), el(Row, { k: 'BMI', v: '17.2', sub: 'kg/m²' }), el(Source, { text: 'CDC 2000' }))],
  ...SCREENS.map((file) => [file, screen(file)]),
];

/** Every text view on the page, with each string in it and the style its native run draws it with. */
function runsIn(body) {
  return [...body.querySelectorAll('rn-block')].map((block) => {
    const walker = block.ownerDocument.createTreeWalker(block, 4 /* NodeFilter.SHOW_TEXT */);
    const strings = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent) continue;
      const holder = node.parentElement.closest('rn-run, rn-text, rn-block');
      strings.push({ text: node.textContent, holder: holder.tagName.toLowerCase(), style: styleOf(holder) });
    }
    return { block: styleOf(block), strings };
  });
}

beforeEach(() => { platform.OS = 'ios'; setScreenReader(false); });

describe('on the iPhone every run in a text view has a size and a colour', () => {
  for (const [where, what] of DRAWN()) {
    test(where, () => {
      const blocks = runsIn(render(what));
      assert.ok(blocks.length > 0, 'draws at least one selectable block');
      for (const { strings } of blocks) {
        for (const s of strings) {
          const shown = JSON.stringify(s.text);
          // Only the block's own runs: a react-native Text inside would be a box in the line, not words.
          assert.equal(s.holder, 'rn-run', `${shown} is one of the text view's runs`);
          assert.ok(s.style.fontSize > 0, `${shown} has a font size (native default 0 draws nothing), got ${s.style.fontSize}`);
          assert.ok(s.style.color, `${shown} has a colour`);
        }
      }
    });
  }

  test('in an answer, every run also has the paragraph\'s line height, line breaks and citations included', () => {
    for (const variant of ['chat', 'default']) {
      const blocks = runsIn(render(el(Markdown, { variant, sources: SOURCES, onCite: () => {} }, ANSWER)));
      const strings = blocks.flatMap((b) => b.strings);
      assert.ok(strings.some((s) => s.text === '\n'), 'the soft break is a run of its own');
      // As Unicode in the chat, as written in a note.
      assert.ok(strings.some((s) => s.text === (variant === 'chat' ? 'x²' : '$x^2$')), 'the inline maths is a run of its own');
      for (const s of strings) assert.ok(s.style.lineHeight > 0, `${variant}: ${JSON.stringify(s.text)} has a line height`);
      // A line break takes its paragraph's size, not React Native's 14 nor 0.
      const body = blocks.find((b) => b.strings.some((s) => s.text === '\n'));
      const brk = body.strings.find((s) => s.text === '\n');
      assert.equal(brk.style.fontSize, body.block.fontSize);
      assert.equal(brk.style.lineHeight, body.block.lineHeight);
    }
  });

  test('a block whose caller gave no size or colour still has both (React Native Text\'s 14, the app\'s text colour)', () => {
    const [{ block, strings }] = runsIn(render(el(ReadingText, { selectable: true }, 'Bare words ', el(ReadingText, null, 'and a run'))));
    assert.equal(block.fontSize, 14);
    assert.ok(block.color);
    for (const s of strings) assert.equal(s.style.fontSize, 14);
  });
});

describe('with VoiceOver on, reading text is React Native Text with its links and citations', () => {
  test('an answer: no text views; links keep their role, citations are pills with "Source n"; both can be activated', () => {
    setScreenReader(true);
    const body = render(el(Markdown, { variant: 'chat', sources: SOURCES, onCite: () => {} }, ANSWER));
    assert.equal(body.querySelectorAll('rn-block, rn-run').length, 0);
    const link = body.querySelector('rn-text[data-accessibilityrole="link"]');
    assert.ok(link && link.textContent.includes('the guide') && link.getAttribute('data-onpress'), 'the link is a link');
    const pills = [...body.querySelectorAll('rn-pressable[data-accessibilityrole="link"]')];
    assert.deepEqual([...new Set(pills.map((p) => p.getAttribute('data-accessibilitylabel')))], ['Source 1', 'Source 2']);
    assert.ok(pills.every((p) => p.getAttribute('data-onpress')));
    // Still selectable as React Native allows.
    assert.ok(body.querySelector('rn-text[data-selectable="true"]'));
  });

  test('a Scribe note\'s citation chips and the Sources sheet\'s PubMed link keep their roles', () => {
    setScreenReader(true);
    const note = render(el(Markdown, { sources: SOURCES, onCite: () => {} }, 'Give fluids [1].'));
    const chip = note.querySelector('rn-text[data-accessibilitylabel="Source 1"]');
    assert.ok(chip && chip.getAttribute('data-accessibilityrole') === 'link' && chip.getAttribute('data-onpress'));
    const pmid = render(sheet()).querySelector('rn-text[data-accessibilityrole="link"]');
    assert.ok(pmid && pmid.textContent === '123');
  });

  test('turned off again, the text views come back', () => {
    setScreenReader(true);
    setScreenReader(false);
    assert.ok(render(el(Markdown, { variant: 'chat', sources: SOURCES }, ANSWER)).querySelectorAll('rn-block').length > 0);
  });
});

describe('no selectable text inside something tapped', () => {
  for (const os of ['ios', 'android']) {
    for (const [where, what] of DRAWN()) {
      test(`${os}: ${where}`, () => {
        platform.OS = os;
        const body = render(what);
        const selectable = [...body.querySelectorAll('[data-selectable="true"]')];
        assert.ok(selectable.length > 0);
        for (const node of selectable) {
          const tapped = node.parentElement?.closest('[data-onpress], [data-onlongpress]');
          assert.equal(tapped, null, `${JSON.stringify(node.textContent.slice(0, 50))} sits inside something tapped`);
        }
      });
    }
  }

  test('the catch-up card\'s "Minimum age for dose 1" is plain text in its header', () => {
    for (const os of ['ios', 'android']) {
      platform.OS = os;
      const body = render(screen('app/(app)/tools/catchup.tsx'));
      const min = [...body.querySelectorAll('rn-text')].find((n) => n.textContent.startsWith('Minimum age for dose 1'));
      assert.ok(min, 'the line is drawn');
      assert.notEqual(min.getAttribute('data-selectable'), 'true');
      assert.ok(min.closest('rn-pressable[data-onpress]'), 'and still opens the card with the rest of the header');
    }
  });
});

describe('the Sources sheet\'s passages', () => {
  const passages = (body) => [...body.querySelectorAll('rn-text, rn-block')].filter((n) => n.textContent.startsWith('A passage') || n.textContent === 'A short passage.');
  for (const os of ['ios', 'android']) {
    test(`${os}: a long passage is cut to six lines and not selectable until Show all; a short one is whole and selectable`, () => {
      platform.OS = os;
      const [long, short] = passages(render(sheet()));
      assert.equal(long.getAttribute('data-numberoflines'), '6');
      assert.notEqual(long.getAttribute('data-selectable'), 'true');
      assert.equal(short.getAttribute('data-numberoflines'), null);
      assert.equal(short.getAttribute('data-selectable'), 'true');
    });
    test(`${os}: opened in full, the long passage is whole and selectable`, () => {
      platform.OS = os;
      const [long] = passages(render(sheet('1')));
      assert.equal(long.getAttribute('data-numberoflines'), null);
      assert.equal(long.getAttribute('data-selectable'), 'true');
    });
  }
});
