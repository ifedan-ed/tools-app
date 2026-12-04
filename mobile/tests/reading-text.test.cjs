// Selectable reading text (the owner, 2026-12-04: he "can't copy well" in the
// apps). components/ReadingText.tsx draws a selectable paragraph as a
// UITextView on the iPhone and as React Native's Text elsewhere; these pin
// (1) where each piece draws (lib/readingText.ts's readingRole), (2) which
// answer paragraphs stay plain Text because a picture or a drawn formula sits
// in their line (holdsView, run on the AST the markdown library really
// builds, through the app's own citation-aware parser), and (3) that each
// reading screen draws its reading text selectable and leaves its labels
// alone.
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const parser = require('@ronradtke/react-native-markdown-display/dist/lib/view/parser.js').default;
const { citeAwareParser } = require('../src/lib/citations.ts');
const { readingRole, holdsView } = require('../src/lib/readingText.ts');

const SRC = path.join(__dirname, '..', 'src');
const read = (file) => fs.readFileSync(path.join(SRC, file), 'utf8');

describe('readingRole: where a piece of reading text draws', () => {
  test('on the iPhone a selectable piece opens a block, and anything inside a block is one of its runs', () => {
    assert.equal(readingRole('ios', false, true), 'block');
    assert.equal(readingRole('ios', true, true), 'run');
    assert.equal(readingRole('ios', true, undefined), 'run');
  });
  test('on the iPhone an unselectable piece outside a block is ordinary Text', () => {
    assert.equal(readingRole('ios', false, undefined), 'plain');
    assert.equal(readingRole('ios', false, false), 'plain');
  });
  test('Android and the browser build always draw ordinary Text (it selects in part there)', () => {
    for (const os of ['android', 'web']) {
      assert.equal(readingRole(os, false, true), 'plain');
      assert.equal(readingRole(os, true, true), 'plain');
    }
  });
});

describe('holdsView: a paragraph with a picture or a drawn formula in its line stays plain Text', () => {
  // The AST the library builds (its own parser: textgroup nodes and all) with the app's parser.
  const groups = (markdown) => {
    const out = [];
    const walk = (nodes) => nodes.forEach((n) => { if (n.type === 'textgroup') out.push(n); walk(n.children || []); });
    walk(parser(markdown, (x) => x, citeAwareParser([{ number: 1, title: 'Nelson' }])));
    return out;
  };

  test('words, bold, links and citations are selectable', () => {
    const all = groups('Give **paracetamol** [1], see [the guide](https://example.org).\n\n## A heading\n\n- an item');
    assert.equal(all.length, 3);
    assert.ok(all.every((g) => !holdsView(g)));
  });
  test('a picture, also inside a link, is lifted out of the words: they stay selectable, it stays tappable', () => {
    for (const md of ['Look: ![a rash](data:image/png;base64,AAAA) here', '[![a rash](data:image/png;base64,AAAA)](https://example.org) and text']) {
      const all = groups(md);
      assert.ok(all.length > 0);
      assert.ok(all.every((g) => !holdsView(g) && !JSON.stringify(g).includes('"image"')), md);
    }
  });
  test('display maths written inside a paragraph keeps it plain; inline maths does not', () => {
    assert.ok(holdsView(groups('The rate is \\[ \\frac{a}{b} \\] per hour')[0]));
    assert.equal(holdsView(groups('The rate is $x^2$ per hour')[0]), false);
  });
});

describe('the reading screens draw their reading text selectable', () => {
  // file → the reading text that must be selectable; and what must stay plain (labels, titles).
  const SCREENS = {
    'components/calc.tsx': { selectable: ['st.verdictText', 'st.verdictSub', 'st.v, strong', 'st.sub', 'st.source'], plain: ['st.label', 'st.k', 'st.choiceText', 'st.panelTitle'] },
    'app/(app)/tools/exam.tsx': { selectable: ['st.overview', 'st.method', 'st.normal', 'st.pearlText', 'st.scaleText'], plain: ['st.title', 'st.stepLabel', 'st.grade'] },
    'app/(app)/tools/milestones.tsx': { selectable: ['st.item'], plain: ['st.title', 'st.age'] },
    'app/(app)/tools/catchup.tsx': { selectable: ['st.note', 'st.bullet'], plain: ['st.name', 'st.doseTitle'] },
    'app/(app)/tools/vaccines.tsx': { selectable: ['st.notes'], plain: ['st.name', 'st.h2'] },
    'app/(app)/tools/vitals.tsx': { selectable: ['st.note'], plain: ['st.title', 'st.k'] },
    'app/(app)/tools/calc/resus.tsx': { selectable: ['st.dose', 'st.ind'], plain: ['st.name, { color }'] },
    'app/(app)/tools/calc/asthma.tsx': { selectable: ['st.tileTitle', 'st.actionTitle', 'st.cite'], plain: ['st.qText', 'st.h2'] },
    'components/SourcesSheet.tsx': { selectable: ['st.excerpt', 'st.paper'], plain: ['st.h1', 'st.meta'] },
    'components/scribe/NoteCard.tsx': { selectable: ['st.point', 'st.why', 'st.checksItem'], plain: ['sc.title', 'st.checksTitle'] },
  };
  for (const [file, { selectable, plain }] of Object.entries(SCREENS)) {
    test(file, () => {
      const src = read(file);
      for (const style of selectable) {
        assert.match(src, new RegExp(`<ReadingText (key=\\{[^>]*?\\} )?selectable style=\\{\\[?${style.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), `${style} should be selectable`);
      }
      for (const style of plain) {
        assert.ok(!new RegExp(`<ReadingText[^>]*style=\\{\\[?${style.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(src), `${style} is a label and should stay plain Text`);
      }
    });
  }

  test('an answer\'s paragraphs: every run drawn with ReadingText, each group of runs a selectable block', () => {
    const md = read('components/Markdown.tsx');
    assert.ok(md.includes('textcomponent={ReadingText}'));
    assert.ok(md.includes('<ReadingText key={node.key} style={st.textgroup} selectable>{children}</ReadingText>'));
    // A citation inside a block on the iPhone is a run of words, never a view it couldn't tap.
    assert.ok(md.includes('const inBlock = useInReadingBlock();'));
  });
});
